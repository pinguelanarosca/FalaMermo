'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const loadedRealtime=require(process.env.FALAMERMO_STT_TEXT_MODULE||'../stt-realtime.js');
const {DistributedDictation,DictationTransport,VerbatimTranscription}=loadedRealtime.DistributedDictation?loadedRealtime:globalThis.SttRealtime;
const loadedConfig=require('../live-config.js');
const LiveConfig=loadedConfig.buildLiveSessionConfig?loadedConfig:globalThis.LiveConfig;
const tick=()=>new Promise(setImmediate);
const final=(text,startOffset,endOffset)=>({inputTranscription:{text,startOffset,endOffset}});
const partial=(text,startOffset,endOffset)=>({interimInputTranscription:{text,startOffset,endOffset}});
const lost=()=>Object.assign(Error('WebSocket encerrado.'),{code:'WS_CLOSED'});

function fixture({copies=1,alternate=false,failSetup=false,reviewBlock,smart=false}={}){
 let time=0,task=0,packetSequence=0,result,endedAt;
 const lanes=[],timers=new Map(),retained=[],published=[],hypotheses=[],warnings=[];
 const config={jobId:'2a',now:()=>time,setTimer:(fn,ms)=>{timers.set(++task,{at:time+ms,fn});return task;},clearTimer:id=>timers.delete(id),
  onWarning:warning=>warnings.push(warning),retain:async packet=>retained.push(packet),onPartial:revision=>hypotheses.push({time,...revision}),onChunk:chunk=>published.push(chunk)};
 const transport=alternate?new DictationTransport({...config,verbatim:true,sendAudio(){},endAudio(){}})
  :new DistributedDictation({...config,copies,reviewBlock,openLane:async({sequence,copy,receive,fail})=>{
   if(failSetup&&copy===2)throw lost();
   const lane={sequence,receive,fail,sent:0};
   lanes.push(lane);
   return {verbatim:true,smart,timeoutMs:15000,pendingResponses:()=>lane.pending,send(bytes){lane.sent+=bytes.length;},end(){lane.ended=true;},confirm(){},close(){lane.closed=true;}};
  }});
 const send=async(sequence=1,endOnly=false,fill=1,overlapMs=0)=>{
  const pcm=new Uint8Array(endOnly?0:3200).fill(fill);
  const chunk={jobId:'2a',chunkId:'2a:'+sequence,sequence,packetSequence:++packetSequence,startMs:0,endMs:packetSequence*100,
   overlapMs,status:endOnly?'closed':'streaming',speechAfterOverlap:true,...(endOnly?{cutReason:'finalization'}:{})};
  await transport.submitAudioChunk({pcm,chunk,endOnly});await tick();
 };
 async function advance(ms){
  const end=time+ms;
  for(;;){
   const next=[...timers].filter(([,entry])=>entry.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next)break;
   time=next[1].at;timers.delete(next[0]);next[1].fn();await tick();
  }
  time=end;await tick();
 }
 const stop=()=>{
  const promise=transport.finish();
  promise.then(value=>{result=value;endedAt=time;},()=>{});
  return promise;
 };
 return {transport,send,advance,stop,lanes,retained,hypotheses,published,warnings,timers,get result(){return result;},get endedAt(){return endedAt;}};
}

for(const delay of [901,2000,5000])test('aceita segundo segmento após '+delay+' ms sem finalizar pelo silêncio',async()=>{
 const f=fixture();await f.send();
 const [lane]=f.lanes;
 await f.advance(10);
 lane.receive(partial('pri'),false,true);
 assert.equal(f.hypotheses.at(-1).time,10);
 await f.send();await f.advance(10);await f.send(1,true);
 const completion=f.stop();await tick();
 lane.receive(final('primeira parte','0s','0.1s'),true,true);
 await f.advance(delay);
 assert.equal(f.result,undefined);
 assert.equal(lane.closed,undefined);
 lane.receive(final('segunda parte','0.1s','0.2s'),true,true);
 const result=await completion;
 assert.equal(result.text,'primeira parte segunda parte');assert.equal(result.incomplete,false);
 assert.equal(f.endedAt,20+delay);
 assert.equal(f.retained.length,2);
 assert.equal(f.timers.size,0);
});

