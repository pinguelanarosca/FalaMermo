(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./dictation-runtime.js'):root.DictationRuntime);if(typeof module==='object'&&module.exports)module.exports=api;else root.SttVadLocal=api;})(globalThis,runtime=>{
'use strict';
const {CaptureRecovery,reserveCapturePacket}=runtime;
class CaptureVad {
 constructor({jobId,analyze,consume,recover,onFallback=()=>{},onFailure=()=>{},onDecision=()=>{},preserve,deadlineMs=1500,maxPackets=50,maxBytes=160000,maxRecoveryAttempts=3,now=()=>performance.now()}){
  Object.assign(this,{analyze,consume,recover,onFallback,onFailure,onDecision,deadlineMs,maxPackets,maxBytes,maxRecoveryAttempts,now});
  this.jobId=jobId;this.captureSequence=0;this.packetCount=0;this.recovery=new CaptureRecovery(preserve);this.recovery.complete=entries=>{this.metrics.recoveredBytes=entries.reduce((sum,item)=>sum+item.pcm.length,0);this.metrics.retainedBytes=0;this.retained=[];this.metrics.preserved=true;};this.diagnosticQueue=globalThis.FalaDiagnostics?.queue('vad-analysis',jobId);this.mode='hybrid';this.ready=false;this.queue=[];this.bytes=0;this.seq=0;this.samples=0;this.epoch=0;this.consecutiveFailures=0;this.history=[];this.candidates=new Set();this.metrics={peakPackets:0,peakBytes:0,classified:0,localMs:[],deadlines:0,recoveries:0,recoveryFailures:0};
 }
 notifyFallback(reason){try{this.onFallback(reason);}catch(error){globalThis.console?.error('[STT VAD notice]',error?.name||'Error');}}
 prepare(promise){const epoch=this.epoch;this.preparation=this.timed(Promise.resolve(promise),6000).then(result=>{if(this.mode!=='hybrid'||epoch!==this.epoch)return false;if(result?.ok!==true){this.fallback('prepare');return false;}this.ready=true;this.metrics.prepare=result.timing;this.pump();return true;},()=>{if(epoch===this.epoch)this.fallback('prepare');return false;});return this.preparation;}
 push(pcm,final=false){
  if(this.mode==='closed'||this.mode==='failed'){
   this.metrics.rejectedBytes=(this.metrics.rejectedBytes||0)+pcm.byteLength;return false;
  }
  const release=this.bytes+pcm.byteLength<=this.maxBytes*2&&this.packetCount<this.maxPackets*2?
   reserveCapturePacket(pcm.byteLength):null;
  if(!release){
   this.metrics.rejectedBytes=(this.metrics.rejectedBytes||0)+pcm.byteLength;
   void this.blocked('buffer-limit',Error('Limite de captura do VAD atingido; '+pcm.byteLength+' bytes novos recusados.'));
   return false;
  }
  const captureStartMs=this.samples/16;
  this.samples+=pcm.byteLength/2;
  this.queue.push({pcm:pcm.slice(),release,final,at:this.now(),seq:++this.seq,captureSequence:++this.captureSequence,
   captureStartMs,captureEndMs:this.samples/16,diagnostic:this.diagnosticQueue?.enter({bytes:pcm.byteLength,sequence:this.seq})});
  this.bytes+=pcm.byteLength;this.packetCount++;
  this.metrics.acceptedBytes=(this.metrics.acceptedBytes||0)+pcm.byteLength;
  this.metrics.peakPackets=Math.max(this.metrics.peakPackets,this.packetCount);
  this.metrics.peakBytes=Math.max(this.metrics.peakBytes,this.bytes);
  if(this.mode==='hybrid'&&this.ready&&(this.packetCount>this.maxPackets||this.bytes>this.maxBytes))this.fallback('backpressure');
  this.pump();return true;
 }
 finalize(tail=new Uint8Array()){
  if(!this.finalization){
   this.finalization=this.push(tail,true)?this.barrier(()=>{}):Promise.reject(Error('Drenagem VAD indisponível.'));
  }
  return this.finalization;
 }
 barrier(action){
  if(['closed','failed'].includes(this.mode))return Promise.reject(Error('Detector indisponível; PCM encaminhado à recuperação.'));
  if(this.queue.length-this.packetCount>=16)return Promise.reject(Error('Limite de operações pendentes do VAD.'));
  return new Promise((resolve,reject)=>{this.queue.push({action,resolve,reject});this.pump();});
 }
 pump(){if(this.inFlight||this.consuming||!this.ready||this.mode!=='hybrid')return;while(this.queue.length){const item=this.queue[0];if(item.action){this.queue.shift();try{item.resolve(item.action());}catch(e){item.reject(e);}continue;}const epoch=this.epoch;this.inFlight=item;this.diagnosticQueue?.begin(item.diagnostic);item.dispatchedAt=this.now();this.timer=setTimeout(()=>{if(epoch===this.epoch)this.fallback('deadline');},this.deadlineMs);Promise.resolve().then(()=>epoch===this.epoch&&this.inFlight===item?this.analyze(item):undefined).then(result=>this.accept(item,result,epoch),()=>{if(epoch===this.epoch)this.fallback('analysis');});break;}}
 async accept(item,result,epoch){
  if(epoch!==this.epoch||this.inFlight!==item||this.mode!=='hybrid')return;
  if(result?.ok!==true||result.seq!==item.seq||typeof result.base!=='boolean'||typeof result.weak!=='boolean'){
   this.metrics.responseValidation={ok:result?.ok===true,code:result?.code};return this.fallback('analysis');
  }
  clearTimeout(this.timer);this.inFlight=null;
  // O pacote só sai da fila depois que o consumidor assume a responsabilidade.
  this.consuming=Promise.resolve().then(()=>{
   if(epoch!==this.epoch)return false;
   return Promise.resolve(item.pcm.length?this.consume(item.pcm,result):true).then(accepted=>{
    if(accepted===false)return false;
    this.queue.shift();this.bytes-=item.pcm.length;this.packetCount--;item.release();
    this.metrics.consumedBytes=(this.metrics.consumedBytes||0)+item.pcm.length;
    return true;
   });
  });
  let consumed;
  try{consumed=await this.consuming;}catch(error){this.consuming=null;return this.blocked('consume',error);}
  this.consuming=null;
  if(epoch!==this.epoch)return;
  if(!consumed)return this.blocked('consume',Error('O consumidor do VAD não assumiu o pacote.'));
  this.diagnosticQueue?.leave(item.diagnostic);
  globalThis.FalaDiagnostics?.aggregate({component:'stt',category:'vad',stage:'worker-timing',jobId:this.jobId,durationMs:result.timing?.workerMs,details:{sequence:item.seq,tenAndAgreementMs:result.timing?.rescueMs,...result.timing,...result.evidence}});
  const trace=globalThis.DiagnosticsTraceHooks;
  if(trace?.active(this.jobId)){
   const evidence=result.evidence||{};
   trace.emit(this.jobId,'vad.decision',{kind:'packet',sequence:item.seq,silero:evidence.sileroProbability,
    ten:evidence.tenProbability,sileroGate:.5,tenGate:.5,base:result.base,continuation:result.continuation,rescue:result.weak,
    start:item.captureStartMs*16,end:item.captureEndMs*16,frames:evidence.analyzedFrames,
    elapsedMs:this.now()-item.dispatchedAt,deadlines:this.metrics.deadlines,recoveries:this.metrics.recoveries});
  }
  this.metrics.classified++;this.consecutiveFailures=0;
  this.metrics.lastResponse={sequence:item.seq,...result.timing};
  this.metrics.localMs.push(this.now()-item.dispatchedAt);
  if(this.metrics.localMs.length>300)this.metrics.localMs.shift();
  if(item.pcm.length){
   this.history.push(item.pcm);
   const evidence=result.evidence||{};
   if(!result.base&&Math.max(evidence.sileroMaxProbability||0,evidence.tenMaxProbability||0)>=.5)this.candidates.add(item.pcm);
  }
  while(this.history.reduce((n,p)=>n+p.length,0)>25600){
   const expired=this.history.shift();
   if(this.candidates.delete(expired))this.metrics.discardedCandidateBytes=(this.metrics.discardedCandidateBytes||0)+expired.length;
  }
  this.metrics.candidateBytes=[...this.candidates].reduce((sum,pcm)=>sum+pcm.length,0);
  try{this.onDecision(result,this.metrics);}catch(error){return this.blocked('decision',error);}
  this.pump();
 }
 fallback(reason){if(this.mode!=='hybrid'||this.consuming)return;this.mode='recovering';this.ready=false;this.epoch++;clearTimeout(this.timer);globalThis.FalaDiagnostics?.event({component:'stt',category:'vad',stage:'vad-fallback',jobId:this.jobId,severity:'warn',code:reason==='deadline'?'TIMEOUT':undefined,details:{vadFallbackReason:reason,pendingBytes:this.bytes}});this.metrics.fallback=reason;if(reason==='deadline')this.metrics.deadlines++;this.metrics.fallbackAt={sequence:this.inFlight?.seq??this.seq+1,pendingBytes:this.bytes,elapsedMs:this.inFlight?this.now()-this.inFlight.dispatchedAt:0,wallAt:Date.now(),captureMs:this.inFlight?.captureStartMs??this.samples/16,captureEndMs:this.inFlight?.captureEndMs??this.samples/16,deadlineMs:this.deadlineMs,responseValidation:this.metrics.responseValidation};this.inFlight=null;this.notifyFallback(reason);if(++this.consecutiveFailures>=this.maxRecoveryAttempts){void this.blocked('recovery-failed');return;}void this.restart();}
 async timed(work,ms){let timer;try{return await Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Deadline de recuperação.')),ms);})]);}finally{clearTimeout(timer);}}
 async restart(){const epoch=this.epoch;for(let attempt=0;attempt<this.maxRecoveryAttempts;attempt++){try{if(!this.recover)throw Error('Recuperação indisponível.');const result=await this.timed(Promise.resolve().then(()=>this.recover()),6000);if(this.mode==='closed'||this.epoch!==epoch)return;if(result?.ok!==true)throw Error('Reinicialização rejeitada.');this.seq=0;for(const pcm of this.history){const response=await this.timed(Promise.resolve().then(()=>this.analyze({pcm,seq:++this.seq,final:false})),this.deadlineMs);if(response?.ok!==true)throw Error('Aquecimento da recuperação falhou.');if(this.mode==='closed'||this.epoch!==epoch)return;}for(const item of this.queue)if(item.pcm){item.seq=++this.seq;item.at=this.now();}this.mode='hybrid';this.ready=true;globalThis.FalaDiagnostics?.event({component:'stt',category:'vad',stage:'vad-recovered',jobId:this.jobId,details:{recoveries:this.metrics.recoveries+1}});this.metrics.recoveries++;this.notifyFallback('recovered');this.pump();return;}catch{this.metrics.recoveryFailures++;}}await this.blocked('recovery-failed');}
 async blocked(reason,error){
  if(['closed','failed'].includes(this.mode))return this.ending;
  this.diagnosticQueue?.abandon('VAD_RECOVERY_FAILED');
  globalThis.FalaDiagnostics?.event({component:'stt',category:'vad',stage:'error',jobId:this.jobId,severity:'error',code:'VAD_RECOVERY_FAILED'});
  this.mode='failed';this.ready=false;this.epoch++;clearTimeout(this.timer);this.inFlight=null;
  this.notifyFallback('preserving');
  const failure=Object.assign(Error(error?.message||'VAD indisponível. Nenhum pacote pendente foi enviado.'),{code:'VAD_RECOVERY_FAILED'});
  const saved=await this.finishPending(failure);
  if(this.mode==='closed')return;
  failure.message+=saved?' PCM disponível em Opções → Recuperações.':' PCM retido nesta página. Mantenha-a aberta e tente iniciar o ditado para repetir a recuperação.';
  this.metrics.preserved=saved;
  this.notifyFallback(reason);
  try{await this.onFailure(failure);}catch(error){globalThis.console?.error('[STT VAD cleanup]',error?.name||'Error');}
 }
 finishPending(error){
  if(!this.ending)this.ending=(async()=>{
   // Se o consumo já começou, seu resultado decide quem possui o frame.
   await this.consuming?.catch(()=>{});
   const pending=this.queue.splice(0);
   for(const item of pending)if(item.action)item.reject(error);
   for(const item of pending)if(item.pcm&&!item.pcm.length)item.release();
   this.retained=pending.filter(item=>item.pcm?.length);
   this.metrics.retainedBytes=this.retained.reduce((sum,item)=>sum+item.pcm.length,0);
   this.bytes=0;this.packetCount=0;this.history=[];this.candidates.clear();this.metrics.discardedCandidateBytes=(this.metrics.discardedCandidateBytes||0)+(this.metrics.candidateBytes||0);this.metrics.candidateBytes=0;
   return this.recovery.save(this.retained);
  })();
  return this.ending;
 }
 cancel(){
  this.diagnosticQueue?.abandon();this.mode='closed';this.ready=false;this.epoch++;clearTimeout(this.timer);this.inFlight=null;
  return this.finishPending(Error('Captura encerrada.'));
 }
}
return{CaptureVad,SETTING:'sttVadDetector'};
});
