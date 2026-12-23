'use strict';
const assert=require('node:assert/strict');
module.exports=async({content,evaluate,worker,locate,attach,waitFor,base,target,call,page,contexts})=>{
 const pass=(name,data={})=>console.log('PASS '+name+' '+JSON.stringify(data));
 const options=await target(base+'options.html'),popup=await target(base+'popup.html');
 const from=session=>(type,payload={})=>evaluate(session,'chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const op=from(options.session),pop=from(popup.session),main=(type,payload={})=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const state=async()=>(await op('HUD_GLOBAL_GET')).state;
 const job=async id=>(await state()).jobs.find(j=>j.jobId===id);
 const status=(id,value)=>waitFor(id+' '+value,async()=>(await job(id))?.status===value);
 async function contentSender(tab){
  const context=await waitFor('content in new surface',async()=>{
   for(const c of contexts.get(tab.session)||[])if(!c.auxData?.isDefault&&await evaluate(tab.session,'typeof chrome!=="undefined"&&chrome.runtime?.id==='+JSON.stringify(base.split('/')[2]),c.id))return c.id;
  });
  return(type,payload={})=>evaluate(tab.session,'chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')',context);
 }
 const url=await evaluate(page.session,'location.origin+"/"');
 const windowTab=await target(url,{newWindow:true}),other=await contentSender(windowTab);
 const one=await call('Browser.getWindowForTarget',{targetId:page.targetId}),two=await call('Browser.getWindowForTarget',{targetId:windowTab.targetId});
 assert.notEqual(one.windowId,two.windowId);
 await evaluate(page.session,'navigator.serviceWorker.ready');
 await call('PWA.install',{manifestId:url,installUrlOrBundleUrl:url});
 try{
  await call('PWA.changeAppUserSettings',{manifestId:url,displayMode:'standalone'});
  await call('PWA.launch',{manifestId:url});
  const info=await waitFor('PWA target',async()=>(await call('Target.getTargets')).targetInfos.find(t=>t.type==='page'&&t.url===url&&![page.targetId,windowTab.targetId].includes(t.targetId)));
  const app={targetId:info.targetId,session:await attach(info.targetId)},pwa=await contentSender(app);
  assert.equal(await evaluate(app.session,"matchMedia('(display-mode: standalone)').matches"),true);
  const act=async(id,action,values={},send=op)=>{const r=await send('HUD_GLOBAL_COMMAND',{jobId:id,action,...values});assert.equal(r.success,true,JSON.stringify(r));return r;};
  const sources=[[main,'Narração A.'],[other,'Narração B.'],[process.env.FALAMERMO_GLOBAL_PAUSE_BASELINE?op:main,'Pausa manual anterior.'],[pwa,'Narração na PWA.']];
  const ids=[];
  let audio;
  const turns=()=>evaluate(audio,'fixtureTurns.length');
  const player=id=>evaluate(audio,'fixtureJobs.get('+JSON.stringify(id)+')?.player.status()');
  for(let i=0;i<sources.length;i++){
   const [sender,text]=sources[i],started=await sender('TTS_REQUEST',{text,agentId:'narrator'});assert.equal(started.success,true,JSON.stringify(started));
   const created=(await state()).jobs.find(j=>j.text===text);assert.ok(created);ids.push(created.jobId);
   audio??=await attach((await waitFor('offscreen',()=>locate(base+'offscreen.html'))).targetId);
   await waitFor('provider turn '+i,async()=>await turns()===i+1);
   await evaluate(audio,'fixtureTurns['+i+'].receive(fixturePcm(30))');
   await status(ids[i],'playing');
  }
  if(!process.env.FALAMERMO_GLOBAL_PAUSE_BASELINE)assert.equal((await job(ids[0])).status,'playing','same-tab Play must not pause another task');
  const origins=(await state()).jobs.filter(j=>ids.includes(j.jobId)).map(j=>j.origin.tabId);
  assert.ok(new Set(origins).size>=3,JSON.stringify(origins));
  await act(ids[2],'pause');await status(ids[2],'paused');
  if(!process.env.FALAMERMO_GLOBAL_PAUSE_BASELINE){
   await content('document.querySelector("textarea").focus();void fixtureStt.startLiveRecording("narrator")');
   await waitFor('physical STT capture',()=>content('fixtureStt.isRecording&&fixtureStt.liveCapture?.physicalFrames>0'));
  }
  const global=async(send,action)=>{const r=await send('HUD_GLOBAL_TOGGLE',{action});assert.equal(r.success,true,JSON.stringify(r));return r;};
  await global(pop,'pause');
  if(process.env.FALAMERMO_GLOBAL_PAUSE_BASELINE){
   const observed=(await state()).jobs.map(j=>({id:j.jobId,status:j.status}));console.log('BASELINE '+JSON.stringify(observed));
   assert.ok(observed.every(j=>j.status==='paused'),'all profile playback must pause');return;
  }
  const captureFrames=await content('fixtureStt.liveCapture.physicalFrames');
  const positions=[];
  for(const id of ids){await status(id,'paused');const s=await player(id);assert.equal(s.contextState,'suspended');assert.equal(s.workletPaused,true);assert.equal(s.outputMuted,true);positions.push(s.currentTime);}
  await new Promise(r=>setTimeout(r,180));
  for(let i=0;i<ids.length;i++)assert.equal((await player(ids[i])).currentTime,positions[i]);
  assert.equal((await state()).playback.paused,true);
  assert.equal(await content('fixtureStt.isRecording'),true);
  assert.ok(await content('fixtureStt.liveCapture.physicalFrames')>captureFrames);
  pass('profile pause confirms all players across tabs, windows and installed PWA',{players:ids.length,positions});
  const blocked=await op('HUD_GLOBAL_COMMAND',{jobId:ids[2],action:'resume'});assert.equal(blocked.success,false);assert.equal(blocked.code,'GLOBAL_PAUSED');
  const next=await main('TTS_REQUEST',{text:'Áudio novo durante a pausa.',agentId:'narrator'});assert.equal(next.success,true,JSON.stringify(next));
  const added=(await state()).jobs.find(j=>!ids.includes(j.jobId)&&j.type==='TTS');assert.ok(added);
  await waitFor('new turn held by barrier',async()=>await turns()===5);
  await evaluate(audio,'fixtureTurns[4].receive(fixturePcm(20))');await status(added.jobId,'paused');
  assert.equal((await player(added.jobId)).currentTime,0);assert.equal((await player(added.jobId)).outputMuted,true);
  const newSeq=(await player(ids[1])).controlSeq;
  await act(ids[1],'seek',{deltaSeconds:5});const seeked=await player(ids[1]);
  assert.ok(seeked.currentTime>=5);assert.ok(seeked.controlSeq>newSeq);assert.equal(seeked.contextState,'suspended');
  pass('barrier holds new PCM; individual seek remains silent and confirmed',{newTask:added.jobId,position:seeked.currentTime});
  const beforeTurns=await turns();
  await global(op,'resume');
  for(const id of [ids[0],ids[1],ids[3],added.jobId])await status(id,'playing');
  assert.equal((await job(ids[2])).status,'paused');assert.equal(await turns(),beforeTurns);
  await act(ids[0],'pause');await status(ids[0],'paused');assert.equal((await job(ids[1])).status,'playing');
  await act(ids[0],'resume');await status(ids[0],'playing');assert.equal((await job(ids[1])).status,'playing');assert.equal(await turns(),beforeTurns);
  pass('resume restores only global cohort; individual controls do not affect peers or regenerate audio');
  if(process.env.FALAMERMO_STABILITY)await require('./glass-stability-chrome.cjs')({evaluate,options,content,act,job,status,player,turns,audio,ids,waitFor,pass,op});
  await global(pwa,'pause');
  await act(ids[1],'pause'); // Explicit manual pause while globally held opts out of resume.
  await act(added.jobId,'stop');await status(added.jobId,'cancelled');
  await waitFor('stopped transport disabled',()=>evaluate(options.session,'document.querySelector('+JSON.stringify('[data-job-id="'+added.jobId+'"] [data-action=playPause]')+')?.disabled===true'));
  await evaluate(options.session,'document.querySelector('+JSON.stringify('[data-job-id="'+added.jobId+'"] [data-action=playPause]')+').click()');assert.equal(await turns(),beforeTurns);
  for(const id of ids)assert.equal((await job(id)).status,'paused');
  // Popup and Options use the same renderer and persisted profile barrier.
  for(const surface of [options,popup]){
   await waitFor('surface synchronized',()=>evaluate(surface.session,'document.querySelector(".fm-global-player [data-action=toggle]")?.textContent==="▶"'));
   if(surface===popup){assert.equal(await evaluate(surface.session,'document.querySelector(".fm-global-player").dataset.playback'),'paused');continue;}
   const cards=await evaluate(surface.session,'Array.from(document.querySelectorAll("[data-job-id]")).map(c=>({id:c.dataset.jobId,transport:[...c.querySelectorAll(".fm-global-task-transport [data-action]")].map(b=>b.dataset.action),visible:!c.querySelector(".fm-global-task-transport")?.hidden}))');
   assert.ok(cards.length>0,JSON.stringify(cards));
   for(const card of cards){assert.deepEqual(card.transport,['previous','playPause','next','stop']);assert.equal(card.visible,true);}
  }
  await call('ServiceWorker.enable',{},options.session);
  const mark=await evaluate(worker,'globalThis.fixturePauseWorker=performance.timeOrigin');
  await call('ServiceWorker.stopAllWorkers',{},options.session);
  await waitFor('MV3 stopped',async()=>{try{return await evaluate(worker,'typeof fixturePauseWorker')==='undefined';}catch{return true;}});
  assert.equal((await state()).playback.paused,true);
  const renewed=await attach((await waitFor('MV3 restarted',()=>locate(base+'background.js'))).targetId);
  assert.notEqual(await evaluate(renewed,'performance.timeOrigin'),mark);
  // A real click on the HUD global pause button resumes the shared cohort.
  await content('document.querySelector("#ext-tts-stt-host").shadowRoot.querySelector("#ext-btn-pause-all").click()');
  await status(ids[0],'playing');await status(ids[3],'playing');
  assert.equal((await job(ids[1])).status,'paused');assert.equal((await job(ids[2])).status,'paused');assert.equal((await job(added.jobId)).status,'cancelled');
  assert.equal(await turns(),beforeTurns);assert.equal((await state()).playback.paused,false);
  pass('MV3 restart preserves barrier, manual opt-outs and task Stop',{turns:beforeTurns});
  // Verify transport controls on every supported TTS card modality in all surfaces.
  const modalities=[['selection'],['translation'],['interpretation'],['interpretation','page'],['lens','literal'],['lens','interpret']];
  await evaluate(renewed,`(async()=>{for(const [i,m]of ${JSON.stringify(modalities)}.entries())await fixtureGlobalJobs.start({jobId:'modality-'+i,type:'TTS',source:m[0],interpretationScope:m[1],lensMode:m[1],text:'Texto '+i,origin:{tabId:0,frameId:0,page:'options.html'}});})()`);
  await op('HUD_GLOBAL_GET');
  for(const surface of [options])for(let i=0;i<modalities.length;i++){
   await waitFor('modality card '+i,()=>evaluate(surface.session,'document.querySelector('+JSON.stringify('[data-job-id="modality-'+i+'"] .fm-global-task-transport')+')?.children.length===4'));
  }
  pass('all narration and interpretation card modalities expose individual transport');
  assert.equal(await content('fixtureStt.isRecording'),true);
  await content('fixtureStt.cancelRecording();true');
  if(process.env.FALAMERMO_STABILITY)await require('./glass-stability-chrome.cjs').naturalEnd({op,evaluate,session:options.session,turns,status,waitFor,audio,pass});
  await global(op,'pause');
  await op('HUD_GLOBAL_PANIC');
  await waitFor('offscreen closed by explicit test cleanup',async()=>!await locate(base+'offscreen.html'));
  await call('ServiceWorker.stopAllWorkers',{},options.session);
  await waitFor('worker stopped before fresh playback',async()=>{try{return await evaluate(renewed,'typeof chrome')==='undefined';}catch{return true;}});
  const fresh=await pwa('TTS_REQUEST',{text:'Nova reprodução após reinício.',agentId:'narrator'});assert.equal(fresh.success,true,JSON.stringify(fresh));
  audio=await attach((await waitFor('fresh offscreen',()=>locate(base+'offscreen.html'))).targetId);
  await waitFor('one fresh synthesis',async()=>await turns()===1);
  await evaluate(audio,'fixtureTurns[0].receive(fixturePcm(20))');
  const freshId=(await state()).jobs.find(j=>j.text==='Nova reprodução após reinício.').jobId;
  await status(freshId,'paused');assert.equal((await player(freshId)).currentTime,0);
  assert.equal((await state()).playback.paused,true);
  await global(pop,'resume');await status(freshId,'playing');assert.equal(await turns(),1);
  pass('persisted pause blocks new playback after worker and offscreen recreation');
  await evaluate(audio,`(()=>{const p=fixtureJobs.get(${JSON.stringify(freshId)}).player;globalThis.fixtureNativeSuspend=p.ctx.suspend.bind(p.ctx);p.ctx.suspend=async()=>{throw Error('controlled suspend rejection');};})()`);
  const refused=await op('HUD_GLOBAL_TOGGLE',{action:'pause'});assert.equal(refused.success,false);assert.match(refused.error,/controlled suspend rejection/);
  assert.equal((await state()).playback.paused,true);assert.equal((await player(freshId)).outputMuted,true);
  await evaluate(audio,'fixtureJobs.get('+JSON.stringify(freshId)+').player.ctx.suspend=fixtureNativeSuspend');
  await global(op,'pause');await status(freshId,'paused');await global(op,'resume');await status(freshId,'playing');
  assert.equal(await turns(),1);
  pass('failed suspension is not acknowledged; retry preserves PCM and synthesis count');
  await act(freshId,'stop');await status(freshId,'cancelled');
  await content('globalThis.fixtureOldDiagnostics=FalaDiagnostics;true');
  const endingWorker=await attach((await waitFor('worker before reload',()=>locate(base+'background.js'))).targetId);
  await evaluate(endingWorker,'chrome.runtime.reload()').catch(()=>{});
  await waitFor('extension context invalidated',()=>content('(()=>{try{chrome.runtime.getURL("");return false;}catch(error){return /Extension context invalidated/i.test(error.message);}})()'));
  assert.equal(await content('fixtureOldDiagnostics.detach();fixtureOldDiagnostics.detach();true'),true);
  pass('real extension reload: diagnostics detach is safe and idempotent');
 }finally{await call('PWA.uninstall',{manifestId:url});}
};