test('confirmado antes de último PCM ou repetido depois não autoriza conclusão',async()=>{
 const f=fixture();await f.send();
 const [lane]=f.lanes;
 lane.receive(final('primeira parte','0s','0.1s'),false,true);
 await f.send();await f.send(1,true);
 const completion=f.stop();await tick();
 lane.receive(final('primeira parte','0s','0.1s'),true,true);
 lane.receive({turnComplete:true,generationComplete:true,interactionStatus:'IDLE'},true,true);
 await f.advance(14999);assert.equal(f.result,undefined);
 await f.advance(1);
 assert.deepEqual([(await completion).text,f.result.incomplete,f.result.unresolved,f.result.outcome],['primeira parte',true,1,'UNCERTAIN']);
});

test('desconexão após confirmação preserva texto e hipóteses sem promovê-los a íntegros',async()=>{
 const f=fixture();await f.send();await f.send(1,true);const completion=f.stop();await tick();
 const [lane]=f.lanes;
 lane.receive(final('primeira parte','0s','0.05s'),true,true);
 lane.receive(partial('segunda hipótese'),true,true);
 assert.match(f.hypotheses.at(-1).partialText,/segunda hipótese/);
 lane.receive(partial('repetição sabidamente antiga','0s','0.04s'),true,true);
 assert.match(f.hypotheses.at(-1).partialText,/segunda hipótese/);
 lane.fail(lost());
 const result=await completion,saved=f.transport.recoveryText();
 assert.deepEqual([result.text,result.incomplete,result.outcome],['primeira parte',true,'TRANSPORT_ERROR']);
 assert.equal(saved.unresolvedResults[0].partialText,'segunda hipótese');
 assert.deepEqual(saved.unresolvedResults[0].codes,['WS_CLOSED']);
 assert.equal(f.retained[0].pcm.length,3200);
});

test('réplica rápida parcial não encerra a lenta; blocos são publicados em ordem',async()=>{
 const f=fixture({copies:2});
 await f.send(1);await f.send(1,true);await f.send(2);await f.send(2,true);
 const completion=f.stop();await tick();
 const [fast,slow,next]=f.lanes;
 fast.receive(final('primeiro truncado','0s','0.04s'),true,true);fast.fail(lost());
 next.receive(final('segundo','0s','0.1s'),true,true);
 assert.equal(f.published.length,0);
 await f.advance(2000);
 assert.equal(f.hypotheses.at(-1).editorProjection,'primeiro truncado segundo');
 assert.deepEqual(f.hypotheses.at(-1).editorProjectionBoundaries,[[1,17],[2,25]]);
 assert.deepEqual(f.hypotheses.at(-1).editorProjectionJoinOffsets,[17]);
 assert.equal(f.hypotheses.at(-1).previewOnly,false);
 assert.equal(f.hypotheses.at(-1).confirmedText,'');
 slow.receive(final('primeiro inteiro','0s','0.1s'),true,true);
 assert.equal((await completion).text,'primeiro inteiro segundo');assert.equal(f.result.incomplete,false);
 assert.deepEqual(f.result.textBoundaries,[[1,16],[2,24]]);
});

test('resposta vazia explicitamente encerrada e timeout simultâneo mantêm PCM recuperável',async()=>{
 for(const [explicit,outcome,wait] of [[true,'REMOTE_EMPTY',650],[false,'TIMEOUT',15000]]){
  const {f,completion}=await oneSecondEnded({copies:2});
  if(explicit)for(const lane of f.lanes){lane.receive(final(''),true,true);lane.receive({generationComplete:true},true,true);}
  await f.advance(wait);
  const result=await completion;
  assert.equal(result.incomplete,true);
  assert.equal(result.outcome,outcome);
  assert.deepEqual(result.unresolvedSequences,[1]);
  assert.equal(f.retained.reduce((bytes,packet)=>bytes+packet.pcm.length,0),32000);
  assert.equal(f.transport.recoveryText().unresolvedResults[0].remoteEmptyCopies,explicit?2:undefined);
 }
});

test('lacuna entre offsets e confirmação sem offsets não provam cobertura',async()=>{
 const f=fixture();await f.send();await f.send();await f.send(1,true);const completion=f.stop();await tick();
 const [lane]=f.lanes;
 lane.receive(final('início','0s','0.05s'),true,true);
 lane.receive(final('fim','0.15s','0.2s'),true,true);
 lane.receive(final('sim'),true,true);
 lane.receive(final('sim'),true,true);
 await f.advance(15000);
 const result=await completion;
 assert.equal(result.text,'início fim sim sim');assert.equal(result.incomplete,false);
 assert.equal(result.completionStatus,'OPERATIONAL_COMPLETE');assert.equal(result.coverageStatus,'UNKNOWN');
 assert.equal(result.outcome,'FINAL_COVERAGE_UNKNOWN');assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
 assert.equal(result.coverageUnknown,1);
});

