'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

module.exports=async({content,evaluate,worker,locate,attach,waitFor,base,target,call,page})=>{
 const options=await target(base+'options.html');
 const pass=(name,details={})=>console.log('PASS '+name+' '+JSON.stringify(details));
 const send=(type,payload)=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 if(process.env.FALAMERMO_RECOVERY_PRESSURE_ONLY){
  await waitFor('RecoveryStore pronto',()=>evaluate(options.session,'typeof SttRealtime!=="undefined"'));
  const before=await evaluate(options.session,`(async()=>{
   const recovery=new SttRealtime.RecoveryStore({name:'pressure-fixture',maxTotalBytes:4*1024*1024});
   const pcm=new Uint8Array(3200).fill(41);
   for(let j=0;j<32;j++){
    await recovery.start('pressure-'+j);
    for(let i=1;i<33;i++)await recovery.append('pressure-'+j,{pcm,chunk:{packetSequence:i,sequence:1,startMs:0,endMs:i,overlapMs:0}});
    await recovery.update('pressure-'+j,{state:'completed'});
   }
   // Hold actual maintenance past the former offscreen timeout.
   recovery.preflightBytes=2*1024*1024;
   const archive=recovery.archive,move=archive.archiveRecovery.bind(archive);
   let release;const gate=new Promise(resolve=>release=resolve);
   archive.archiveRecovery=async(...args)=>{await gate;return move(...args);};
   const started=performance.now(),work=recovery.start('fresh');
   let settled=false;work.then(()=>settled=true,()=>settled=true);
   const early=await Promise.race([work.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),5100))]);
   const elapsed=Math.round(performance.now()-started);
   release();await work;
   return {early,elapsed,settled,committed:(await recovery.list()).some(j=>j.jobId==='fresh')};
  })()`);
  console.log('PRESSÃO '+JSON.stringify(before));
  assert.equal(before.early,true,'capacidade existente deve permitir admissão sem esperar arquivamento especulativo');
  assert.equal(before.committed,true);
  const limits=await evaluate(options.session,`(async()=>{
   const r=new SttRealtime.RecoveryStore({name:'saturated-fixture',maxTotalBytes:6400});
   const packet=i=>({pcm:new Uint8Array(3200).fill(i),chunk:{packetSequence:i,sequence:1,startMs:0,endMs:i,overlapMs:0}});
   await r.start('saturation-old');await r.append('saturation-old',packet(1));await r.append('saturation-old',packet(2));
   await r.update('saturation-old',{state:'completed'});await r.pin('saturation-old',true);
   r.preflightBytes=6400;
   const protectedCode=await r.start('saturation-new').catch(e=>e.code);
   await r.pin('saturation-old',false);
   // Interrupt the handover at the durable point where both copies exist.
   const old=(await r.list()).find(row=>row.jobId==='saturation-old');
   await r.archive.archiveRecovery(old,await r.packets(old.jobId),{compress:false});
   const reopened=new SttRealtime.RecoveryStore({name:'saturated-fixture',maxTotalBytes:6400,preflightBytes:6400});
   await reopened.start('saturation-new');
   const copies=await reopened.archive.packets('saturation-old');
   const [one,two]=await Promise.all([r.preservePending('saturation-new',[packet(1)]),r.preservePending('saturation-new',[packet(1)])]);
   const quota=await r.transaction(['jobs'],(tx,done,fail)=>fail(new DOMException('quota controlada','QuotaExceededError')))
    .catch(e=>({code:e.code,cause:e.cause?.name,message:e.cause?.message}));
   return {protectedCode,source:(await r.list()).map(j=>[j.jobId,j.bytes,j.packets]),
    intact:copies.length===2&&copies.every((p,i)=>p.pcm.every(n=>n===i+1)),
    newBytes:one.newBytes+two.newBytes,existingBytes:one.existingBytes+two.existingBytes,quota};
  })()`);
  assert.deepEqual(limits,{protectedCode:'RECOVERY_LIMIT',source:[['saturation-new',3200,1]],intact:true,
   newBytes:3200,existingBytes:3200,quota:{code:'RECOVERY_LIMIT',cause:'QuotaExceededError',message:'quota controlada'}});
  pass('pressão real protege fixados, transfere PCM exato e reconcilia duplicata concorrente',limits);

  return;
 }
 const id=randomUUID(),request={jobId:id,playerId:id,generation:2,editorDelivery:true};
 assert.equal((await send('STT_CAPTURE_RESERVE',request)).success,true);
 const started=await send('STT_LIVE_START',{...request,chunked:true,distributed:true});
 assert.equal(started.success,true,started.error);
 assert.equal(started.localVad,true);
 const vad=overrides=>send('STT_LOCAL_VAD',{...request,operation:'open',...overrides});
 assert.equal((await vad()).ok,true);
 await call('ServiceWorker.enable',{},options.session);
 const oldWorker=(await locate(base+'background.js')).targetId;
 const mark=await evaluate(worker,'globalThis.fixtureWorkerMark=performance.timeOrigin');
 await call('ServiceWorker.stopAllWorkers',{},options.session);
 await waitFor('worker anterior encerrou',async()=>{try{return await evaluate(worker,'typeof fixtureWorkerMark')==='undefined';}catch{return true;}});
 assert.equal((await vad({generation:1})).ok,false);
 assert.equal((await vad()).ok,true);
 const newWorker=(await waitFor('novo worker',()=>locate(base+'background.js'))).targetId;
 const workerSession=await attach(newWorker);
 assert.equal(await evaluate(workerSession,'typeof fixtureWorkerMark'),'undefined');
 assert.notEqual(await evaluate(workerSession,'performance.timeOrigin'),mark);
 pass('reinicialização MV3 conserva autoridade VAD e rejeita geração antiga');

 const pcm=Buffer.alloc(3200,12).toString('base64');
 const chunk={jobId:id,chunkId:id+':1',sequence:1,startMs:0,endMs:100,overlapMs:0,speechAfterOverlap:true};
 const feed=(sequence,endOnly)=>send('STT_LIVE_AUDIO',{...request,sampleRate:16000,...(endOnly?{endOnly:true}:{audioBase64:pcm}),
  chunk:{...chunk,packetSequence:sequence,status:endOnly?'closed':'streaming',...(endOnly?{cutReason:'silence'}:{})}});
 const slowStorage=await attach((await waitFor('offscreen para commit lento',()=>locate(base+'offscreen.html'))).targetId);
 await evaluate(slowStorage,`(()=>{
  const r=SttRealtime.recovery,write=r.append.bind(r);
  r.append=async(...args)=>{
   // A real write transaction holds the overlapping stores. The actual PCM
   // write queues behind it and still has to commit before returning an ACK.
   void r.transaction(['jobs','audio'],(tx,done)=>{
    const until=performance.now()+5250,store=tx.objectStore('jobs');
    const hold=()=>{if(performance.now()>=until)done();else store.get('__budget').onsuccess=hold;};
    hold();
   });
   return write(...args);
  };
  return true;
 })()`);
 let acknowledged=false;
 const slowStarted=performance.now(),pendingFeed=feed(1,false).then(reply=>{acknowledged=true;return reply;});
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(acknowledged,false);
 const slowReply=await pendingFeed;
 assert.equal(slowReply?.audioAck?.bytes,3200,JSON.stringify(slowReply));
 assert.ok(performance.now()-slowStarted>=5000);
 pass('PCM só recebe ACK após commit atrasado além do prazo antigo',{elapsedMs:Math.round(performance.now()-slowStarted)});

 assert.equal((await feed(2,true)).audioAck.kind,'boundary');
 const lookup=()=>evaluate(options.session,'SttRealtime.recovery.list().then(items=>items.find(row=>row.jobId==='+JSON.stringify(id)+'))');
 await waitFor('checkpoint confirmado',async()=>(await lookup())?.checkpoint);
 const prior=await lookup();
 assert.equal(prior.state,'recording');
 assert.equal(prior.confirmedText,'Ditado de teste.');
 assert.equal(prior.bytes,3200);
 const offscreen=await locate(base+'offscreen.html');
 assert.ok(offscreen);
 await evaluate(workerSession,'chrome.offscreen.closeDocument()');
 await waitFor('offscreen encerrou',async()=>!await locate(base+'offscreen.html'));
 const reconciled=await evaluate(options.session,'chrome.runtime.sendMessage({type:"STT_RECOVERY_RECONCILE"})');
 assert.equal(reconciled.success,true);
 const orphan=await lookup();
 assert.equal(orphan.state,'interrupted');
 assert.deepEqual(orphan.checkpoint,prior.checkpoint);
 assert.equal(orphan.confirmedText,prior.confirmedText);
 const identical=await evaluate(options.session,'SttRealtime.recovery.packets('+JSON.stringify(id)+').then(rows=>rows.length===1&&new Uint8Array(rows[0].pcm).every(byte=>byte===12))');
 assert.equal(identical,true);
 pass('queda do offscreen conserva checkpoint e 3200 bytes exatos');

 const storage=await evaluate(options.session,`(async()=>{
  const recovery=new SttRealtime.RecoveryStore({name:'round-integrity-idb'});
  await recovery.start('pin');
  const pcm=new Uint8Array([1,2,3,4]);
  await recovery.append('pin',{pcm,chunk:{packetSequence:1,sequence:1,startMs:0,endMs:1,overlapMs:0}});
  await recovery.checkpoint('pin',{revision:2,confirmedText:'novo'});
  const late=await recovery.checkpoint('pin',{revision:1,confirmedText:'antigo'});
  await recovery.update('pin',{state:'completed'});
  const archive=TaskArchive.getDefault();
  const old=recovery.archive;
  recovery.archive={async archiveRecovery(job,packets){await archive.archiveRecovery(job,packets);await recovery.pin('pin',true);}};
  const moved=await recovery.archiveOldest();
  recovery.archive=old;
  const pin=(await recovery.list())[0];
  const audio=await recovery.packets('pin');
  const archived=await archive.packets('pin');
  let opens=0;
  const transient=new SttRealtime.RecoveryStore({name:'round-integrity-retry',indexedDB:{open(...args){if(++opens===1)throw Error('temporário');return indexedDB.open(...args);}}});
  const rejected=await transient.open().then(()=>false,()=>true);
  await transient.open();
  return{late,moved,pinned:pin.pinned,text:pin.confirmedText,bytes:[...new Uint8Array(audio[0].pcm)],archived:[...archived[0].pcm],opens,rejected};
 })()`);
 assert.deepEqual(storage,{late:false,moved:false,pinned:true,text:'novo',bytes:[1,2,3,4],archived:[1,2,3,4],opens:2,rejected:true});
 pass('IndexedDB real rejeita checkpoint antigo, repete abertura e protege pinagem durante arquivo');

 const archivedId=randomUUID();
 await evaluate(options.session,'TaskArchive.getDefault().putTask('+JSON.stringify({
  jobId:archivedId,type:'STT',status:'completed',text:'Texto no arquivo',originAvailable:false
 })+')');
 const fromOptions=(type,payload)=>evaluate(options.session,'chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
 const reopen=()=>fromOptions('HUD_GLOBAL_REOPEN',{jobId:archivedId});
 assert.equal((await reopen()).state.jobs.find(row=>row.jobId===archivedId).text,'Texto no arquivo');
 await Promise.all([
  fromOptions('HUD_HISTORY_RETENTION',{maxEntries:120,retentionDays:500}),
  fromOptions('HUD_GLOBAL_PIN',{jobId:archivedId,pinned:true})
 ]).then(replies=>assert.ok(replies.every(reply=>reply.success)));
 const history=await evaluate(workerSession,'chrome.storage.local.get("history").then(row=>row.history)');
 assert.equal(history.maxEntries,120);
 assert.equal(history.retentionDays,500);
 assert.equal(history.recentItems.find(item=>item.jobId===archivedId).text,'Texto no arquivo');
 await evaluate(workerSession,'chrome.storage.session.remove("falamermo.globalJobs.v1")');
 await call('ServiceWorker.stopAllWorkers',{},options.session);
 await waitFor('worker reiniciado após limpar sessão',async()=>!(await locate(base+'background.js')));
 assert.equal((await reopen()).state.jobs.find(row=>row.jobId===archivedId).text,'Texto no arquivo');
 const durable=await evaluate(options.session,'TaskArchive.getDefault().getTask('+JSON.stringify(archivedId)+')');
 assert.equal(durable.task.text,'Texto no arquivo');
 assert.equal(durable.pinned,true);
 pass('histórico concorrente conserva retenção e reabertura conserva arquivo após reinicialização');

 const editor=await content(`(async()=>{
  const rt=DictationRuntime;
  const add=(tag,base='',parent=document.body)=>{
   const el=document.createElement(tag);el.value=base;parent.append(el);el.focus();
   el.setSelectionRange(base.length,base.length);return el;
  };
  const use=el=>new rt.SessionInsertion(rt.captureTarget());
  const out={};
  const literal=add('textarea');const text='api.example.com custa 3.14; user@example.com\\n  🧪';
  const a=use(literal),started=performance.now(),verdict=await a.apply(text,{final:true});out.literal={inserted:verdict.inserted,exact:literal.value===text,ms:Math.round(performance.now()-started)};a.dispose();
  const url=add('input','api.com');url.setSelectionRange(3,3);const exact=use(url);out.url=[(await exact.apply('.example',{final:true})).inserted,url.value];exact.dispose();
  const single=add('input','base');const b=use(single);out.single=[(await b.apply('one\\ntwo',{final:true})).reason,single.value];b.dispose();
  const size=add('textarea','base');size.maxLength=5;const c=use(size);out.size=[(await c.apply('long',{final:true})).reason,size.value];c.dispose();
  const password=document.createElement('input');password.type='password';document.body.append(password);password.focus();out.password=rt.captureTarget()===null;
  const hud=document.createElement('div');hud.id='ext-tts-stt-task-host';document.body.append(hud);
  const root=hud.attachShadow({mode:'open'});const forbidden=add('textarea','',root);out.hud=rt.captureTarget()===null;
  out.reversions=[];
  for(const ms of [40,120,250]){
   const el=add('textarea'),insertion=use(el);
   let writes=0;el.addEventListener('input',()=>{writes++;setTimeout(()=>el.value='',ms);});
   const result=await insertion.apply('teste',{final:true});out.reversions.push([ms,result.reason,el.value,writes]);insertion.dispose();
  }
  const container=document.createElement('section');document.body.append(container);
  const first=add('textarea','',container);first.id='logical-editor';const stable=use(first);
  await stable.apply('alpha');const clone=first.cloneNode(true);first.replaceWith(clone);
  out.rebind=[(await stable.apply('beta')).inserted,clone.value];stable.dispose();
  const nextContainer=document.createElement('section');document.body.append(nextContainer);
  const second=add('textarea','',nextContainer);second.id='other-editor';const unsafe=use(second);
  await unsafe.apply('alpha');const other=second.cloneNode(true),replacement=document.createElement('section');replacement.append(other);nextContainer.replaceWith(replacement);
  out.ambiguous=[(await unsafe.apply('beta',{final:true})).reason,other.value];unsafe.dispose();
  const host=document.createElement('section');document.body.append(host);const shadow=host.attachShadow({mode:'open'});
  const shadowField=add('textarea','',shadow);const shadowJob=use(shadowField);out.shadow=[(await shadowJob.apply('isolado',{final:true})).inserted,shadowField.value];shadowJob.dispose();
  const frame=document.createElement('iframe');const ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<textarea></textarea>';document.body.append(frame);await ready;
  const frameField=frame.contentDocument.querySelector('textarea');frameField.focus();
  const frameJob=new rt.SessionInsertion(rt.captureTarget(frame.contentDocument));
  await frameJob.apply('antes');
  const navigated=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<textarea>outro documento</textarea>';await navigated;
  out.frame=[(await frameJob.apply('depois',{final:true})).inserted,frame.contentDocument.querySelector('textarea').value];frameJob.dispose();
  const empty=add('textarea');const d=use(empty);out.empty=await d.apply('',{final:true});d.dispose();
  return out;
 })()`);
 assert.deepEqual([editor.literal.inserted,editor.literal.exact],[true,true]);
 assert.deepEqual(editor.url,[true,'api.example.com']);
 assert.deepEqual(editor.single,['EDITOR_UNSUPPORTED_TEXT','base']);
 assert.deepEqual(editor.size,['EDITOR_MAX_LENGTH','base']);
 assert.equal(editor.hud,true); assert.equal(editor.password,true);
 assert.deepEqual(editor.reversions,[[40,'EDITOR_REVERTED','',1],[120,'EDITOR_REVERTED','',1],[250,'EDITOR_REVERTED','',1]]);
 assert.deepEqual(editor.rebind,[true,'beta']);
 assert.deepEqual(editor.ambiguous,['TARGET_REMOVED','alpha']);
 assert.deepEqual(editor.shadow,[true,'isolado']);
 assert.deepEqual(editor.frame,[false,'outro documento']);
 assert.equal(editor.empty.inserted,false);assert.equal(editor.empty.reason,'EMPTY_TEXT');
 pass('edição literal, restrições nativas, rerender, troca de contexto e reversões',{confirmMs:editor.literal.ms,reversions:editor.reversions.map(([ms])=>ms)});
};
