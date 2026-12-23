'use strict';
// Real Chrome/MV3/IndexedDB in the runner's disposable profile. No personal audio or keys.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

async function naturalPressure(label){
 const r=new SttRealtime.RecoveryStore({name:'natural-'+label,maxTotalBytes:32*1024*1024,preflightBytes:8*1024*1024});
 const count=8192,pcm=new Uint8Array(3200);for(let i=0;i<pcm.length;i++)pcm[i]=i%251;
 await r.transaction(['jobs','audio'],(tx,done)=>{
  const jobs=tx.objectStore('jobs'),audio=tx.objectStore('audio');
  for(let j=0;j<120;j++){
   const jobId=label+'-natural-'+j,packets=j===0?count:1;
   jobs.add({jobId,createdAt:j,state:'completed',bytes:packets*pcm.length,packets,version:1,pinned:false,settings:{}});
   for(let n=1;n<=packets;n++)audio.add({jobId,packetSequence:n,sequence:1,startMs:n-1,endMs:n,overlapMs:0,pcm:pcm.slice().buffer});
  }
  jobs.put({jobId:'__budget',bytes:(count+119)*pcm.length});done();
 });
 const at=performance.now(),operation=r.start(label+'-new');
 let deadlineMs=null,error=null;
 if(label==='before'){
  await preserveSttAudio(operation).catch(e=>{error=e.code;deadlineMs=performance.now()-at;});
  await operation;
 }else await operation;
 const admissionMs=performance.now()-at;
 if(label==='after')await r.prepareHeadroom(label+'-new');
 const totalMs=performance.now()-at,packets=await r.archive.packets(label+'-natural-0');
 return{label,history:120,pcmBytes:(count+119)*pcm.length,deadlineMs,error,admissionMs,totalMs,
  archivedPackets:packets.length,exact:packets.length===count&&packets.every(p=>new Uint8Array(p.pcm).every((n,i)=>n===pcm[i]))};
}

async function nativeQuota({evaluate,call,capturePage,pass}){
 // Exercise native quota using the shipped store on the disposable HTTP origin.
 await evaluate(capturePage.session,fs.readFileSync(path.join(__dirname,'../stt-realtime.js'),'utf8'));
 await evaluate(capturePage.session,`(async()=>{
  globalThis.fixtureQuotaStore=new SttRealtime.RecoveryStore({name:'native-quota',maxJobBytes:64*1024*1024,maxTotalBytes:64*1024*1024});
  await fixtureQuotaStore.start('quota-write');
 })()`);
 const origin=await evaluate(capturePage.session,'location.origin'),usage=await call('Storage.getUsageAndQuota',{origin},capturePage.session);
 await call('Storage.overrideQuotaForOrigin',{origin,quotaSize:0},capturePage.session);
 try{
  console.log('QUOTA '+JSON.stringify(await call('Storage.getUsageAndQuota',{origin},capturePage.session)));
  const quota=await evaluate(capturePage.session,`(async()=>{
   const r=fixtureQuotaStore,pcm=new Uint8Array(32*1024*1024);
   for(let i=0;i<pcm.length;i+=65536)crypto.getRandomValues(pcm.subarray(i,i+65536));
   const code=await r.append('quota-write',{pcm,chunk:{packetSequence:1,sequence:1,startMs:0,endMs:1,overlapMs:0}})
    .then(()=>({code:null}),e=>({code:e.code,cause:e.cause?.name,stack:!!e.cause?.stack}));
   const job=(await r.list()).find(j=>j.jobId==='quota-write');
   return{...code,bytes:job.bytes,packets:(await r.packets(job.jobId)).length};
  })()`);
  if(quota.code===null){
   assert.deepEqual(quota,{code:null,bytes:33554432,packets:1});
   console.log('NÃO VERIFICADO quota física: Chrome aceitou 32 MiB apesar da quota CDP zero; falha nativa não foi produzida.');
   return;
  }
  assert.deepEqual(quota,{code:'RECOVERY_LIMIT',cause:'QuotaExceededError',stack:true,bytes:0,packets:0});
  pass('native Chrome quota denial on HTTP origin rolls back PCM and counters',quota);
 }finally{await call('Storage.overrideQuotaForOrigin',{origin},capturePage.session);}
}