async function oneSecondEnded(options={}){
 const f=fixture(options);for(let i=0;i<10;i++){const silent=options.silenceEdges&&(i<2||i>=8)||options.pause&&i>=4&&i<6;await f.send(1,false,silent?0:1);}await f.send(1,true);
 const completion=f.stop();await tick();return{f,completion,lane:f.lanes[0]};
}

test('terminal Gemini separado confirma texto sem offsets, substitui hipótese antiga e aceita segmento tardio',async()=>{
 for(const copies of [1,2]){
  const {f,completion}=await oneSecondEnded({copies});
  const [primary,replica]=f.lanes;
  for(const lane of f.lanes)lane.receive(partial('texto provisório diferente'),false,true);
  assert.match(f.hypotheses.at(-1).partialText,/texto provisório diferente/);
  await f.advance(380);
  for(const lane of f.lanes){
   lane.receive(final('frase corrigida'),true,true);
   lane.receive({generationComplete:true},true,true);
  }
  assert.equal(f.hypotheses.at(-1).partialText,'frase corrigida');
  await f.advance(400);
  assert.equal(f.result,undefined);
  primary.receive(final('mais uma frase'),true,true);
  replica?.receive(final('mais uma frase'),true,true);
  await f.advance(1200);
  assert.ok(f.result,'texto e terminal pós-atividade devem concluir antes do prazo de 15 s');
  assert.equal((await completion).text,'frase corrigida mais uma frase');
  assert.equal(f.result.incomplete,false);
  assert.equal(f.result.coverageStatus,'UNKNOWN');
  assert.equal(f.result.audioLossStatus,'NOT_DEMONSTRATED');
  assert.equal(f.timers.size,0);
 }
});

test('silêncio inicial e final deixam a cobertura desconhecida sem impedir conclusão operacional',async()=>{
 const {f,completion,lane}=await oneSecondEnded({silenceEdges:true});
 lane.receive({...final('fala após o silêncio','0.2s','0.8s'),turnComplete:true},true,true);
 const result=await completion;
 assert.equal(result.text,'fala após o silêncio');assert.equal(result.incomplete,false);
 assert.equal(result.completionStatus,'OPERATIONAL_COMPLETE');assert.equal(result.coverageStatus,'UNKNOWN');
 assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');assert.equal(f.retained.reduce((n,p)=>n+p.pcm.length,0),32000);
});

test('pausas e segmentos descontínuos finalizam a operação sem alegar lacuna perdida',async()=>{
 const {completion,lane}=await oneSecondEnded({silenceEdges:true,pause:true});
 lane.receive(final('primeira frase','0.2s','0.4s'),true,true);
 lane.receive({...final('segunda frase','0.6s','0.8s'),turnComplete:true,interactionStatus:'IDLE'},true,true);
 const result=await completion;
 assert.equal(result.text,'primeira frase segunda frase');assert.equal(result.incomplete,false);
 assert.equal(result.coverageStatus,'UNKNOWN');assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
});

test('offsets parciais ou ausentes não bloqueiam o final após o término explícito do turno',async()=>{
 for(const segment of [final('sem offset'),final('offset parcial','0.2s')]){
  const {completion,lane}=await oneSecondEnded();lane.receive({...segment,turnComplete:true},true,true);
  const result=await completion;
  assert.equal(result.incomplete,false);assert.equal(result.coverageStatus,'UNKNOWN');
  assert.equal(result.outcome,'FINAL_COVERAGE_UNKNOWN');assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
 }
});

test('overlap acústico não é confundido com cobertura integral do PCM',async()=>{
 const {completion,lane}=await oneSecondEnded();
 lane.receive(final('contexto','0.2s','0.45s'),true,true);
 lane.receive({...final('contexto e continuação','0.4s','0.7s'),turnComplete:true},true,true);
 const result=await completion;
 assert.equal(result.incomplete,false);assert.equal(result.coverageStatus,'UNKNOWN');
 assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
});

test('SMART não envia timestamps e final sem offsets tem cobertura desconhecida',async()=>{
 const setup=LiveConfig.buildLiveSessionConfig({modelId:'gemini-3.5-transcribe-live',mode:'dictation',sttRecognition:{mode:'SMART'}});
 assert.deepEqual(setup.setup.inputAudioTranscription,{languageCodes:['pt-BR'],mode:'SMART'});
 const {completion,lane}=await oneSecondEnded();lane.receive({...final('transcrição SMART'),turnComplete:true},true,true);
 const result=await completion;
 assert.equal(result.text,'transcrição SMART');assert.equal(result.incomplete,false);
 assert.equal(result.coverageStatus,'UNKNOWN');assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
});

