'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {VerbatimTranscription,SmartTranscription,mergeTranscriptionChunks,RecoveryStore}=require('../stt-realtime.js');
const GlobalJobs=require('../global-jobs.js');
const input=(text,startOffset,endOffset)=>({inputTranscription:{text,startOffset,endOffset}});

test('VERBATIM conserva repetição sem offsets e revisa somente o intervalo completo correspondente',()=>{
 const t=new VerbatimTranscription();
 t.update(input('sim'));t.update(input('sim'));
 assert.equal(t.text,'sim sim');
 t.update(input('pague quinze','0s','1s'));
 assert.equal(t.update(input('pague quinze','0s','1s')),false);
 t.update(input('não pague cinquenta, ID A-007','0s','1s'));
 assert.equal(t.text,'sim sim não pague cinquenta, ID A-007');
 t.update(input('ID A-070','1s','2s'));
 assert.match(t.text,/A-007 ID A-070$/);
});
test('ordena slots com offsets, conserva posição de chegada dos desconhecidos e preserva formatação',()=>{
 const t=new VerbatimTranscription();
 t.update(input('terceiro','2s','3s'));t.update(input('sem posição'));t.update(input('primeiro','0s','1s'));
 assert.equal(t.text,'primeiro sem posição terceiro');
 const formatted=new VerbatimTranscription();
 formatted.update(input('  Título\n\n'));formatted.update(input('  • linha\n'));
 assert.equal(formatted.text,'  Título\n\n  • linha\n');
 assert.equal(mergeTranscriptionChunks([{sequence:1,text:'Eu disse não'},{sequence:2,text:'não agora',overlapMs:200}]),'Eu disse não não agora');
});
test('SMART substitui integralmente, mantém hipótese separada e aceita exclusão sem texto no pacote',()=>{
 const t=new SmartTranscription();
 t.update(input('Título\n\nLista'));
 t.update({interimInputTranscription:{text:'apague a lista'}});
 assert.equal(t.text,'Título\n\nLista');
 t.update(input('Título\n'));
 assert.equal(t.text,'Título\n');
 assert.equal(t.interim,'');
 t.update({inputTranscription:{}});
 assert.equal(t.text,'');
 assert.equal(t.hasFinal,true);
});
test('abertura IndexedDB compartilha tentativa pendente e repete após bloqueio',async()=>{
 const requests=[],db={close(){this.closed=true;}};
 const store=new RecoveryStore({indexedDB:{open(){const request={};requests.push(request);return request;}}});
 const first=store.open();
 assert.equal(store.open(),first);
 await Promise.resolve();requests[0].onblocked();
 await assert.rejects(first,{code:'RECOVERY_STORAGE'});
 const second=store.open();
 await Promise.resolve();
 requests[0].result={close(){this.closed=true;}};requests[0].onsuccess();
 assert.equal(requests[0].result.closed,true);
 requests[1].result=db;requests[1].onsuccess();
 assert.equal(await second,db);
 assert.equal(requests.length,2);
});
test('GlobalJobs repete leitura após rejeição e recupera tarefa arquivada após limpar sessão',async()=>{
 const jobId='legacy-task',origin={tabId:0,frameId:0};
 let reads=0,archiveDeletes=0,session={};
 const services={
  storage:{async get(){if(++reads===1)throw Error('temporário');return session;},async set(value){session=value;}},
  taskArchive:{async getTask(){return{task:{jobId,type:'STT',status:'completed',text:'Texto persistido',origin,originAvailable:false}};},async deleteTask(){archiveDeletes++;}}
 };
 const r=GlobalJobs.create(services);
 await assert.rejects(r.get(),/temporário/);
 assert.equal((await r.get()).jobs.length,0);
 assert.equal((await r.reopen(jobId)).jobs[0].text,'Texto persistido');
 session={};
 assert.equal((await GlobalJobs.create(services).reopen(jobId)).jobs[0].text,'Texto persistido');
 assert.equal(archiveDeletes,0);
});
test('sem commit do marcador de operação o scheduler não abre WebSocket',async()=>{
 const {create,MODELS}=require('../stt-scheduler.js');
 let opened=0;
 const scheduler=create({requireOperationCommit:true,load:async()=>({revision:4}),save:async state=>{
  assert.ok(state.revision>=5);
  throw Object.assign(Error('commit rejeitado'),{code:'STORAGE_TIMEOUT'});
 }});
 await assert.rejects(scheduler.admit({jobId:'operation-test',keys:['fixture-secret'],models:[MODELS[0]],open:async()=>{opened++;}}),{code:'STORAGE_TIMEOUT'});
 assert.equal(opened,0);
 assert.equal(scheduler.snapshot().activeJobs,0);
});
