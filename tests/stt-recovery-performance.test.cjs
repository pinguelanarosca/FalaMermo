'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DistributedDictation,CONFIG}=require('../stt-realtime.js');
function fixture(copies=1){const lanes=[],retained=[],errors=[];let budget=0;const transport=new DistributedDictation({jobId:'pending',copies,budget:{take:n=>{budget+=n;return true;},release:n=>budget-=n},retain:async p=>retained.push(p),onFailure:e=>errors.push(e.code),openLane:async options=>{const lane={...options,timeoutMs:15000,packets:[],send:p=>lane.packets.push([...p]),end:()=>lane.ended=true,close:()=>{},confirm:()=>{}};lanes.push(lane);return lane;}});let seq=0;async function block(sequence,reason='silence'){const chunk={jobId:'pending',chunkId:'pending:'+sequence,sequence,startMs:(sequence-1)*100,endMs:sequence*100,overlapMs:0,speechAfterOverlap:true};await transport.submitAudioChunk({pcm:new Uint8Array([sequence,0]),chunk:{...chunk,status:'streaming',packetSequence:++seq}});await transport.submitAudioChunk({pcm:new Uint8Array(),endOnly:true,chunk:{...chunk,status:'closed',cutReason:reason,packetSequence:++seq}});}return{transport,lanes,retained,errors,block,budget:()=>budget};}
const tick=()=>new Promise(r=>setImmediate(r));
function final(lane,text){lane.receive({inputTranscription:{text,startOffset:'0s',endOffset:(lane.packets.reduce((n,p)=>n+p.length,0)/32000)+'s'}},true,true);}
test('nono bloco mantém PCM enquanto oito processam e abre sessão assim que há vaga',async()=>{
 const f=fixture();try{for(let i=1;i<=9;i++)await f.block(i);assert.equal(f.lanes.length,8);assert.equal(f.transport.pendingBlocks,8);assert.equal(f.transport.blocks.get(9).settled,undefined);assert.equal(f.transport.blocks.get(9).packets.length,1);assert.equal(f.transport.stats.unresolved,0);
 final(f.lanes[0],'1');await tick();assert.equal(f.lanes.length,9);assert.deepEqual(f.lanes[8].packets,[[9,0]]);assert.equal(f.transport.pendingBlocks,8);
 // Responses may finish out of order; publication remains FIFO.
 for(let i=8;i>=1;i--)final(f.lanes[i],String(i+1));
 const result=await f.transport.finish();assert.equal(result.text,'1 2 3 4 5 6 7 8 9');assert.equal(result.incomplete,false);assert.equal(result.transcribed,9);assert.equal(f.retained.length,9);assert.equal(f.budget(),0);assert.deepEqual(f.errors,[]);assert.equal(CONFIG.maxQueuedChunks,8);
 }finally{f.transport.cancel();}
});
test('cancelar com blocos aguardando devolve todo o orçamento, sem abrir sessões depois',async()=>{const f=fixture();for(let i=1;i<=10;i++)await f.block(i);assert.equal(f.budget(),4);f.transport.cancel();await tick();assert.equal(f.budget(),0);assert.equal(f.transport.bufferedBytes,0);assert.equal(f.lanes.length,8);});
test('overlap de contexto aguarda junto com o nono bloco sem perda ou reenvio extra',async()=>{const f=fixture();try{for(let i=1;i<=9;i++)await f.block(i,'maximum');const waiting=f.transport.blocks.get(9);assert.deepEqual(waiting.packets.map(p=>[...p.pcm]),[[8,0],[9,0]]);final(f.lanes[0],'first');await tick();assert.deepEqual(f.lanes[8].packets,[[8,0],[9,0]]);assert.equal(f.retained.length,9);}finally{f.transport.cancel();assert.equal(f.budget(),0);}});
test('telemetria VAD agrega pacotes sem perder contadores nem saturar o registro',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');let clock=0;const messages=[],context=vm.createContext({Date:class extends Date{static now(){return clock;}},chrome:{runtime:{sendMessage:async packet=>messages.push(packet)}}});vm.runInContext(fs.readFileSync(require.resolve('../live-stt-diagnostics.js'),'utf8'),context);const d=context.LiveSttDiagnostics,job={jobId:'11111111-1111-4111-8111-111111111111'};
 for(let i=0;i<100;i++){clock=i*10;d.capture(job,'vad-decision',{detector:'dual',dualConfirmations:i%2,dualRejections:1-i%2,tenFrames:6,analyzedFrames:3,tenMaxProbability:i/100});}
 assert.equal(messages.length,1);d.ending(job,'user-stop');await tick();const decisions=messages.filter(m=>m.payload.stage==='vad-decision');assert.equal(decisions.length,2);assert.equal(decisions.reduce((n,m)=>n+m.payload.dualConfirmations,0),50);assert.equal(decisions.reduce((n,m)=>n+m.payload.dualRejections,0),50);assert.equal(decisions.reduce((n,m)=>n+m.payload.tenFrames,0),600);assert.equal(decisions.at(-1).payload.tenMaxProbability,.99);assert.equal(messages.at(-1).payload.stage,'capture-ending');
});
test('admissão tardia preserva as duas réplicas e libera seus buffers uma vez',async()=>{
 const f=fixture(2);
 try{
  for(let i=1;i<=9;i++)await f.block(i);
  assert.equal(f.lanes.length,16);
  final(f.lanes[0],'1');await tick();
  assert.equal(f.lanes.length,16);
  final(f.lanes[1],'1');await tick();
  assert.equal(f.lanes.length,18);
  assert.deepEqual(f.lanes[16].packets,[[9,0]]);
  assert.deepEqual(f.lanes[17].packets,[[9,0]]);
  for(const lane of f.lanes.slice(2))final(lane,String(lane.sequence));
  const result=await f.transport.finish();
  assert.equal(result.transcribed,9);
  assert.equal(result.arbitrationTotals.conclusive,18);
  assert.equal(f.budget(),0);
  assert.equal(f.retained.length,9);
 }finally{f.transport.cancel();}
});
test('buffer de espera cheio falha explicitamente depois de reter PCM, sem ampliar o limite',async()=>{const f=fixture();f.transport.config.maxQueuedBytes=2;for(let i=1;i<=9;i++)await f.block(i);await assert.rejects(f.block(10),e=>e.code==='BACKPRESSURE');assert.equal(f.retained.length,10);assert.deepEqual(f.errors,['BACKPRESSURE']);assert.equal(f.budget(),0);assert.equal(f.transport.bufferedBytes,0);});