test('final sem metadados não encerra em 900 ms e usa somente o limite normal de resposta',async()=>{
 const {f,completion,lane}=await oneSecondEnded();
 lane.receive(final('final sem offsets'),true,true);
 await f.advance(900);assert.equal(f.result,undefined);assert.equal(lane.closed,undefined);
 await f.advance(15000);
 const result=await completion;
 assert.equal(result.incomplete,false);assert.equal(result.coverageStatus,'UNKNOWN');
 assert.equal(result.outcome,'FINAL_COVERAGE_UNKNOWN');
});

test('turnComplete pode anteceder transcrições; segmento tardio segue aceito sem offsets até o limite normal',async()=>{
 const {f,completion,lane}=await oneSecondEnded();
 lane.receive({turnComplete:true,interactionStatus:'IDLE'},true,true);
 lane.receive(final('primeira frase'),true,true);
 await f.advance(5000);assert.equal(f.result,undefined);assert.equal(lane.closed,undefined);
 lane.receive(final('segunda frase'),true,true);
 await f.advance(10000);
 assert.equal(f.result,undefined);
 await f.advance(5000);
 const result=await completion;
 assert.equal(result.text,'primeira frase segunda frase');assert.equal(result.incomplete,false);
 assert.equal(result.coverageStatus,'UNKNOWN');assert.equal(result.outcome,'FINAL_COVERAGE_UNKNOWN');
 assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
});

test('cancelamento durante espera preserva recuperação e encerra os temporizadores',async()=>{
 const f=fixture();await f.send();await f.send(1,true);const completion=f.stop();await tick();
 const [lane]=f.lanes;
 lane.receive(final('texto confirmado','0s','0.06s'),true,true);
 f.transport.cancel();
 await assert.rejects(completion,{code:'CANCELLED'});
 assert.equal(f.transport.recoveryText().unresolvedResults[0].text,'texto confirmado');
 assert.equal(f.timers.size,0);assert.equal(f.published.length,0);
});

test('rota alternativa mantém os segmentos sucessivos na mesma atividade',async()=>{
 const f=fixture({alternate:true});await f.send();await f.send();await f.send(1,true);
 const completion=f.stop();await tick();
 f.transport.receive(final('primeira parte','0s','0.1s'));
 await f.advance(901);assert.equal(f.result,undefined);
 f.transport.receive(final('segunda parte','0.1s','0.2s'));
 const result=await completion;
 assert.equal(result.text,'primeira parte segunda parte');assert.equal(result.incomplete,false);
 assert.equal(f.timers.size,0);
});

test('rota alternativa distingue retransmissão do mesmo intervalo de uma repetição após o último PCM',async()=>{
 const f=fixture({alternate:true});await f.send();await f.send();await f.send(1,true);
 const first=final('volta volta','0s','0.06s');
 f.transport.receive(first,{afterAudioEnd:false});
 const completion=f.stop();await tick();
 f.transport.receive({...first,generationComplete:true},{afterAudioEnd:true});
 await f.advance(901);assert.equal(f.result,undefined);
 f.transport.receive({...final('volta volta','0.1s','0.16s'),generationComplete:true},{afterAudioEnd:true});
 assert.equal(f.result,undefined);
 await tick();
 assert.equal(f.result?.text,'volta volta volta volta');
 assert.equal((await completion).outcome,'FINAL_COVERAGE_UNKNOWN');
});

test('arbitragem usa contexto confirmado contínuo e retoma em ordem após descartes e timeout',async()=>{
 const queries=[];
 const f=fixture({reviewBlock:block=>{
  queries.push(block);
  if([3,4].includes(block.sequence))return {rounds:['R03','R03']};
  return {index:0};
 }});
 const blocks=['Vamos','Keep going','ruído 1','ruído 2','blépt, eu…','', 'again again','tá tá'];
 for(let sequence=1;sequence<=blocks.length;sequence++){
  await f.send(sequence);await f.send(sequence,true);
  if(blocks[sequence-1])f.lanes.find(lane=>lane.sequence===sequence).receive(final(blocks[sequence-1],'0s','0.1s'),true,true);
  await tick();
 }
 const completion=f.stop();await f.advance(15000);
 assert.deepEqual(queries.map(({sequence,context})=>[sequence,context]),[
  [1,''],[2,'Vamos'],[3,'Vamos Keep going'],[4,''],[5,''],[7,''],[8,'again again'],
 ]);
 const result=await completion;
 assert.equal(result.text,'Vamos Keep going blépt, eu… again again tá tá');
 assert.deepEqual(result.unresolvedSequences,[3,4,6]);
 assert.equal(f.retained.length,blocks.length);
 assert.equal(f.published.at(-1).text,result.text);
});

