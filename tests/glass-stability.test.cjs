'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const GlobalJobs=require('../global-jobs.js'),core=require('../diagnostics-runtime.js');
const {CaptureRecovery,hasPendingCaptureRecovery}=require('../dictation-runtime.js');
test('falha de arquivo opcional não bloqueia leitura, nova reserva ou origem do PCM',async()=>{
 let clock=1,attempts=0;
 const archived=new Map(),origin={tabId:2,frameId:0,documentId:'original'};
 const jobs=GlobalJobs.create({now:()=>clock,getHistory:async()=>({retentionDays:1}),taskArchive:{
  async putTask(task){
   if(++attempts===1)throw new DOMException('closing','InvalidStateError');
   archived.set(task.jobId,{task});
  },getTask:async id=>archived.get(id)
 }});
 await jobs.start({jobId:'old',type:'STT',origin});
 await jobs.event({jobId:'old',event:'stt-cancelled',eventSeq:1});
 clock+=86400001;
 const snapshot=await jobs.get();
 assert.match(snapshot.notice,/indisponível/);
 assert.equal(snapshot.jobs.length,1);
 await jobs.start({jobId:'next',type:'STT',origin},'reserve-stt');
 assert.equal(attempts,1);
 clock+=5001;
 assert.deepEqual((await jobs.get()).jobs.map(j=>j.jobId),['next']);
 assert.equal(await jobs.ownsCapture('old',origin),true);
 assert.equal(await jobs.ownsCapture('old',{...origin,documentId:'other'}),false);
});
test('recibo após as duas tentativas libera o lote uma única vez',async()=>{
 let release,attempts=0,completed=0,freed=0;
 const delayed=new Promise(resolve=>release=resolve);
 const rescue=new CaptureRecovery(async()=>{
  if(++attempts===1)return delayed;
  throw Error('busy');
 });
 rescue.complete=()=>completed++;
 assert.equal(await rescue.save([{release:()=>freed++}]),false);
 assert.equal(hasPendingCaptureRecovery(),true);
 release({newBytes:3200});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(hasPendingCaptureRecovery(),false);
 assert.deepEqual([completed,freed],[1,1]);
});
test('pressão de eventos conserva o erro, código e stack sem mensagem privada',()=>{
 const hub=core.create({settings:{capacity:256,mode:'normal'}});
 const error=Object.assign(new Error('private'),{code:'RECOVERY_STORAGE',cause:new DOMException('private','InvalidStateError')});
 error.stack='Error: private\n at run (chrome-extension://id/task-archive.js:8:21)';
 hub.exception({error},{extensionUrl:'chrome-extension://id/'});
 hub.flush();
 for(let i=0;i<500;i++)hub.event({component:'stt',category:'capture',stage:'packet-created'});
 const snap=hub.snapshot(),first=snap.events[0];
 assert.equal(snap.retained,256);assert.equal(snap.dropped,245);
 assert.equal(first.code,'RECOVERY_STORAGE');assert.equal(first.details.causeName,'InvalidStateError');
 assert.equal(first.details.stack[0].file,'task-archive.js');
 assert.ok(!JSON.stringify(snap).includes('private'));
});
