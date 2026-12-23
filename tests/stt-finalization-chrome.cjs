'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const final=(text,startOffset,endOffset)=>({inputTranscription:{text,startOffset,endOffset}});
const partial=(text,endOffset)=>({interimInputTranscription:{text,endOffset}});

module.exports=async function({content,evaluate,worker,locate,attach,waitFor,base,target,page,press,job,call}){
 const send=(type,payload)=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const options=await target(base+'options.html');
 const offscreen=async()=>attach((await waitFor('página offscreen',()=>locate(base+'offscreen.html'))).targetId);
 const configure=async session=>evaluate(session,'globalThis.fixtureControlledFinalization=true;fixtureSockets.length');
 const start=async(copies=1,distributed=true,sttRecognition)=>{
  await sleep(300);
  const id=randomUUID(),request={jobId:id,playerId:id,generation:1};
  const settings={api:{apiKeys:Array.from({length:copies},(_,i)=>'fixture-text-'+id+'-'+i)},sttRecognition:sttRecognition||{mode:'VERBATIM'}};
  await evaluate(worker,'chrome.storage.local.set('+JSON.stringify(settings)+')');
  assert.equal((await send('STT_CAPTURE_RESERVE',request)).success,true);
  assert.equal((await send('STT_LIVE_START',{...request,distributed,chunked:true,...(sttRecognition?{sttRecognition}:{})})).success,true);
  const session=await offscreen();
  const index=await configure(session);
  return {id,request,session,index:distributed?index:index-1};
 };
 const emit=(item,copy,value)=>evaluate(item.session,'fixtureSockets['+(item.index+copy)+'].receive('+JSON.stringify(value)+')');
 const feed=async(item,sequence,endOnly=false,chunkSequence=1)=>{
  const bytes=endOnly?0:3200;
  const reply=await send('STT_LIVE_AUDIO',{...item.request,sampleRate:16000,...(endOnly?{endOnly:true}:{audioBase64:Buffer.alloc(bytes,sequence).toString('base64')}),
   chunk:{jobId:item.id,chunkId:item.id+':'+chunkSequence,sequence:chunkSequence,packetSequence:sequence,startMs:(chunkSequence-1)*100,endMs:chunkSequence*100,
    overlapMs:0,speechAfterOverlap:true,status:endOnly?'closed':'streaming',...(endOnly?{cutReason:'finalization'}:{})}});
  assert.equal(reply.success,true,reply.error);
  assert.deepEqual(reply.audioAck,{jobId:item.id,packetSequence:sequence,bytes,kind:endOnly?'boundary':'persisted'});
 };
 const socketState=(item,copies,condition)=>waitFor('estado do WebSocket',()=>evaluate(item.session,
  'fixtureSockets.slice('+item.index+','+(item.index+copies)+').filter(socket=>'+condition+').length==='+copies));
 const stop=async(item,end,copies=1)=>{
  await feed(item,end,true);
  assert.equal((await send('STT_LIVE_STOP',{...item.request,microphoneReleased:true})).success,true);
  await socketState(item,copies,'socket.fixtureActivityEnded');
 };
 const recover=item=>evaluate(options.session,'SttRealtime.recovery.list().then(rows=>rows.find(row=>row.jobId==='+JSON.stringify(item.id)+'))');
 const stored=(item,state)=>waitFor('journal '+state,async()=>{const row=await recover(item);return row?.state===state&&row;},18000);
 const accepted=(item,text,incomplete)=>waitFor('texto final '+text,async()=>{const row=await job(item.id);return row?.text===text&&row.incomplete===incomplete&&row;});
 const pass=(label,details)=>console.log('PASS '+label+' '+JSON.stringify(details));


 if(process.env.FALAMERMO_STT_TIMEOUT_RECOVERY_ONLY){
  const item=await start(2),phrase='Olá. Hello. Hola. Hallo. Olá. Olá.';
  await evaluate(item.session,
   'globalThis.fixtureDecisionPlan=[{choice:"a"}];globalThis.fixtureDecisions=[];true');
  await feed(item,1);
  await socketState(item,2,'socket.fixturePcmBytes===3200');
  for(const copy of [0,1])await emit(item,copy,partial(phrase));
  await waitFor('hipótese antes do prazo',async()=>(await job(item.id))?.partialText===phrase);
  await stop(item,2,2);
  const result=await stored(item,'completed');
  assert.equal(result.confirmedText,phrase);
  assert.equal(result.coverageStatus,'UNKNOWN');
  assert.deepEqual(result.recoveredSequences,[1]);
  assert.deepEqual(result.unresolvedSequences,[]);
  assert.equal(result.arbitration[0].conclusive,2);
  assert.equal(result.bytes,3200);
  await accepted(item,phrase,false);
  const packets=await evaluate(options.session,'SttRealtime.recovery.packets('+JSON.stringify(item.id)+
   ',1).then(rows=>rows.map(row=>Array.from(new Uint8Array(row.pcm))))');
  assert.deepEqual(packets,[Array.from(Buffer.alloc(3200,1))]);
  pass('timeout com hipóteses iguais, Decision, PCM intacto e cobertura desconhecida',{bytes:result.bytes});
  return;
 }
 if(process.env.FALAMERMO_STT_EDITOR_REANCHOR_ONLY){
  await evaluate(worker,'chrome.storage.local.set('+JSON.stringify({ui:{dictationInsertion:'realtime'},
   api:{apiKeys:Array.from({length:9},(_,i)=>'fixture-reanchor-'+i)},sttRecognition:{mode:'VERBATIM'}})+')');
  await content('globalThis.fixtureVadInput=true;globalThis.fixtureReanchorCapture=true');
  await waitFor('modo realtime',()=>content('fixtureStt.insertionMode==="realtime"'));
  await evaluate(page.session,`(()=>{
   const field=document.querySelector('textarea'), parent=document.createElement('section');
   field.before(parent);parent.append(field);field.id='composer';field.value='';field.focus();
   const other=document.createElement('textarea');other.id='other';other.value='outro campo';document.body.append(other);
   globalThis.sent=[];
   document.addEventListener('keydown',event=>{
    if(event.target.id!=='composer'||event.key!=='Enter')return;
    event.preventDefault();sent.push(event.target.value);event.target.value='';
   });
   return true;
  })()`);
  const field=()=>evaluate(page.session,'document.querySelector("#composer")?.value');
  const expectField=async expected=>{
   try{await waitFor('valor efetivo '+expected,async()=>await field()===expected);}
   catch(error){error.message+=' '+JSON.stringify({actual:await field(),sent:await evaluate(page.session,'sent'),
    insertion:await content(`(()=>{const j=fixtureStt.liveJobs.get(fixtureStt.liveJobId),i=j?.insertion;
     return i&&{consumed:i.consumedSequence,cut:i.manualCutSequence,boundaryError:i.boundaryError,
      pending:i.pending,result:j.insertionResult,seen:i.seen,meta:i.meta.textBoundaries};})()`)});throw error;}
  };
  const started=performance.now();
  await press();
  const id=await waitFor('ditado ativo',()=>content('fixtureStt.isRecording&&fixtureStt.liveJobId'));
  const session=await offscreen();
  await waitFor('chunker ativo',()=>content('!!fixtureStt.liveCapture?.chunker'));
  const block=async(sequence)=>{
   await content(`(async()=>{const capture=fixtureStt.liveCapture,frame=new Uint8Array(3200),samples=new Int16Array(frame.buffer);
    for(let i=0;i<samples.length;i++)samples[i]=5000*Math.sin(i/9);
    for(let i=0;i<7;i++)capture.chunker.push(frame);
    capture.chunker.closeChunk('silence');await capture.audioQueue.drain();
    capture.metrics.capturedBytes=(capture.metrics.capturedBytes||0)+frame.byteLength*7;
    capture.metrics.captureChunks=(capture.metrics.captureChunks||0)+7;
    capture.metrics.capturedFrames=(capture.metrics.capturedFrames||0)+samples.length*7;})()`);
   return waitFor('réplicas do bloco '+sequence,async()=>{
    const indexes=await evaluate(session,`fixtureSockets.map((s,index)=>({index,block:s.fixtureBlock,ended:s.fixtureActivityEnded,bytes:s.fixturePcmBytes,start:s.fixtureActivityStartByte})).filter(s=>s.block===${sequence}&&s.ended&&s.bytes>0)`);
    return indexes.length>=2&&indexes;
   });
  };
  const settle=async(sockets,text)=>{
   for(const socket of sockets){
    await emit({session,index:socket.index},0,final(text,(socket.start/32000)+'s',((socket.start+socket.bytes)/32000)+'s'));
    await emit({session,index:socket.index},0,{generationComplete:true});
   }
  };
  const first=await block(1);
  const firstAt=performance.now();
  await emit({session,index:first[0].index},0,partial('rascunho'));
  await expectField('rascunho');
  const firstMs=Math.round(performance.now()-firstAt);
  pass("latência da primeira hipótese no editor dinâmico",{firstMs});
  await evaluate(page.session,'document.querySelector("#composer").setSelectionRange(8,8)');
  await call('Input.insertText',{text:' humano '},page.session);
  await expectField('rascunho humano ');
  await content('fixtureStt.liveCapture.segmentCut?.promise');
  await evaluate(page.session,`(()=>{globalThis.oldComposer=document.querySelector('#composer');globalThis.composerParent=oldComposer.parentNode;oldComposer.remove();document.querySelector('#other').focus();return true;})()`);
  // A revision while the node is absent exercises the original permanent latch.
  await emit({session,index:first[0].index},0,partial('rascunho revisto'));
  await waitFor('editor temporariamente ausente',async()=>(await job(id))?.insertion?.reason==='TARGET_REMOVED',3000);
  await evaluate(page.session,`(()=>{const field=oldComposer.cloneNode(false);field.value=oldComposer.value;composerParent.replaceWith(composerParent.cloneNode(false));document.querySelector('section').append(field);return true;})()`);
  const later=await block(2),laterAt=performance.now();
  await settle(later,'depois da lacuna');
  await expectField('rascunho humano depois da lacuna');
  const laterMs=Math.round(performance.now()-laterAt);
  assert.equal((await job(id)).text,'','o primeiro bloco ainda não consolidou');
  assert.equal(await evaluate(page.session,'document.activeElement.id'),'other');
  const enter=async sequence=>{
   await evaluate(page.session,'document.querySelector("#composer").focus()');
   const key={key:'Enter',code:'Enter',windowsVirtualKeyCode:13};
   await call('Input.dispatchKeyEvent',{...key,type:'keyDown'},page.session);
   await call('Input.dispatchKeyEvent',{...key,type:'keyUp'},page.session);
   await expectField('');
   await waitFor('fronteira confirmada depois do envio '+sequence,()=>content(
    'fixtureStt.liveJobs.get(fixtureStt.liveJobId)?.insertion.consumedSequence==='+sequence+
    '&&!fixtureStt.liveCapture?.segmentCut'));
  };
  await enter(2);
  await settle(await block(3),'segunda mensagem');
  await expectField('segunda mensagem');
  await enter(3);
  await settle(await block(4),'texto final');
  await expectField('texto final');
  await press();
  const terminal=await waitFor('ACK final após timeout do primeiro bloco',async()=>{
   const row=await job(id);return row?.insertion?.final&&row.insertion.revision===row.textRevision&&row;
  },25000);
  assert.equal(terminal.insertion.inserted,true);
  assert.equal(await field(),'texto final');
  assert.equal(await evaluate(page.session,'document.querySelector("#other").value'),'outro campo');
  assert.deepEqual(await evaluate(page.session,'sent'),['rascunho humano depois da lacuna','segunda mensagem']);
  const journal=await recover({id});
  assert.ok(journal.unresolvedResults.some(item=>item.sequence===1&&item.codes.includes('CHUNK_TIMEOUT')));
  assert.match(terminal.text,/depois da lacuna segunda mensagem texto final/);
  pass('reancoragem e dois envios no mesmo ditado, com lacuna e timeout reais do motor',
   {firstMs,laterMs,totalMs:Math.round(performance.now()-started),terminalRevision:terminal.textRevision});
  return;
 }

 if(process.env.FALAMERMO_STT_REPLAY_ONLY){
  const id=randomUUID(),source=JSON.stringify(id);
  await waitFor('RecoveryStore das Opções',()=>evaluate(options.session,'typeof SttRealtime!=="undefined"'));
  await evaluate(worker,'chrome.storage.local.set({api:{apiKeys:["fixture-replay-selected"]}})');
  await evaluate(options.session,`(async()=>{
   const recovery=SttRealtime.recovery;
   await recovery.start(${source});
   for(const sequence of [1,2]){
    const pcm=new Uint8Array(3200).fill(sequence*3);
    await recovery.append(${source},{pcm,chunk:{jobId:${source},chunkId:${source}+':'+sequence,sequence,packetSequence:sequence*2-1,startMs:(sequence-1)*100,endMs:sequence*100,overlapMs:0,status:'streaming'}});
   }
   await recovery.update(${source},{state:'incomplete',confirmedText:'texto original',unresolvedSequences:[2]});
  })()`);
  const storedRecovery=process.env.FALAMERMO_STT_REPLAY_ARCHIVED?
   ()=>evaluate(options.session,`TaskArchive.getDefault().getRecovery(${source})`):()=>recover({id});
  if(process.env.FALAMERMO_STT_REPLAY_ARCHIVED)await evaluate(options.session,`(async()=>{
   const recovery=SttRealtime.recovery,job=(await recovery.list()).find(row=>row.jobId===${source});
   await TaskArchive.getDefault().archiveRecovery(job,await recovery.packets(${source}));
   return recovery.remove(${source},{expected:job});
  })()`);
  const before=await storedRecovery();
  assert.equal(before.bytes,6400);
  const request=(sequence)=>JSON.stringify({type:'STT_RECOVERY_REPLAY_BLOCK',payload:{jobId:id,sequence}});
  assert.equal((await content('chrome.runtime.sendMessage('+request(2)+')')).success,false);
  assert.equal((await evaluate(options.session,'chrome.runtime.sendMessage('+request(1)+')')).success,false);
  await evaluate(options.session,'void chrome.runtime.sendMessage('+request(2)+').then(result=>globalThis.fixtureReplayResult=result); true');
  let replayTarget,replaySession;
  await waitFor('novo socket com apenas os bytes do bloco selecionado',async()=>{
   const result=await evaluate(options.session,'globalThis.fixtureReplayResult');
   if(result?.success===false)throw Error(result.error);
   const node=await locate(base+'offscreen.html');
   if(!node)return false;
   if(node.targetId!==replayTarget){replaySession=await attach(node.targetId);replayTarget=node.targetId;}
   try{
    const socket=await evaluate(replaySession,'fixtureSockets.find(s=>s.fixtureAccount==="fixture-replay-selected")?.fixtureActivityEnded===true');
    if(!socket)return false;
    return true;
   }catch{return false;}
  });
  const bytes=await evaluate(replaySession,'fixtureSockets.find(s=>s.fixtureAccount==="fixture-replay-selected").fixtureReplayPackets');
  assert.deepEqual(Buffer.concat(bytes.map(value=>Buffer.from(value,'base64'))),Buffer.alloc(3200,6));
  const denied=await content('chrome.runtime.sendMessage('+JSON.stringify({target:'offscreen',type:'TTS_OFFSCREEN_COMMAND',payload:{operation:'STT_LIVE_REPLAY_BLOCK',sourceJobId:id,sequence:2,apiKeys:['fixture-untrusted']}})+').catch(()=>null)');
  assert.deepEqual(denied,{success:false,error:'Origem de recuperação não autorizada.'});
  await evaluate(replaySession,`fixtureSockets.find(s=>s.fixtureAccount==='fixture-replay-selected').receive(${JSON.stringify(final('trecho recuperado','0s','0.1s'))})`);
  const recovered=await waitFor('resposta do reprocessamento',()=>evaluate(options.session,'globalThis.fixtureReplayResult'));
  assert.equal(recovered.success,true,recovered.error);
  assert.equal(recovered.text,'trecho recuperado');
  assert.equal(recovered.bytes,3200);
  assert.deepEqual(await storedRecovery(),before);
  pass('recuperação explícita de um bloco via Opções preserva os bytes e o journal original',{bytes:recovered.bytes,archived:Boolean(process.env.FALAMERMO_STT_REPLAY_ARCHIVED)});
  return;
 }
 if(process.env.FALAMERMO_STT_ARBITRATION_ONLY){
  for(const test of [
   {label:'equivalentes',texts:['mesmo texto','mesmo texto'],agreement:'EQUIVALENT'},
   {label:'valores invertidos',texts:['pague quinze reais','pague cinquenta reais'],agreement:'DIVERGENT',reverse:true},
   {label:'negação',texts:['envie agora','não envie agora'],agreement:'DIVERGENT'},
   {label:'nomes',texts:['Lúcia recebeu','Luísa recebeu'],agreement:'DIVERGENT'},
   {label:'identificadores',texts:['R$ 12,50 ID A-007','R$ 125,00 ID A-070'],agreement:'DIVERGENT'},
   {label:'extensão',texts:['um','um dois três'],agreement:'COMPATIBLE_EXTENSION',extension:true},
   {label:'incompatível maior',texts:['um','uma alternativa mais longa'],agreement:'DIVERGENT'},
   {label:'falha antes de setup',texts:['sobrevivente',''],agreement:'NO_ALTERNATIVE',setup:true},
   {label:'queda após PCM',texts:['sobrevivente',''],agreement:'NO_ALTERNATIVE',fail:true},
   {label:'só parcial',texts:['sobrevivente',''],agreement:'NO_ALTERNATIVE',partial:true},
   {label:'réplica silenciosa',texts:['sobrevivente',''],agreement:'NO_ALTERNATIVE'},
   {label:'textos após terminal',texts:['primeira','primeira'],agreement:'EQUIVALENT',late:true},
   {label:'cancelamento',texts:['recuperável',''],agreement:'CANCELLED',cancel:true},
  ]){
   const item=await start(2),[a,b]=test.texts;
   if(test.setup)await evaluate(item.session,`(()=>{
    const scheduler=fixtureGetSttScheduler(),admit=scheduler.admit;
    scheduler.admit=function(request){
     if(request.jobId===${JSON.stringify(item.id+':1:2')}){
      scheduler.admit=admit;
      throw Object.assign(Error('setup controlado indisponível'),{code:'WS_CLOSED'});
     }
     return admit.call(this,request);
    };
    return true;
   })()`);
   const activeCopies=test.setup?1:2;
   await feed(item,1);await socketState(item,activeCopies,'socket.fixturePcmBytes===3200');
   const heapBefore=(await call('Runtime.getHeapUsage',{},item.session)).usedSize;
   const firstAt=performance.now();
   await emit(item,0,partial(a,'0.04s'));
   await waitFor('hipótese da arbitragem',async()=>(await job(item.id))?.partialText===a);
   const firstMs=Math.round(performance.now()-firstAt);
  pass("latência da primeira hipótese no editor dinâmico",{firstMs});
   await stop(item,2,activeCopies);
   const stopped=performance.now();
   const sendFinal=(copy,text)=>emit(item,copy,{
    ...(test.late?final(text):final(text,'0s',!copy&&test.extension?'0.05s':'0.1s')),turnComplete:true
   });
   if(test.fail)await evaluate(item.session,'fixtureSockets['+(item.index+1)+'].close(1006,"teste");true');
   if(test.partial)await emit(item,1,partial('hipótese alternativa'));
   if(test.reverse){await sendFinal(1,b);await sleep(60);}
   await sendFinal(0,a);
   if(b&&!test.reverse){await sleep(test.late?0:60);await sendFinal(1,b);}
   if(test.late){
    await sleep(950);
    assert.equal((await recover(item)).state,'recording');
    for(const copy of [0,1])await emit(item,copy,final('segunda'));
   }
   const heapDuring=(await call('Runtime.getHeapUsage',{},item.session)).usedSize;
   if(test.cancel){
    assert.equal((await send('STT_LIVE_CANCEL',{...item.request,microphoneReleased:true})).success,true);
   }
   const row=await stored(item,test.cancel?'cancelled':'completed');
   const decision=row.arbitration[0];
   assert.equal(decision.agreement,test.agreement);
   assert.equal(decision.requested,2);
   assert.equal(decision.admitted,activeCopies);
   assert.equal(decision.fed,activeCopies);
   assert.equal(decision.failed,test.fail||test.setup?1:0);
   assert.equal(row.bytes,3200);
   if(!test.cancel){
    const expected=test.extension?b:test.late?a+' segunda':a;
    assert.equal(row.confirmedText,expected);
    await accepted(item,expected,false);
    assert.equal(row.audioLossStatus,'NOT_DEMONSTRATED');
    assert.equal(decision.degraded,!b);
    assert.equal(decision.conclusive,b?2:1);
   }else assert.equal(row.unresolvedResults[0].text,a);
   assert.ok(!JSON.stringify(row.arbitration).includes(JSON.stringify(a)));
   pass(test.label,{firstMs,stopToJournalMs:Math.round(performance.now()-stopped),decisionMs:decision.decisionMs,waitMs:decision.waitMs,
    metadataBytes:Buffer.byteLength(JSON.stringify(decision)),offscreenHeapDeltaBytes:heapDuring-heapBefore,agreement:decision.agreement});
  }
  return;
 }
 if(!process.env.FALAMERMO_STT_MANUAL_ONLY){
 for(const copies of [1,2]){
  const item=await start(copies);
  await feed(item,1);
  await socketState(item,copies,'socket.fixturePcmBytes>0');
  for(let copy=0;copy<copies;copy++)await emit(item,copy,partial('hipótese divergente'));
  await waitFor('hipótese rápida',async()=>(await job(item.id))?.partialText==='hipótese divergente');
  await stop(item,2,copies);
  const stopped=performance.now();
  await sleep(380);
  for(let copy=0;copy<copies;copy++){
   await emit(item,copy,final('primeira frase'));
   await emit(item,copy,{generationComplete:true});
  }
  await sleep(350);
  assert.notEqual((await recover(item)).state,'completed');
  for(let copy=0;copy<copies;copy++)await emit(item,copy,final('frase tardia'));
  const row=await stored(item,'completed');
  const ms=Math.round(performance.now()-stopped);
  assert.ok(ms<4000,'finalização aguardou demais: '+ms);
  assert.equal(row.coverageStatus,'UNKNOWN');
  assert.equal(row.bytes,3200);
  await accepted(item,'primeira frase frase tardia',false);
  pass('terminal Gemini separado',{copies,stopToJournalMs:ms,bytes:row.bytes});
 }
 for(const delay of [901,2000,5000]){
  const copies=delay===2000?2:1,item=await start(copies);
  await feed(item,1);await socketState(item,copies,'socket.fixturePcmBytes>0');
  const beginning=performance.now();
  await emit(item,0,partial('primeira'));
  await waitFor('primeira hipótese publicada',async()=>(await job(item.id))?.partialText==='primeira');
  const firstMs=Math.round(performance.now()-beginning);
  await feed(item,2);await stop(item,3,copies);
  const stopped=performance.now();
  await emit(item,0,final('primeira parte','0s','0.1s'));
  if(copies===2)await emit(item,1,final('outra réplica','0s','0.06s'));
  await emit(item,0,partial('segunda hipó'));
  await waitFor('hipótese sem offsets publicada',async()=>(await job(item.id))?.partialText?.includes('segunda hipó'));
  await sleep(delay);
  assert.notEqual((await recover(item)).state,'completed');
  await emit(item,0,final('segunda hipótese','0.1s','0.2s'));
  const row=await stored(item,'completed');
  assert.equal(row.bytes,6400);
  await accepted(item,'primeira parte segunda hipótese',false);
  pass('segmento tardio '+delay,{firstMs,stopToJournalMs:Math.round(performance.now()-stopped),bytes:row.bytes,copies});
 }

 const early=await start();
 await feed(early,1);await socketState(early,1,'socket.fixturePcmBytes>0');
 await emit(early,0,final('primeira parte','0s','0.1s'));
 await feed(early,2);await stop(early,3);
 await emit(early,0,{turnComplete:true,generationComplete:true});
 await emit(early,0,partial('cauda sem offset'));
 const started=performance.now();
 const timeout=await stored(early,'incomplete');
 assert.equal(timeout.confirmedText,'primeira parte');
 assert.equal(timeout.unresolvedResults[0].partialText,'cauda sem offset');
 assert.deepEqual(timeout.unresolvedResults[0].codes,['CHUNK_TIMEOUT']);
 assert.equal(timeout.transcriptionOutcome,'UNCERTAIN');
 assert.equal(timeout.bytes,6400);
 await accepted(early,'primeira parte',true);
 pass('confirmação anterior ao último PCM e ausência de resultado conclusivo',{ms:Math.round(performance.now()-started),bytes:timeout.bytes});

 const failed=await start();
 await feed(failed,1);await socketState(failed,1,'socket.fixturePcmBytes>0');await stop(failed,2);
 await emit(failed,0,final('trecho confirmado','0s','0.05s'));
 await emit(failed,0,partial('trecho provisório','0.09s'));
 await evaluate(failed.session,'fixtureSockets['+failed.index+'].close(1006,"teste");true');
 const error=await stored(failed,'incomplete');
 assert.equal(error.transcriptionOutcome,'TRANSPORT_ERROR');
 assert.equal(error.confirmedText,'trecho confirmado');
 assert.equal(error.unresolvedResults[0].partialText,'trecho provisório');
 assert.equal(error.bytes,3200);
 await accepted(failed,'trecho confirmado',true);
 pass('queda após confirmação parcial',{bytes:error.bytes});

 const cancelled=await start();
 await feed(cancelled,1);await socketState(cancelled,1,'socket.fixturePcmBytes>0');await stop(cancelled,2);
 await emit(cancelled,0,final('texto recuperável','0s','0.05s'));
 const beginCancel=performance.now();
 assert.equal((await send('STT_LIVE_CANCEL',{...cancelled.request,microphoneReleased:true})).success,true);
 const saved=await stored(cancelled,'cancelled');
 assert.equal(saved.transcriptionOutcome,'CANCELLED');
 assert.equal(saved.unresolvedResults[0].text,'texto recuperável');
 assert.equal(saved.bytes,3200);
 pass('cancelamento durante espera',{ms:Math.round(performance.now()-beginCancel),bytes:saved.bytes});

 const alternate=await start(1,false);
 await feed(alternate,1);await feed(alternate,2);await stop(alternate,3);
 await emit(alternate,0,final('primeira parte','0s','0.1s'));
 await sleep(901);
 await emit(alternate,0,final('segunda parte','0.1s','0.2s'));
 const alternateJournal=await stored(alternate,'completed');
 assert.equal(alternateJournal.confirmedText,'primeira parte segunda parte');
 assert.equal(alternateJournal.bytes,6400);
 pass('rota alternativa conserva segmentos sucessivos',{bytes:alternateJournal.bytes});

 const activities=await start(1,false);
 await feed(activities,1,false,1);await feed(activities,2,true,1);
 await feed(activities,3,false,2);await feed(activities,4,true,2);
 await socketState(activities,1,'socket.fixtureActivityEnded');
 assert.equal((await send('STT_LIVE_STOP',{...activities.request,microphoneReleased:true})).success,true);
 await emit(activities,0,final('atividade um','0s','0.1s'));
 await sleep(901);
 assert.notEqual((await recover(activities)).state,'completed');
 await emit(activities,0,final('atividade dois','0.1s','0.2s'));
 const activityJournal=await stored(activities,'completed');
 assert.equal(activityJournal.confirmedText,'atividade um atividade dois');
 assert.equal(activityJournal.bytes,6400);
 await accepted(activities,'atividade um atividade dois',false);
 pass('rota alternativa associa duas atividades por offsets globais',{bytes:activityJournal.bytes});

 const smart=await start(1,true,{mode:'SMART'});
 for(let sequence=1;sequence<=10;sequence++)await feed(smart,sequence,false,1);
 await socketState(smart,1,'socket.fixturePcmBytes===32000');
 assert.equal(await evaluate(smart.session,'fixtureSockets['+smart.index+'].fixtureSetup.inputAudioTranscription.mode'),'SMART');
 await emit(smart,0,{inputTranscription:{text:'fala inicial e cauda'}});
 const firstAt=performance.now();
 await emit(smart,0,partial('fala após silêncio'));
 await waitFor('hipótese SMART sem timestamps',async()=>(await job(smart.id))?.previewText==='fala após silêncio');
 const firstHypothesisMs=Math.round(performance.now()-firstAt);
 const stoppedAt=performance.now();await stop(smart,11);
 await emit(smart,0,{inputTranscription:{text:'fala após silêncio e pausa'},turnComplete:true});
 const smartJournal=await stored(smart,'completed');
 await accepted(smart,'fala após silêncio e pausa',false);
 assert.equal(smartJournal.confirmedText,'fala após silêncio e pausa');
 assert.equal(smartJournal.coverageStatus,'UNKNOWN');
 assert.equal(smartJournal.audioLossStatus,'NOT_DEMONSTRATED');
 assert.equal(smartJournal.pcmIntegrityStatus,'LOCAL_PERSISTED');
 const finalizationMs=Math.round(performance.now()-stoppedAt);
 pass('SMART encerra operacionalmente com cobertura desconhecida',{firstHypothesisMs,finalizationMs,coverageStatus:smartJournal.coverageStatus,pcmIntegrityStatus:smartJournal.pcmIntegrityStatus,bytes:smartJournal.bytes});

 await evaluate(worker,'chrome.storage.local.set({ui:{dictationInsertion:"realtime"},api:{apiKeys:["fixture-editor-success"]},sttRecognition:{mode:"VERBATIM"}})');
 await waitFor('modo realtime para ACK final',()=>content('fixtureStt.insertionMode==="realtime"'));
 await evaluate(page.session,'(()=>{const field=document.querySelector("textarea");field.focus();field.value="";field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"deleteContentBackward",data:null}));return true;})()');
 await press();
 const successId=await waitFor('captura para ACK final',()=>content('fixtureStt.isRecording&&fixtureStt.liveJobId'));
 const editorSession=await offscreen(),beforeSuccessSockets=0;
 const successIndex=await waitFor('socket da revisão final',()=>evaluate(editorSession,'(()=>{const i=fixtureSockets.slice('+beforeSuccessSockets+').findIndex(socket=>socket.fixtureAccount==="fixture-editor-success");return i<0?0:'+beforeSuccessSockets+'+i+1;})()'))-1;
 const successful={id:successId,session:editorSession,index:successIndex};
 await socketState(successful,1,'socket.fixturePcmBytes>0');
 await press();
 await waitFor('PCM encerrado para revisão final',()=>evaluate(successful.session,
  'fixtureSockets.slice('+beforeSuccessSockets+').filter(socket=>socket.fixtureAccount==="fixture-editor-success"&&socket.fixturePcmBytes>0).length>0&&fixtureSockets.slice('+beforeSuccessSockets+').filter(socket=>socket.fixtureAccount==="fixture-editor-success"&&socket.fixturePcmBytes>0).every(socket=>socket.fixtureActivityEnded)'));
 const successSockets=await evaluate(successful.session,'fixtureSockets.map((socket,index)=>({index,account:socket.fixtureAccount,block:socket.fixtureBlock,startByte:socket.fixtureActivityStartByte||0,bytes:socket.fixturePcmBytes||0,ended:!!socket.fixtureActivityEnded})).filter(item=>item.index>='+beforeSuccessSockets+'&&item.account==="fixture-editor-success"&&item.bytes>0).sort((a,b)=>a.block-b.block)');
 assert.ok(successSockets.length>0);
 const confirmedPieces=successSockets.map((_,i)=>'Bloco '+(i+1)+' confirmado'),confirmedText=confirmedPieces.join(' ');
 for(let i=0;i<successSockets.length;i++){const socket=successSockets[i];await emit(successful,socket.index-successful.index,final(confirmedPieces[i],(socket.startByte/32000)+'s',((socket.startByte+socket.bytes)/32000)+'s'));}
 const completed=await waitFor('ACK do editor antes da conclusão',async()=>{const row=await job(successId);return row?.status==='completed'&&row.insertion?.final===true&&row.insertion.revision===row.textRevision&&row.insertion.inserted===true&&row;});
 assert.equal(completed.text,confirmedText);
 assert.equal(completed.microphoneReleased,true);
 assert.equal(await evaluate(page.session,'document.querySelector("textarea").value'),confirmedText);
 pass('ACK da última revisão antecede a conclusão',{revision:completed.insertion.revision,characters:completed.insertion.characters});

 const startEditor=async key=>{
  await evaluate(worker,'chrome.storage.local.set({api:{apiKeys:['+JSON.stringify(key)+']}})');
  await press();
  const id=await waitFor('novo ditado no mesmo editor',()=>content('fixtureStt.isRecording&&fixtureStt.liveJobId'));
  const session=await offscreen();
  const index=await waitFor('PCM do novo ditado',()=>evaluate(session,`fixtureSockets.findIndex(s=>s.fixtureAccount===${JSON.stringify(key)}&&s.fixturePcmBytes>0)+1`))-1;
  return {id,session,index};
 };
 const stopEditor=async item=>{
  await press();
  await waitFor('microfone liberado',()=>content('!fixtureStt.liveCapture'));
  await socketState(item,1,'socket.fixtureActivityEnded');
 };
 const first=await startEditor('fixture-editor-consecutive-a');
 await stopEditor(first);
 const second=await startEditor('fixture-editor-consecutive-b');
 assert.notEqual(first.id,second.id);
 await stopEditor(second);
 for(const [item,text] of [[second,'Dois dois.'],[first,'Um.']]){
  await emit(item,0,final(text));
  await emit(item,0,{generationComplete:true});
 }
 await waitFor('ACKs terminais dos dois ditados',async()=>{
  const a=await job(first.id),b=await job(second.id);
  return [a,b].every(row=>row?.status==='completed'&&row.insertion?.final&&row.insertion.inserted);
 });
 assert.equal(await evaluate(page.session,'document.querySelector("textarea").value'),confirmedText+' Um. Dois dois.');
 pass('Stop e novo ditado no mesmo editor antes da finalização',{independent:true,terminalAcks:2});
 }

 const manualTimeout=process.env.FALAMERMO_STT_MANUAL_TIMEOUT_ONLY==='1';
 for(let attempt=1;attempt<=(manualTimeout?1:10);attempt++){
  const account='fixture-manual-probe-'+attempt;
  await evaluate(worker,'chrome.storage.local.set({ui:{dictationInsertion:"realtime"},api:{apiKeys:['+JSON.stringify(account)+']}})');
  await content('globalThis.fixtureVadInput=true');
  await waitFor('modo realtime para preservação manual',()=>content('fixtureStt.insertionMode==="realtime"'));
  await evaluate(page.session,'(()=>{const field=document.querySelector("textarea");field.focus();field.value="";field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"deleteContentBackward",data:null}));return true;})()');
  await press();
  const manualId=await waitFor('captura da edição manual',()=>content('fixtureStt.isRecording&&fixtureStt.liveJobId'));
  const manualSession=await offscreen();
  await waitFor('pipeline da edição manual',()=>content('fixtureStt.liveCapture?.chunker&&fixtureStt.liveCapture?.audioQueue'));
  const manualForwarded=await content(`(async()=>{const c=fixtureStt.liveCapture,frame=new Uint8Array(3200),samples=new Int16Array(frame.buffer);for(let i=0;i<samples.length;i++)samples[i]=5000*Math.sin(2*Math.PI*180*i/16000);for(let i=0;i<7;i++)c.chunker.push(frame);c.chunker.closeChunk('silence');await c.audioQueue.drain();c.metrics.capturedBytes=(c.metrics.capturedBytes||0)+frame.byteLength*7;c.metrics.captureChunks=(c.metrics.captureChunks||0)+7;c.metrics.capturedFrames=(c.metrics.capturedFrames||0)+samples.length*7;return {capturedBytes:c.metrics.capturedBytes,forwardedBytes:c.metrics.forwardedBytes,jobId:c.jobId,mode:fixtureStt.liveJobs.get(c.jobId)?.mode};})()`);
  assert.equal(manualForwarded.capturedBytes,22400);
  assert.equal(manualForwarded.forwardedBytes,22400);
  const manualIndex=await waitFor('socket da edição manual',()=>evaluate(manualSession,'fixtureSockets.findIndex(socket=>socket.fixtureAccount==='+JSON.stringify(account)+'&&socket.fixturePcmBytes>0)+1'))-1;
  await waitFor('PCM da edição manual',()=>evaluate(manualSession,'fixtureSockets['+manualIndex+'].fixturePcmBytes>0&&fixtureSockets['+manualIndex+'].fixtureActivityEnded'));
  const manualItem={id:manualId,session:manualSession,index:manualIndex};
  await emit(manualItem,0,partial('rascunho manual'));
  await waitFor('hipótese no campo da edição manual',()=>evaluate(page.session,'document.querySelector("textarea").value==="rascunho manual"'));
  await evaluate(page.session,'(()=>{const field=document.querySelector("textarea");field.focus();field.setSelectionRange(field.value.length,field.value.length);return true;})()');
  await call('Input.insertText',{text:' MEU'},page.session);
  await waitFor('edição do usuário preservada',()=>evaluate(page.session,'document.querySelector("textarea").value==="rascunho manual MEU"'));
  await content('new Promise(resolve=>{const c=fixtureStt.liveCapture;if(!c.segmentCut)resolve(c.chunker.sequence);else c.segmentCut.promise.then(resolve)})');
  await press();
  await waitFor('captura manual liberada',()=>content('!fixtureStt.isRecording&&!fixtureStt.liveCapture'));
  const manualBytes=await evaluate(manualSession,'fixtureSockets['+manualIndex+'].fixturePcmBytes');
  if(manualTimeout){
   await evaluate(manualSession,'globalThis.fixtureDecisionPlan=[{choice:"a"}];true');
   await sleep(1000);
   await emit(manualItem,0,partial('rascunho manual'));
   const journal=await stored(manualItem,'completed');
   assert.deepEqual(journal.recoveredSequences,[1]);
  }else await emit(manualItem,0,final('rascunho manual','0s',(manualBytes/32000)+'s'));
  const manualTerminal=await waitFor('ACK terminal após preservação manual',async()=>{const row=await job(manualId);return ['completed','error'].includes(row?.status)&&row.insertion?.final===true&&row.insertion.revision===row.textRevision&&row;},5000);
  assert.equal(manualTerminal.insertion.inserted,false);
  assert.equal(manualTerminal.insertion.reason,'MANUAL_EDIT_PRESERVED');
  assert.equal(await evaluate(page.session,'document.querySelector("textarea").value'),'rascunho manual MEU');
  pass(manualTimeout?'revisão recuperada por timeout preserva edição manual':'ACK terminal preserva edição manual '+attempt,{status:manualTerminal.status,revision:manualTerminal.insertion.revision,field:'rascunho manual MEU'});
 }
};