test('DictationTransport correlaciona offsets globais a atividades e não usa o activitySequence de chegada',async()=>{
 const segments=[];
 const transport=new DictationTransport({jobId:'streams',verbatim:true,sendAudio(){},endAudio(){},onChunk:value=>segments.push(value)});
 const send=async(sequence,packetSequence,endOnly=false)=>transport.submitAudioChunk({pcm:new Uint8Array(endOnly?0:3200).fill(1),endOnly,chunk:{jobId:'streams',chunkId:'streams:'+sequence,sequence,packetSequence,startMs:(sequence-1)*100,endMs:sequence*100,overlapMs:0,status:endOnly?'closed':'streaming',...(endOnly?{cutReason:'silence'}:{})}});
 await send(1,1);await send(1,2,true);
 transport.receive(final('um','0s','0.1s'),{afterAudioEnd:true,activitySequence:1});
 await send(2,3);await send(2,4,true);
 transport.receive(final('um','0s','0.1s'),{afterAudioEnd:true,activitySequence:2});
 transport.receive(final('dois','0.1s','0.2s'),{afterAudioEnd:true,activitySequence:2});
 const result=await transport.finish();
 assert.equal(result.text,'um dois');assert.equal(result.incomplete,false);assert.equal(segments.at(-1).text,'um dois');
});

test('correção final no mesmo intervalo substitui a revisão anterior sem duplicar o segmento',()=>{
 const transcription=new VerbatimTranscription();
 assert.equal(transcription.update(final('rascunho','0s','0.1s')),true);
 assert.equal(transcription.update(final('corrigido','0s','0.1s')),true);
 assert.equal(transcription.update(final('corrigido','0s','0.1s')),false);
 assert.equal(transcription.text,'corrigido');assert.equal(transcription.length,'corrigido'.length+1);
});

test('DictationTransport substitui revisão tardia com os mesmos offsets sem duplicar palavras',async()=>{
 const f=fixture({alternate:true});await f.send();await f.send(1,true);
 f.transport.receive(final('rascunho','0s','0.1s'),{afterAudioEnd:true});
 f.transport.receive(final('corrigido','0s','0.1s'),{afterAudioEnd:true});
 const result=await f.stop();assert.equal(result.text,'corrigido');assert.equal(f.transport.timeline.length,1);
});

test('rota alternativa preserva segmentos sem offsets e finaliza com cobertura desconhecida',async()=>{
 const f=fixture({alternate:true});await f.send();await f.send(1,true);const completion=f.stop();await tick();
 f.transport.receive(final('primeira parte'),{afterAudioEnd:true});
 await f.advance(901);assert.equal(f.result,undefined);
 f.transport.receive(final('segunda parte'),{afterAudioEnd:true});
 await f.advance(15000);
 const result=await completion;assert.equal(result.text,'primeira parte segunda parte');assert.equal(result.incomplete,false);assert.equal(result.outcome,'FINAL_COVERAGE_UNKNOWN');
 assert.equal(result.completionStatus,'OPERATIONAL_COMPLETE');assert.equal(result.coverageStatus,'UNKNOWN');assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
});

