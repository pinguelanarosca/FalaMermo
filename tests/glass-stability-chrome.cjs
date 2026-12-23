'use strict';
const assert=require('node:assert/strict');
module.exports=async({evaluate,options,content,act,job,status,player,turns,audio,ids,waitFor,pass,op})=>{
 const session=options.session;
 const storage=await evaluate(session,`(async()=>{
  const archive=TaskArchive.getDefault(),recovery=SttRealtime.recovery;
  const old=await archive.open(),prior=await recovery.open();
  old.close();prior.close();
  await Promise.all([archive.putTaskSettings('closed-test',{volume:.7}),archive.listHistory(),recovery.list()]);
  const ok=(await archive.getTaskSettings('closed-test')).volume===.7;
  await archive.deleteTaskSettings('closed-test');
  await document.querySelector('#refreshStorageOverview').onclick();
  return {ok,reopened:old!==await archive.open()&&prior!==await recovery.open(),
   bars:[...document.querySelectorAll('#storageOverviewData progress')].map(e=>[e.getAttribute('aria-label'),e.value,e.getAttribute('aria-valuetext')])};
 })()`);
 assert.ok(storage.ok&&storage.reopened&&storage.bars.length>=6,JSON.stringify(storage));
 pass('closed DB read/write + storage meters',storage);
 const mic=await content('fixtureStt.liveCapture.jobId');
 await act(mic,'pauseCapture');
 const frames=await content('fixtureStt.liveCapture.physicalFrames');
 await new Promise(resolve=>setTimeout(resolve,2800));
 assert.equal(await content('fixtureStt.liveCapture.physicalFrames'),frames);
 assert.equal((await job(mic)).capturePaused,true);
 await act(mic,'resumeCapture');
 await waitFor('capture resumed',()=>content('fixtureStt.liveCapture.physicalFrames>'+frames));
 assert.equal(await content('fixtureStt.liveCapture.jobId'),mic);
 pass('STT worklet pause and resume same job',{frames});
 const id=ids[0],count=await turns();
 await evaluate(audio,'fixtureTurns[0].receive({generationComplete:true,turnComplete:true})');
 await waitFor('generated PCM',()=>evaluate(audio,'fixtureJobs.get('+JSON.stringify(id)+').player.generationDone'));
 const click=()=>evaluate(session,'document.querySelector('+JSON.stringify('[data-job-id="'+id+'"] [data-action=playPause]')+').click()');
 for(let i=0;i<2;i++){
  await act(id,'stop');await status(id,'cancelled');
  await waitFor('enabled Play',()=>evaluate(session,'document.querySelector('+JSON.stringify('[data-job-id="'+id+'"] [data-action=playPause]')+')?.disabled===false'));
  await click();await status(id,'playing');
  await waitFor('advancing PCM',async()=> (await player(id)).currentTime>0);
  assert.equal(await turns(),count);
 }
 pass('Stop and Play twice with PCM, no new turn',{count});
};
module.exports.naturalEnd=async({op,evaluate,session,turns,status,waitFor,audio,pass})=>{
 const count=await turns();
 const short=await op('TTS_REQUEST',{text:'Reprodução curta.',agentId:'narrator'});
 assert.equal(short.success,true);
 const next=short.data.jobId;
 await waitFor('short turn',async()=>await turns()===count+1);
 await evaluate(audio,'fixtureTurns.at(-1).receive(fixturePcm(.7));fixtureTurns.at(-1).receive({generationComplete:true,turnComplete:true})');
 await status(next,'playing');await status(next,'completed');
 await evaluate(session,'document.querySelector('+JSON.stringify('[data-job-id="'+next+'"] [data-action=playPause]')+').click()');
 await status(next,'playing');await status(next,'completed');
 assert.equal(await turns(),count+1);
 pass('natural end, Play and second natural end without synthesis');
};
