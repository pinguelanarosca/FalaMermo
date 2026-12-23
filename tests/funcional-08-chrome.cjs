'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

module.exports=async({content,evaluate,worker,locate,attach,waitFor,base,target})=>{
 const send=(type,payload={})=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const options=await target(base+'options.html');
 const option=expression=>evaluate(options.session,expression);
 const settings=async value=>evaluate(worker,'chrome.storage.local.set('+JSON.stringify(value)+')');
 const state=async()=>(await send('HUD_GLOBAL_GET')).state;
 const get=async id=>(await state()).jobs.find(job=>job.jobId===id);
 const status=(id,value)=>waitFor(id+' '+value,async()=>{const job=await get(id);return job?.status===value&&job;});
 const action=async(id,action,data={})=>{
  const result=await send('HUD_GLOBAL_COMMAND',{jobId:id,action,...data});
  assert.equal(result?.success,true,result?.error);
 };
 async function narrate(text){
  const created=await send('HUD_GLOBAL_CREATE');
  const id=created.state.activeTaskId;
  await action(id,'edit',{text});
  await action(id,'play');
  return id;
 }
 await settings({api:{apiKeys:['fixture-functional-only']}});
 await waitFor('controles das opções',()=>option('document.querySelector("#agentInterpretationModel")?.options.length===4'));
 assert.deepEqual(await option('Array.from(document.querySelector("#agentInterpretationThinking").options, item=>item.value)'),['LOW','MEDIUM','HIGH','XHIGH']);
 assert.equal(await option('document.querySelector("#globalVision").closest("[role=tabpanel]").id'),'lab-panel-translation');
 await option(`(()=>{const model=document.querySelector('#agentInterpretationModel');model.value='gemini-3.6-flash';model.onchange();return true})()`);
 assert.deepEqual(await option('Array.from(document.querySelector("#agentInterpretationThinking").options,item=>item.value)'),['MINIMAL','LOW','MEDIUM','HIGH']);
 console.log('PASS opções de interpretação por agente e aba de tradução');

 const first=await narrate('Narração interrompida.');
 const document=await waitFor('offscreen',()=>locate(base+'offscreen.html'));
 const audio=await attach(document.targetId);
 const run=expression=>evaluate(audio,expression);
 const turns=()=>run('fixtureTurns.length');
 const turnCount=(count)=>waitFor('turno '+count,async()=>await turns()===count);
 const pcm=(index,seconds,complete=true)=>run(`fixtureTurns[${index}].receive({...fixturePcm(${seconds}),turnComplete:${complete}});true`);
 const player=id=>run('fixtureJobs.get('+JSON.stringify(id)+')?.player.status()');
 await turnCount(1);
 assert.equal(await run('fixtureTurns[0].fixtureSetup.model'),'models/gemini-4-live');
 await pcm(0,1,false);
 assert.equal((await player(first)).availableEnd,0);
 await run('fixtureTurns[0].close(1011,"fixture transport failure");true');
 await turnCount(2);
 assert.equal(await run('fixtureTurns[1].fixtureSetup.model'),'models/gemini-3.8-live');
 await pcm(1,8);
 await status(first,'playing');
 const played=(await player(first)).currentTime;
 assert.ok((await player(first)).duration===8);
 const r=await send('HUD_GLOBAL_TOGGLE');
 assert.equal(r?.success,true,r?.error);
 const pause=await status(first,'paused');
 assert.ok(pause.progress.currentTime>=played);
 assert.equal(Object.hasOwn((await state()).playback,'paused'),false);
 const manual=await narrate('Pausa manual.');
 await turnCount(3);await pcm(2,8);await status(manual,'playing');
 await action(manual,'pause');await status(manual,'paused');
 const fresh=await narrate('Narração nova após pausa geral.');
 await turnCount(4);await pcm(3,8);await status(fresh,'playing');
 await action(fresh,'pause');
 const resumed=await send('HUD_GLOBAL_TOGGLE');
 assert.equal(resumed?.success,true,resumed?.error);
 await status(first,'playing');
 assert.ok((await player(first)).currentTime>=pause.progress.currentTime);
 await status(manual,'paused');
 await status(fresh,'paused');
 console.log('PASS TTS com chave única, fallback após PCM parcial, pausa geral por conjunto, posição e novas narrações');

 await settings({api:{apiKeys:['fixture-functional-parallel-one','fixture-functional-parallel-two']}});
 const pairStart=await turns();
 const parallel=await narrate('Dois blocos em paralelo. '+('Frase para ordenar. '.repeat(70)));
 await turnCount(pairStart+2);
 const lanes=await run(`fixtureTurns.slice(${pairStart}).map(turn=>({key:turn.fixtureAccount,text:JSON.parse(turn.fixtureTurn.turns[0].parts[0].text).textToNarrate}))`);
 assert.equal(new Set(lanes.map(lane=>lane.key)).size,2);
 const firstLane=lanes.findIndex(lane=>lane.text.startsWith('Dois blocos em paralelo.'));
 assert.ok(firstLane>=0);
 await pcm(pairStart+1-firstLane,2);
 assert.equal((await player(parallel)).availableEnd,0);
 await pcm(pairStart+firstLane,5);
 await status(parallel,'playing');
 assert.equal((await player(parallel)).duration,7);
 await action(parallel,'stop');
 console.log('PASS TTS multichave recebe blocos fora de ordem e toca na ordem do texto');
 await settings({api:{apiKeys:['fixture-functional-reservation']}});

 const before=await turns();
 const multiple=await narrate('Primeiro parágrafo.\n\n'+('Frase seguinte. '.repeat(110)));
 await turnCount(before+1);
 await pcm(before,1);
 await turnCount(before+2);
 assert.equal(await run(`fixtureTurns[${before}]===fixtureTurns[${before+1}]`),true);
 const panic=await send('HUD_GLOBAL_PANIC');
 assert.equal(panic?.success,true,panic?.error);
 assert.equal(panic?.remoteStopped,true);
 const cancellation=await status(multiple,'cancelled');
 assert.ok(cancellation);
 const remaining=await locate(base+'offscreen.html');
 if(remaining?.targetId===document.targetId)assert.equal(await run(`fixtureTurns[${before}].readyState`),3);
 console.log('PASS WebSocket reservado reutilizado e liberado pela parada geral');

 const ditado=async({mode,plan,text,secondText='Segunda candidata.'})=>{
  const id=randomUUID(),request={jobId:id,playerId:id,generation:1};
  await settings({api:{apiKeys:['fixture-functional-only']},sttRecognition:{mode}});
  assert.equal((await send('STT_CAPTURE_RESERVE',request)).success,true);
  assert.equal((await send('STT_LIVE_START',{...request,distributed:true,chunked:true})).success,true);
  const target=await waitFor('offscreen STT',()=>locate(base+'offscreen.html'));
  const session=await attach(target.targetId),scope=expression=>evaluate(session,expression);
  await scope('globalThis.fixtureDecisionPlan='+JSON.stringify(plan)+'; globalThis.fixtureFinalPhrase='+JSON.stringify(text)+';globalThis.fixtureDecisions=[];true');
  let packetSequence=0;
  const packet=(sequence,endOnly)=>send('STT_LIVE_AUDIO',{...request,sampleRate:16000,
   ...(endOnly?{endOnly:true}:{audioBase64:Buffer.alloc(3200,5).toString('base64')}),
   chunk:{jobId:id,chunkId:id+':'+sequence,sequence,packetSequence:++packetSequence,startMs:(sequence-1)*100,endMs:sequence*100,
    overlapMs:0,speechAfterOverlap:true,status:endOnly?'closed':'streaming',...(endOnly?{cutReason:'finalization'}:{})}});
  for(const sequence of [1,2]){
   assert.equal((await packet(sequence,false)).success,true);
   assert.equal((await packet(sequence,true)).success,true);
   await waitFor('decisão '+sequence,async()=>{
    const current=await get(id);
    return sequence===1?await scope('fixtureDecisions.length')>=plan.length-1:current?.text?.length>0;
   });
   if(sequence===1)await scope('globalThis.fixtureFinalPhrase='+JSON.stringify(secondText)+';true');
  }
  const decisions=await scope('fixtureDecisions'),setups=await scope('fixtureSttSetups');
  assert.equal((await send('HUD_CAPTURE_STATE',{jobId:id,microphoneReleased:true})).success,true);
  assert.equal((await send('STT_LIVE_STOP',request)).success,true);
  const ending=await waitFor('ditado saiu da geração',async()=>{const job=await get(id);return /inserting|completed|error/.test(job?.status)&&job;});
  return {ending,decisions,setups};
 };
 const accepted=await ditado({mode:'VERBATIM',text:'Candidata inicial.',plan:[
  {http:503},{choice:'r02',retranscription:'Candidata recuperada.'},{choice:'a'},{choice:'a'},
 ]});
 assert.deepEqual(accepted.decisions.map(entry=>entry.model),['gemini-decision-2','gemini-decision-1','gemini-decision-2','gemini-decision-2']);
 assert.ok(accepted.ending.text.includes('Candidata recuperada.'),accepted.ending.text);
 assert.ok(!accepted.ending.text.includes('Candidata inicial.'));
 assert.ok(accepted.decisions.every(({input})=>Object.keys(input).every(key=>['context','A','B','mode','replicaAgreement'].includes(key))));
 assert.ok(accepted.decisions.every(({input})=>input.mode==='VERBATIM'&&input.replicaAgreement==='NO_ALTERNATIVE'));
 assert.equal(accepted.setups.at(-1).inputAudioTranscription.mode,'VERBATIM');
 assert.ok(accepted.setups.every(setup=>setup.generationConfig.responseModalities[0]==='TEXT'));
 console.log('PASS Decision 2 → Decision 1 → retomada da prioridade, retranscrição e confirmação VERBATIM');
 const refused=await ditado({mode:'SMART',text:'Candidata inicial.',plan:[
  {choice:'r01',retranscription:'Candidata ainda inadequada.'},{choice:'r03'},{choice:'a'},
 ]});
 assert.equal(refused.decisions.length,3);
 assert.equal(refused.setups.at(-1).inputAudioTranscription.mode,'SMART');
 assert.equal(refused.ending.text,'Segunda candidata.');
 assert.deepEqual(refused.ending.contextualDiscards,[{sequence:1,reasons:['R01','R03']}]);
 console.log('PASS SMART com descarte após duas rejeições, motivos e continuidade');
 const mixed='Tá, tá, keep going, eu blépt…', fragment='E se…';
 const multilingual=await ditado({mode:'VERBATIM',text:mixed,secondText:fragment,plan:[
  {choice:'r04'},{choice:'r05'},{choice:'a'},
 ]});
 assert.deepEqual(multilingual.decisions.map(({input})=>[input.context,input.A]),[['',mixed],['',mixed],[mixed,fragment]]);
 assert.equal(multilingual.ending.text,mixed+' '+fragment);
 console.log('PASS VERBATIM mantém português, inglês, neologismo, repetição e fragmento após códigos inválidos');
 await settings({api:{apiKeys:['fixture-functional-timeout']}});
 const silence=await narrate('Teste de primeiro resultado atrasado.');
 const timeoutTarget=await waitFor('offscreen para prazo',()=>locate(base+'offscreen.html'));
 const timeoutSession=await attach(timeoutTarget.targetId),clock=()=>performance.now();
 const timeoutState=()=>evaluate(timeoutSession,`fixtureTurns
  .filter(turn=>JSON.parse(turn.fixtureTurn.turns[0].parts[0].text).textToNarrate==='Teste de primeiro resultado atrasado.')
  .map(turn=>turn.fixtureSetup.model)`);
 await waitFor('turno original pendente',async()=>(await timeoutState()).length===1);
 const timerStarted=clock();
 await waitFor('fallback após silêncio inicial',async()=>{
  const job=await get(silence);
  assert.equal(job?.status,'connecting',JSON.stringify({status:job?.status,error:job?.error}));
  return (await timeoutState()).length===2;
 },16000);
 const elapsed=Math.round(clock()-timerStarted);
 assert.ok(elapsed>8500&&elapsed<15000,elapsed);
 assert.deepEqual(await timeoutState(),['models/gemini-4-live','models/gemini-3.8-live']);
 await action(silence,'stop');
 console.log('PASS fallback após primeiro resultado sem progresso · '+elapsed+' ms observados');


};