const alternatives=[
 ['mesmo texto','mesmo texto','EQUIVALENT'],
 ['pague quinze reais','pague cinquenta reais','DIVERGENT'],
 ['envie agora','não envie agora','DIVERGENT'],
 ['Lúcia recebeu','Luísa recebeu','DIVERGENT'],
 ['R$ 12,50 ID A-007','R$ 125,00 ID A-070','DIVERGENT'],
 ['um','um dois três','COMPATIBLE_EXTENSION'],
 ['um','outra alternativa mais longa','DIVERGENT']
];
for(const [a,b,agreement] of alternatives)test('arbitragem '+agreement+': '+a+' / '+b,async()=>{
 for(const order of [[0,1],[1,0]]){
  const f=fixture({copies:2});await f.send();await f.send(1,true);
  const done=f.stop();await tick();
  f.lanes[order[0]].receive(partial('prévia inicial'),false,true);
  assert.equal(f.hypotheses.at(-1).partialText,'prévia inicial');
  // Uma hipótese anterior ao resultado requer confirmação com offset que a substitua.
  f.lanes[order[0]].receive(partial([a,b][order[0]],'0s','0.04s'),false,true);
  const emit=i=>f.lanes[i].receive({...final([a,b][i],'0s',agreement==='COMPATIBLE_EXTENSION'&&i===0?'0.05s':'0.1s'),turnComplete:true},true,true);
  emit(order[0]);assert.equal(f.lanes[order[1]].closed,undefined);
  await f.advance(40);emit(order[1]);await f.advance(1160);
  const result=await done,decision=result.arbitration[0];
  assert.equal(result.text,agreement==='COMPATIBLE_EXTENSION'?b:a);
  assert.equal(result.incomplete,false);
  assert.equal(result.audioLossStatus,'NOT_DEMONSTRATED');
  assert.equal(decision.agreement,agreement);
  assert.equal(decision.conclusive,2);
  assert.equal(decision.degraded,false);
  assert.equal(f.warnings.some(warning=>warning.divergent),agreement==='DIVERGENT');
  assert.equal(f.timers.size,0);
 }
});

for(const mode of ['setup','after-pcm','partial','silent'])test('arbitragem degradada: '+mode,async()=>{
 const f=fixture({copies:2,failSetup:mode==='setup'});await f.send();await f.send(1,true);
 const done=f.stop();await tick();
 if(mode==='after-pcm')f.lanes[1].fail(lost());
 if(mode==='partial')f.lanes[1].receive(partial('só parcial'),true,true);
 f.lanes[0].receive(final('resultado sobrevivente','0s','0.1s'),true,true);
 if(mode==='partial'||mode==='silent'){
  await f.advance(1199);assert.equal(f.result,undefined);
  await f.advance(1);
 }
 const result=await done,decision=result.arbitration[0];
 assert.equal(result.text,'resultado sobrevivente');
 assert.equal(result.incomplete,false);
 assert.equal(decision.agreement,'NO_ALTERNATIVE');
 assert.equal(decision.degraded,true);
 assert.equal(decision.requested,2);
 assert.equal(decision.admitted,mode==='setup'?1:2);
 assert.equal(decision.fed,decision.admitted);
 assert.equal(decision.failed,mode==='setup'||mode==='after-pcm'?1:0);
 assert.equal(decision.replicas[1].partial,mode==='partial');
 assert.equal(f.warnings[0].degraded,true);
 assert.equal(f.timers.size,0);
});

test('finais junto ao evento terminal ainda podem receber segmentos durante a arbitragem',async()=>{
 const f=fixture({copies:2});await f.send();await f.send(1,true);
 const done=f.stop();await tick();
 for(const lane of f.lanes)lane.receive({...final('primeira frase'),turnComplete:true},true,true);
 await f.advance(950);assert.equal(f.result,undefined);
 for(const lane of f.lanes)lane.receive(final('segunda frase'),true,true);
 await f.advance(250);
 const result=await done;
 assert.equal(result.text,'primeira frase segunda frase');
 assert.equal(result.coverageStatus,'UNKNOWN');
 assert.equal(result.arbitration[0].agreement,'EQUIVALENT');
});

test('cancelamento durante arbitragem libera sessões, PCM em trânsito e temporizadores',async()=>{
 const f=fixture({copies:2});await f.send();await f.send(1,true);
 const done=f.stop();await tick();
 f.lanes[0].receive(final('texto confirmado','0s','0.1s'),true,true);
 await f.advance(50);
 f.transport.cancel();
 await assert.rejects(done,{code:'CANCELLED'});
 assert.equal(f.transport.stats.arbitration[0].agreement,'CANCELLED');
 assert.equal(f.transport.recoveryText().unresolvedResults[0].text,'texto confirmado');
 assert.ok(f.lanes.every(lane=>lane.closed));
 assert.equal(f.transport.wireSnapshot().pendingWireBytes,0);
 assert.equal(f.timers.size,0);
 assert.equal(f.published.length,0);
});