module.exports=async({content,evaluate,worker,locate,attach,waitFor,base,target,call,capturePage})=>{
 const page=await target(base+'options.html');
 await waitFor('RecoveryStore',()=>evaluate(page.session,'typeof SttRealtime!=="undefined"'));
 const pass=(name,data)=>console.log('PASS '+name+' '+JSON.stringify(data));
 if(process.env.FALAMERMO_RECOVERY_QUOTA_ONLY){await nativeQuota({evaluate,call,capturePage,pass});return;}
 const baseline=process.env.STT_RECOVERY_BASELINE_DIR;
 if(baseline){
  const previous=await target(base+'options.html');
  await waitFor('baseline page',()=>evaluate(previous.session,'typeof SttRealtime!=="undefined"'));
  await evaluate(previous.session,fs.readFileSync(path.join(baseline,'stt-realtime.js'),'utf8'));
  await evaluate(previous.session,fs.readFileSync(path.join(baseline,'task-archive.js'),'utf8'));
  const source=fs.readFileSync(path.join(baseline,'offscreen.js'),'utf8');
  const helper=source.match(/async function preserveSttAudio\(work\)\{[^\n]+/)[0];
  await evaluate(previous.session,'function eventTimeout(promise){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("deadline")),5000);})]).finally(()=>clearTimeout(timer));}'+helper);
  const result=await evaluate(previous.session,`(async()=>{
   const r=new SttRealtime.RecoveryStore({name:'original-pressure',maxTotalBytes:8*1024*1024});
   const pcm=new Uint8Array(3200).fill(27);
   for(let j=0;j<120;j++){
    await r.start('old-'+j);
    for(let i=1;i<=8;i++)await r.append('old-'+j,{pcm,chunk:{packetSequence:i,sequence:1,startMs:0,endMs:i,overlapMs:0}});
    await r.update('old-'+j,{state:'completed'});
   }
   r.preflightBytes=6*1024*1024;
   const move=r.archive.archiveRecovery.bind(r.archive);let release,calls=0;
   const gate=new Promise(resolve=>release=resolve);
   r.archive.archiveRecovery=async(...args)=>{calls++;await gate;return move(...args);};
   const at=performance.now(),operation=r.start('late-start');
   const failed=await preserveSttAudio(operation).then(()=>null,e=>({code:e.code,message:e.message}));
   const deadlineMs=performance.now()-at,absent=!(await r.list()).some(j=>j.jobId==='late-start');
   release();await operation;
   return{failed,deadlineMs,absent,lateCommit:(await r.list()).some(j=>j.jobId==='late-start'),archiveCalls:calls};
  })()`);
  assert.equal(result.failed.code,'RECOVERY_STORAGE');assert.equal(result.absent,true);assert.equal(result.lateCommit,true);
  pass('baseline: timeout reports failure while admission later commits',result);
  if(process.env.STT_RECOVERY_NATURAL_BENCH){
   const natural=await evaluate(previous.session,'('+naturalPressure.toString()+')("before")');
   assert.equal(natural.exact,true);pass('natural sequential compression baseline',natural);
  }
  await call('Target.closeTarget',{targetId:previous.targetId});
 }
 const pressure=await evaluate(page.session,`(async()=>{
  const r=new SttRealtime.RecoveryStore({name:'new-pressure',maxTotalBytes:8*1024*1024});
  const pcm=new Uint8Array(3200).fill(27);
  for(let j=0;j<120;j++){
   await r.start('old-'+j);
   for(let i=1;i<=8;i++)await r.append('old-'+j,{pcm,chunk:{packetSequence:i,sequence:1,startMs:0,endMs:i,overlapMs:0}});
   await r.update('old-'+j,{state:'completed'});
  }
  r.preflightBytes=6*1024*1024;
  const move=r.archive.archiveRecovery.bind(r.archive);let release,calls=0;
  const gate=new Promise(resolve=>release=resolve);
  r.archive.archiveRecovery=async(...args)=>{calls++;await gate;return move(...args);};
  const at=performance.now();await r.start('fresh');const admissionMs=performance.now()-at;
  const maintenance=r.prepareHeadroom('fresh');
  while(!calls)await new Promise(resolve=>setTimeout(resolve,10));
  await r.append('fresh',{pcm,chunk:{packetSequence:1,sequence:1,startMs:0,endMs:100,overlapMs:0}});
  const persistedDuringMaintenance=(await r.packets('fresh')).length===1;
  release();await maintenance;
  return{admissionMs,archiveCalls:calls,persistedDuringMaintenance};
 })()`);
 assert.equal(pressure.persistedDuringMaintenance,true);assert.ok(pressure.admissionMs<5000);
 pass('120 recoveries: admission and PCM independent of gated maintenance',pressure);
 if(process.env.STT_RECOVERY_NATURAL_BENCH){
  const natural=await evaluate(page.session,'('+naturalPressure.toString()+')("after")');
  assert.equal(natural.exact,true);pass('natural maintenance after correction',natural);
 }

 const recovery=await evaluate(page.session,`(async()=>{
  const archive=TaskArchive.getDefault(),r=new SttRealtime.RecoveryStore({name:'transfer-restart',maxTotalBytes:6400,archive});
  const packet=n=>({pcm:new Uint8Array(3200).fill(n),chunk:{packetSequence:n,sequence:1,startMs:0,endMs:n,overlapMs:0}});
  await r.start('transfer');await r.append('transfer',packet(1));await r.update('transfer',{state:'completed'});
  const remove=r.remove.bind(r);r.remove=()=>{throw Error('controlled interruption after archive commit');};
  await r.archiveOldest().catch(()=>{});r.remove=remove;
  const both=(await r.packets('transfer')).length===1&&(await archive.packets('transfer')).length===1;
  const reopened=new SttRealtime.RecoveryStore({name:r.name,archive});
  await Promise.all([reopened.reconcileTransfers(),reopened.reconcileTransfers()]);await reopened.reconcileTransfers();
  const rows=await reopened.list(),copies=await archive.packets('transfer'),archived=await archive.getRecovery('transfer');
  return{both,active:rows.length,archivePackets:copies.length,exact:copies.every(p=>p.pcm.every(n=>n===1)),pending:!!archived.recoveryTransfer};
 })()`);
 assert.deepEqual(recovery,{both:true,active:0,archivePackets:1,exact:true,pending:false});
 pass('interrupted transfer reconciles idempotently after reopen',recovery);

 const late=await evaluate(page.session,`(async()=>{
  const r=new SttRealtime.RecoveryStore({name:'late-staged-pcm'}),archive=r.archive;
  const packet=n=>({pcm:new Uint8Array(3200).fill(n),chunk:{packetSequence:n,sequence:1,startMs:0,endMs:n,overlapMs:0}});
  await r.start('late-staged');await r.append('late-staged',packet(1));await r.update('late-staged',{state:'completed'});
  const job=(await r.list())[0],transfer={store:r.name,expected:Object.fromEntries(['jobId','state','createdAt','version','bytes'].filter(k=>job[k]!==undefined).map(k=>[k,job[k]]))};
  await archive.archiveRecovery(job,await r.packets(job.jobId),{compress:false,transfer});
  await r.update(job.jobId,{state:'incomplete'});
  const [one,two]=await Promise.all([r.preservePending(job.jobId,[packet(1),packet(2)]),r.preservePending(job.jobId,[packet(1),packet(2)])]);
  const saved=await r.packets(job.jobId),state=(await r.list())[0];
  return{newBytes:one.newBytes+two.newBytes,packets:saved.length,bytes:state.bytes,
   exact:saved.every((p,i)=>new Uint8Array(p.pcm).every(n=>n===i+1)),stagingRemoved:!await archive.getRecovery(job.jobId)};
 })()`);
 assert.deepEqual(late,{newBytes:3200,packets:2,bytes:6400,exact:true,stagingRemoved:true});
 pass('late pending packets reconcile a stale transfer without duplication',late);

 const protectedData=await evaluate(page.session,`(async()=>{
  const archive=TaskArchive.getDefault(),r=new SttRealtime.RecoveryStore({name:'protected-data',maxJobBytes:6400,maxTotalBytes:6400,archive});
  const packet=n=>({pcm:new Uint8Array(3200).fill(n),chunk:{packetSequence:n,sequence:1,startMs:0,endMs:n,overlapMs:0}});
  await r.start('protected-old');await r.append('protected-old',packet(1));await r.append('protected-old',packet(2));
  await r.update('protected-old',{state:'completed'});await r.pin('protected-old',true);r.preflightBytes=6400;
  const full=await r.start('cannot-fit').then(()=>null,e=>e.code);
  await r.pin('protected-old',false);
  const move=archive.archiveRecovery.bind(archive);
  archive.archiveRecovery=async(...args)=>{await move(...args);await r.pin('protected-old',true);};
  const moved=await r.archiveOldest();archive.archiveRecovery=move;
  const preserved=(await r.packets('protected-old')).length===2&&!(await archive.getRecovery('protected-old'));
  await r.pin('protected-old',false);
  const snapshot=(await r.list())[0],packets=await r.packets(snapshot.jobId);
  const invalid=await archive.archiveRecovery({...snapshot,bytes:9999},packets,{compress:false}).then(()=>false,()=>true);
  const rolledBack=!(await archive.getRecovery(snapshot.jobId));
  const add=IDBObjectStore.prototype.add;
  let corrupted;
  IDBObjectStore.prototype.add=function(value,...args){
   if(this.name==='recoveryAudio'&&value.jobId===snapshot.jobId){value={...value,data:value.data.slice(0)};new Uint8Array(value.data)[0]^=1;}
   return add.call(this,value,...args);
  };
  try{corrupted=await archive.archiveRecovery(snapshot,packets,{compress:false}).then(()=>false,()=>true);}
  finally{IDBObjectStore.prototype.add=add;}
  const corruptionRollback=!(await archive.getRecovery(snapshot.jobId))&&(await r.packets(snapshot.jobId)).length===2;
  await r.archiveOldest();await archive.setRecoveryPinned(snapshot.jobId,true);
  const overwrite=await archive.archiveRecovery(snapshot,packets,{compress:false}).then(()=>null,e=>e.code);
  const exact=(await archive.packets(snapshot.jobId)).every((p,i)=>p.pcm.every(n=>n===i+1));
  const slots=new SttRealtime.RecoveryStore({name:'129-protected-slots',archive});
  await slots.transaction(['jobs'],(tx,done)=>{for(let i=0;i<129;i++)tx.objectStore('jobs').add({jobId:'slot-'+i,state:'completed',pinned:true,bytes:0,packets:0});done();});
  const slotCode=await slots.start('overflow').then(()=>null,e=>e.code);
  const peer=new SttRealtime.RecoveryStore({name:'concurrent-slots',archive});
  await peer.transaction(['jobs'],(tx,done)=>{for(let i=0;i<128;i++)tx.objectStore('jobs').add({jobId:'occupied-'+i,state:'recording',bytes:0});done();});
  const starts=await Promise.allSettled([peer.start('one'),new SttRealtime.RecoveryStore({name:peer.name,archive}).start('two')]);
  return{full,moved,preserved,invalid,rolledBack,corrupted,corruptionRollback,overwrite,exact,slotCode,slots:(await slots.list()).length,
   concurrentSuccess:starts.filter(s=>s.status==='fulfilled').length,concurrentSlots:(await peer.list()).length};
 })()`);
 assert.deepEqual(protectedData,{full:'RECOVERY_LIMIT',moved:false,preserved:true,invalid:true,rolledBack:true,corrupted:true,corruptionRollback:true,
  overwrite:'RECOVERY_LIMIT',exact:true,slotCode:'RECOVERY_LIMIT',slots:129,concurrentSuccess:1,concurrentSlots:129});
 pass('saturation, protected data, failed verification and concurrent admission',protectedData);

 const atomic=await evaluate(page.session,`(async()=>{
  const archive=TaskArchive.getDefault(),r=new SttRealtime.RecoveryStore({name:'atomic-capacity',maxJobBytes:6400,maxTotalBytes:6400,archive});
  const packet=n=>({pcm:new Uint8Array(3200).fill(n),chunk:{packetSequence:n,sequence:1,startMs:0,endMs:n,overlapMs:0}});
  await r.start('a');await r.start('b');await r.append('a',packet(1));
  const peer=new SttRealtime.RecoveryStore({name:r.name,maxJobBytes:6400,maxTotalBytes:6400,archive});
  const writes=await Promise.allSettled([r.append('a',packet(2)),peer.append('b',packet(1))]);
  const active=await r.list(),budget=active.reduce((n,j)=>n+j.bytes,0);
  const kept=await r.packets('a');
  const duplicate=await r.append('a',packet(1)).then(()=>false,()=>true);
  const pending=await Promise.all([r.preservePending('a',[packet(1)]),peer.preservePending('a',[packet(1)])]);
  let quotaCause;const quota=await r.transaction(['jobs','audio'],(tx,done,fail)=>{
   tx.objectStore('jobs').put({jobId:'must-abort',bytes:100});
   quotaCause=new DOMException('controlled disk quota','QuotaExceededError');fail(quotaCause);
  }).catch(e=>({code:e.code,cause:e.cause===quotaCause,stack:e.cause?.stack===quotaCause.stack}));
  return{successes:writes.filter(w=>w.status==='fulfilled').length,budget,duplicate,
   packetCountUnchanged:(await r.packets('a')).length===kept.length,
   replayNewBytes:pending.reduce((n,p)=>n+p.newBytes,0),quota,rollback:!(await r.list()).some(j=>j.jobId==='must-abort')};
 })()`);
 assert.deepEqual(atomic,{successes:1,budget:6400,duplicate:true,packetCountUnchanged:true,replayNewBytes:0,
  quota:{code:'RECOVERY_LIMIT',cause:true,stack:true},rollback:true});
 pass('concurrent budgets, pending retries and quota rollback',atomic);

 const send=(type,payload)=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const request={jobId:'recovery-slow-commit',playerId:'recovery-slow-commit',generation:1};
 assert.equal((await send('STT_CAPTURE_RESERVE',request)).success,true);
 assert.equal((await send('STT_LIVE_START',{...request,chunked:true,distributed:true})).success,true);
 const offscreen=await attach((await waitFor('offscreen',()=>locate(base+'offscreen.html'))).targetId);
 const causes=await evaluate(offscreen,`(async()=>{
  const coded=Object.assign(Error('original storage'),{code:'RECOVERY_CUSTOM'}),plain=Error('original uncoded');
  const one=await fixturePreserveSttAudio(Promise.reject(coded)).catch(e=>e===coded&&e.stack===coded.stack);
  const two=await fixturePreserveSttAudio(Promise.reject(plain)).catch(e=>e.code==='RECOVERY_STORAGE'&&e.cause===plain&&e.cause.stack===plain.stack);
  return{coded:one,uncoded:two};
 })()`);
 assert.deepEqual(causes,{coded:true,uncoded:true});pass('original error codes, causes and stacks',causes);
 await evaluate(offscreen,`(()=>{
  const r=SttRealtime.recovery,append=r.append.bind(r);
  r.append=(...args)=>{
   globalThis.fixtureSlowBlock=r.transaction(['jobs','audio'],(tx,done)=>{
    const until=performance.now()+5300,store=tx.objectStore('jobs');
    const hold=()=>{if(performance.now()>=until)done();else store.get('__budget').onsuccess=hold;};hold();
   });
   return append(...args);
  };
 })()`);
 const packet={...request,sampleRate:16000,audioBase64:Buffer.alloc(3200,19).toString('base64'),
  chunk:{jobId:request.jobId,chunkId:request.jobId+':1',sequence:1,packetSequence:1,startMs:0,endMs:100,overlapMs:0,status:'streaming',speechAfterOverlap:true}};
 const at=performance.now();let acked=false;
 const writing=send('STT_LIVE_AUDIO',packet).then(reply=>{acked=true;return reply;});
 await new Promise(resolve=>setTimeout(resolve,100));assert.equal(acked,false);
 const response=await writing;assert.equal(response.audioAck?.bytes,3200,JSON.stringify(response));
 const elapsedMs=performance.now()-at;assert.ok(elapsedMs>=5000);
 await call('ServiceWorker.enable',{},page.session);
 const mark=await evaluate(worker,'globalThis.fixtureRecoveryWorker=performance.timeOrigin');
 await call('ServiceWorker.stopAllWorkers',{},page.session);
 await waitFor('old worker stopped',async()=>{try{return await evaluate(worker,'typeof fixtureRecoveryWorker')==='undefined';}catch{return true;}});
 const exact=await evaluate(page.session,'SttRealtime.recovery.packets('+JSON.stringify(request.jobId)+').then(p=>p.length===1&&new Uint8Array(p[0].pcm).every(n=>n===19))');
 assert.equal(exact,true);
 await evaluate(offscreen,`(()=>{
  const d=fixtureDictations.get(${JSON.stringify(request.jobId)});
  d.recovery.prepareHeadroom=()=>new Promise(resolve=>globalThis.fixtureReleaseMaintenance=resolve);
  fixtureMaintainRecovery(d);
 })()`);
 await waitFor('maintenance pending',()=>evaluate(offscreen,'typeof fixtureReleaseMaintenance==="function"'));
 await send('STT_LIVE_CANCEL',request);
 await evaluate(offscreen,'chrome.runtime.sendMessage({type:"LIVE_OFFSCREEN_IDLE",target:"background",payload:{}})');
 assert.ok(await locate(base+'offscreen.html'),'stale idle must not close pending maintenance');
 await evaluate(offscreen,'fixtureReleaseMaintenance()');
 pass('pending maintenance survives cancellation and a stale idle message',{offscreenPreserved:true});
 const workerInfo=await waitFor('new MV3 worker',()=>locate(base+'background.js'));
 const restarted=await attach(workerInfo.targetId);
 assert.notEqual(await evaluate(restarted,'performance.timeOrigin'),mark);
 const state=await evaluate(page.session,'SttRealtime.recovery.list().then(rows=>rows.find(j=>j.jobId==='+JSON.stringify(request.jobId)+')?.state)');
 assert.equal(state,'cancelled');pass('ACK after slow real commit, MV3 restart and cancellation',{elapsedMs,exact,state});
 const staged=await evaluate(page.session,`(async()=>{
  const r=SttRealtime.recovery,job=(await r.list()).find(j=>j.jobId===${JSON.stringify(request.jobId)});
  const transfer={store:r.name,expected:Object.fromEntries(['jobId','state','createdAt','version','bytes'].filter(k=>job[k]!==undefined).map(k=>[k,job[k]]))};
  await r.archive.archiveRecovery(job,await r.packets(job.jobId),{compress:false,transfer});
  return{blocked:await r.archive.removeRecovery(job.jobId).then(()=>null,e=>e.code),
   restore:await r.restoreArchived(job.jobId).then(()=>null,e=>e.code)};
 })()`);
 assert.deepEqual(staged,{blocked:'RECOVERY_BUSY',restore:'RECOVERY_BUSY'});
 await call('ServiceWorker.stopAllWorkers',{},page.session);
 await waitFor('worker stopped again',async()=>{try{return await evaluate(restarted,'typeof chrome')==='undefined';}catch{return true;}});
 const reply=await evaluate(page.session,'chrome.runtime.sendMessage({type:"STT_RECOVERY_RECONCILE"})');assert.equal(reply.success,true);
 const resumed=await evaluate(page.session,`(async()=>{
  const r=SttRealtime.recovery,id=${JSON.stringify(request.jobId)};
  return{active:(await r.list()).some(j=>j.jobId===id),pending:!!(await r.archive.getRecovery(id)).recoveryTransfer,
   exact:(await r.archive.packets(id)).length===1&&(await r.archive.packets(id))[0].pcm.every(n=>n===19)};
 })()`);
 assert.deepEqual(resumed,{active:false,pending:false,exact:true});pass('MV3 restart reconciles a durable transfer receipt',resumed);
};