test('FUNCIONAL-10: hipóteses iguais de duas réplicas chegam intactas à revisão e ignoram final atrasado',async()=>{
 const text='Olá, hello, hola, hallo. Olá, olá.',received=[];
 let decide;
 const f=fixture({copies:2,reviewBlock:block=>{received.push(block);return new Promise(resolve=>{decide=resolve;});}});
 await f.send();
 for(const lane of f.lanes)lane.receive(partial(text),false,true,{audioBytes:3200});
 await f.send(1,true);
 const done=f.stop();
 await f.advance(15000);
 assert.deepEqual(received.map(block=>[block.candidates,block.agreement]),[[[text,text],'EQUIVALENT']]);
 assert.equal(f.transport.snapshot().text,'');
 assert.equal(f.hypotheses.at(-1).partialText,text);
 const late=()=>f.lanes[0].receive(final('resultado tardio','0s','0.1s'),true,true);
 late();
 decide({index:0,arbiter:'decision'});
 const result=await done;
 late();
 assert.equal(result.text,text);
 assert.equal(result.incomplete,false);
 assert.equal(result.coverageStatus,'UNKNOWN');
 assert.deepEqual(result.recoveredSequences,[1]);
 assert.equal(f.published.length,1);
 assert.equal(f.timers.size,0);
});

for(const copies of [1,2])test('FUNCIONAL-10: hipótese estável após encerramento, com '+copies+' réplica(s)',async()=>{
 const received=[];
 const f=fixture({copies,reviewBlock:async block=>{received.push(block);return {index:copies-1};}});
 await f.send();await f.send(1,true);
 const done=f.stop();
 const phrases=['Envie amanhã.','Não envie amanhã.'];
 for(const [i,lane] of f.lanes.entries())lane.receive(partial(phrases[i]),true,true,{audioBytes:3200});
 await f.advance(1000);
 for(const [i,lane] of f.lanes.entries())lane.receive(partial(phrases[i]),true,true,{audioBytes:3200});
 await f.advance(14000);
 assert.deepEqual(received[0].candidates,phrases.slice(0,copies));
 assert.equal(received[0].agreement,copies===2?'DIVERGENT':'NO_ALTERNATIVE');
 assert.equal((await done).text,phrases[copies-1]);
});

test('FUNCIONAL-10: confirmação de trecho sem marcador de conclusão também pode ser revisada',async()=>{
 const f=fixture({copies:2,reviewBlock:async block=>{assert.deepEqual(block.candidates,['Hi.','Hi.']);return {index:0};}});
 await f.send();
 for(const lane of f.lanes)lane.receive(final('Hi.'),false,true,{audioBytes:3200});
 await f.send(1,true);
 const done=f.stop();await f.advance(15000);
 assert.equal((await done).text,'Hi.');
 assert.deepEqual(f.result.recoveredSequences,[1]);
});

for(const scenario of ['silêncio','vazia','instável','incompleta','obsoleta','interrompida','pré-roll','inválida']){
 test('FUNCIONAL-10: expiração com hipótese '+scenario+' mantém o bloco recuperável pelo PCM',async()=>{
  let reviews=0;
  const f=fixture({copies:scenario==='instável'?1:2,reviewBlock:async()=>{reviews++;return {index:0};}});
  await f.send();
  const audioBytes=scenario==='obsoleta'?1600:3200;
  const end=scenario==='incompleta'?'0.05s':undefined;
  const text=scenario==='vazia'?' ':scenario==='inválida'?'inválida\u0000':'provisória';
  for(const lane of f.lanes){
   if(scenario==='interrompida')lane.receive({interrupted:true},false,true);
   if(scenario!=='silêncio')lane.receive(partial(text,'0s',end),false,scenario!=='pré-roll',{audioBytes});
  }
  await f.send(1,true);
  const done=f.stop();await f.advance(15000);
  const result=await done;
  assert.equal(reviews,0);
  assert.equal(result.text,'');
  assert.equal(result.incomplete,true);
  assert.deepEqual(result.unresolvedSequences,[1]);
  assert.deepEqual(f.transport.recoveryText().unresolvedResults[0].codes,['CHUNK_TIMEOUT']);
  assert.deepEqual(f.retained[0].pcm,new Uint8Array(3200).fill(1));
 });
}

for(const decision of ['local','reject'])test('FUNCIONAL-10: '+decision+' não promove hipótese e os blocos seguintes continuam em ordem',async()=>{
 const reviewed=[];
 const f=fixture({copies:2,reviewBlock:async block=>{
  reviewed.push([block.sequence,block.context]);
  if(block.sequence===1||block.sequence===4)return {index:0};
  return decision==='local'?{arbiter:'local'}:{rounds:['R01','R06']};
 }});
 for(let sequence=1;sequence<=4;sequence++){await f.send(sequence);await f.send(sequence,true);}
 const done=f.stop();
 for(const lane of f.lanes){
  if(lane.sequence===1||lane.sequence===4)lane.receive(final('Olá.','0s','0.1s'),true,true);
  else lane.receive(partial('hipótese '+lane.sequence),true,true);
 }
 await f.advance(15000);
 assert.equal((await done).text,'Olá. Olá.');
 assert.deepEqual(reviewed,[[1,''],[2,'Olá.'],[3,''],[4,'']]);
 assert.deepEqual(f.result.unresolvedSequences,[2,3]);
 assert.deepEqual(f.result.textBoundaries,[[1,4],[2,4],[3,4],[4,9]]);
 assert.equal(f.published.filter(revision=>revision.sequence===4).length,1);
 assert.deepEqual(f.retained.map(packet=>packet.chunk.sequence),[1,2,3,4]);
 if(decision==='reject')assert.deepEqual(f.transport.contextualDiscards,[
  {sequence:2,reasons:['R01','R06']},{sequence:3,reasons:['R01','R06']},
 ]);
 else assert.equal(f.transport.recoveryText().unresolvedResults[0].partialText,'hipótese 2');
});

test('FUNCIONAL-10: SMART recupera apenas o último instantâneo cumulativo',async()=>{
 const f=fixture({copies:2,smart:true,reviewBlock:async block=>{
  assert.deepEqual(block.candidates,['guten tag, olá','guten tag, olá']);return {index:0};
 }});
 await f.send();await f.send(1,true);
 const done=f.stop();
 for(const lane of f.lanes){
  lane.receive(partial('guten'),true,true);
  lane.receive(partial('guten tag, olá'),true,true);
 }
 await f.advance(15000);
 assert.equal((await done).text,'guten tag, olá');
});

test('FUNCIONAL-10: deadline drena a confirmação já recebida pelo socket em vez de encerrá-lo',async()=>{
 const f=fixture();
 await f.send();await f.send(1,true);
 const done=f.stop(),[lane]=f.lanes;
 let release;
 lane.pending={through:1,done:new Promise(resolve=>{release=resolve;})};
 await f.advance(15000);
 assert.equal(lane.closed,undefined);
 lane.receive(final('atrasado de verdade','0s','0.1s'),true,true,{frameSequence:2});
 assert.equal(lane.closed,undefined);
 lane.receive(final('no prazo','0s','0.1s'),true,true,{frameSequence:1});
 release();
 assert.equal((await done).text,'no prazo');
 assert.equal(f.result.incomplete,false);
 assert.equal(f.timers.size,0);
});

test('FUNCIONAL-10: decodificação travada só ganha a janela local limitada',async()=>{
 const f=fixture();
 await f.send();await f.send(1,true);
 const done=f.stop(),[lane]=f.lanes;
 lane.pending={through:1,done:new Promise(()=>{})};
 await f.advance(15649);assert.equal(f.result,undefined);
 await f.advance(1);
 assert.equal((await done).outcome,'TIMEOUT');
 assert.equal(f.timers.size,0);
});

test('FUNCIONAL-10: evento de conclusão antes do deadline permite concluir a drenagem terminal',async()=>{
 const f=fixture();
 await f.send();await f.send(1,true);
 const done=f.stop(),[lane]=f.lanes;
 lane.receive(final('final fragmentado'),true,true);
 await f.advance(14990);
 lane.receive({generationComplete:true},true,true);
 await f.advance(10);assert.equal(f.result,undefined);
 await f.advance(300);
 lane.receive({turnComplete:true},true,true);
 await f.advance(340);
 assert.equal((await done).text,'final fragmentado');
 assert.equal(f.result.arbitration[0].failed,0);
 assert.equal(f.timers.size,0);
});

test('FUNCIONAL-10: recusa hipótese que possa repetir o prefixo de sobreposição e preserva a fala nova posicionada',async()=>{
 for(const start of [undefined,'0s','0.05s']){
  let reviews=0;
  const f=fixture({copies:2,reviewBlock:async()=>{reviews++;return {index:0};}});
  await f.send(1,false,1,50);await f.send(1,true,1,50);
  const done=f.stop();
  for(const lane of f.lanes)lane.receive(partial('texto novo',start,start?'0.1s':undefined),true,true);
  await f.advance(15000);
  assert.equal(reviews,start==='0.05s'?1:0);
  assert.equal((await done).text,start==='0.05s'?'texto novo':'');
 }
});
