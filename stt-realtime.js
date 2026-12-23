(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SttRealtime=api;})(globalThis,function(){
'use strict';
const CONFIG=Object.freeze({sampleRate:16000,minChunkMs:600,maxChunkMs:12000,silenceMs:500,rmsThreshold:.004,preRollMs:500,overlapMs:200,maxQueuedChunks:8,maxQueuedBytes:960000,maxPendingPackets:320,settleMs:900});
const failure=(message,code='STT_PIPELINE')=>Object.assign(new Error(message),{code});
function storageFailure(cause,message='Falha ao preservar áudio STT local.'){
 if(typeof cause?.code==='string')return cause;
 const quota=cause?.name==='QuotaExceededError';
 return Object.assign(new Error(quota?'Quota de disco esgotada; nenhum arquivo fixado foi removido.':message,{cause}),
  {code:quota?'RECOVERY_LIMIT':'RECOVERY_STORAGE'});
}
function pcmRms(bytes,forVad=false){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),count=bytes.byteLength/2||1;
 let sum=0,squares=0,min=Infinity,max=-Infinity,minCount=0,maxCount=0;
 for(let i=0;i<bytes.byteLength;i+=2){
  const sample=view.getInt16(i,true);squares+=sample*sample;
  if(!forVad)continue;
  sum+=sample;
  if(sample<min){min=sample;minCount=1;}else if(sample===min)minCount++;
  if(sample>max){max=sample;maxCount=1;}else if(sample===max)maxCount++;
 }
 // Uma amostra isolada num nível constante é um impulso digital, não uma vocalização.
 if(forVad&&count>=3&&Math.max(minCount,maxCount)>=count-1)return 0;
 const mean=forVad?sum/count:0;
 return Math.sqrt(Math.max(0,squares/count-mean*mean))/32768;
}
class CapturePipeline{
 constructor({jobId,realtime=false,continuous=false,adaptive=false,submitAudioChunk,onDiagnostic=()=>{},config={}}){this.jobId=jobId;this.realtime=realtime;this.continuous=continuous;this.adaptive=adaptive;this.submitAudioChunk=submitAudioChunk;this.onDiagnostic=onDiagnostic;this.config={...CONFIG,...config,...(continuous?{overlapMs:0}:{})};const c=this.config;if(!jobId||typeof submitAudioChunk!=='function'||![c.minChunkMs,c.maxChunkMs,c.silenceMs,c.preRollMs,c.overlapMs,c.rmsThreshold].every(Number.isFinite)||c.minChunkMs<0||c.maxChunkMs<c.minChunkMs||c.maxChunkMs<=0||c.silenceMs<=0||c.preRollMs<0||c.preRollMs>c.maxChunkMs||c.overlapMs<0||c.overlapMs>=c.minChunkMs||c.rmsThreshold<=0)throw failure('Configuração VAD inválida.');this.sequence=0;this.packetSequence=0;this.samples=0;this.noise=0;this.closed=false;this.chunk=null;this.tail=new Uint8Array();this.idle=new Uint8Array();this.skippedSilenceBytes=0;this.prefix=null;}
 diagnostic(stage,extra={}){try{this.onDiagnostic({stage,...extra});}catch(error){globalThis.console?.error('[STT capture diagnostic]',error?.name||'Error');}}
 emit(pcm,endOnly=false,cutReason){const c=this.chunk,meta={jobId:this.jobId,chunkId:c.chunkId,sequence:c.sequence,packetSequence:++this.packetSequence,startMs:c.startMs,endMs:this.samples/16,durationMs:this.samples/16-c.startMs,overlapMs:c.overlapMs,speechAfterOverlap:c.speechAfterOverlap,status:endOnly?'closed':'streaming',...(cutReason?{cutReason}:{})};globalThis.FalaDiagnostics?.aggregate({component:'stt',category:'capture',stage:'packet-created',jobId:this.jobId,chunkId:c.chunkId,details:{packetSequence:meta.packetSequence,sequence:c.sequence,bytes:pcm.byteLength,overlapMs:c.overlapMs}});const trace=globalThis.DiagnosticsTraceHooks;if(trace?.active(this.jobId)){
 trace.emit(this.jobId,'block.state',{kind:endOnly?'close':'packet',block:c.sequence,packet:meta.packetSequence,
  start:Math.round(c.startMs*16),end:this.samples,preRollMs:this.config.preRollMs,postRollMs:c.silenceMs,
  silenceCutMs:this.config.silenceMs,overlapMs:c.overlapMs,
  durationMs:meta.durationMs,bytes:pcm.byteLength,final:endOnly,reason:cutReason},{refs:{block:c.sequence,packet:meta.packetSequence}});
 if(pcm.length)trace.pcm(this.jobId,pcm,{kind:'segmented-pcm',packet:meta.packetSequence,block:c.sequence,
  start:Math.max(0,this.samples-pcm.byteLength/2)});
 }this.submitAudioChunk({pcm,endOnly,chunk:meta});if(endOnly)this.diagnostic('chunk-created',{...meta,...c.evidence});}
 push(bytes,decision,analysis){if(this.closed)return false;if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.byteLength%2)throw failure('PCM STT inválido.');if(!this.realtime){this.submitAudioChunk({pcm:bytes});return true;}
  const ms=bytes.byteLength/32,rms=pcmRms(bytes,true),threshold=Math.max(this.config.rmsThreshold,this.noise*3),rmsVoiced=rms>=(this.chunk?.speech?threshold*.7:threshold);if(!rmsVoiced)this.noise=this.noise*.98+rms*.02;
  const voiced=decision??rmsVoiced;
  // O overlap já foi enviado no bloco anterior. Sozinho ele não é fala nova:
  // aguarde a próxima voz em vez de criar um turno vazio que expiraria no transporte.
  if(!this.chunk&&!voiced){const joined=new Uint8Array(this.idle.length+bytes.length);joined.set(this.idle);joined.set(bytes,this.idle.length);const keep=Math.min(joined.length,Math.round(this.config.preRollMs*32));this.skippedSilenceBytes+=joined.length-keep;
   if(joined.length>keep&&globalThis.DiagnosticsTraceHooks?.active(this.jobId))globalThis.DiagnosticsTraceHooks.emit(this.jobId,'vad.decision',
    {kind:'pre-roll-eviction',discarded:(joined.length-keep)/2,start:this.samples-this.idle.length/2,
     end:this.samples+(bytes.length-keep)/2,preRollMs:this.config.preRollMs,sequence:analysis?.seq});
   this.idle=joined.slice(joined.length-keep);this.gapMs=(this.gapMs||0)+ms;if(this.gapMs>=this.config.silenceMs){this.prefix=null;if(this.pendingActivityEnd){this.pendingActivityEnd=false;this.submitAudioChunk({pcm:new Uint8Array(),activityEndOnly:true,packetSequence:++this.packetSequence});}}this.samples+=bytes.length/2;return true;}
  if(!this.chunk){this.pendingActivityEnd=false;const overlapMs=(this.prefix?.length||0)/32,prefix=new Uint8Array((this.prefix?.length||0)+this.idle.length);if(this.prefix)prefix.set(this.prefix);prefix.set(this.idle,this.prefix?.length||0);this.prefix=null;this.idle=new Uint8Array();this.gapMs=0;this.chunk={chunkId:this.jobId+':'+(++this.sequence),sequence:this.sequence,startMs:(this.samples-prefix.length/2)/16,overlapMs,speech:overlapMs>0,speechAfterOverlap:false,silenceMs:0};if(prefix.length)this.emit(prefix);}
  const c=this.chunk;if(voiced){c.speech=true;c.speechAfterOverlap=true;c.silenceMs=0;}else c.silenceMs+=ms;
  // Evidência por pacote ativo; pre-roll/overlap são contexto e não contam como voz nova.
  const e=c.evidence??={voicedPacketMs:0,basePacketMs:0,rescuePacketMs:0,rmsPacketMs:0,analyzedFrames:0,hybridFrames:0,rescueFrames:0,sileroMaxProbability:0};
  if(voiced){e.voicedPacketMs+=ms;if(analysis?.base)e.basePacketMs+=ms;else if(analysis?.weak)e.rescuePacketMs+=ms;else if(decision===undefined)e.rmsPacketMs+=ms;}
  if(Number.isSafeInteger(analysis?.seq)){e.vadSequenceStart??=analysis.seq;e.vadSequenceEnd=analysis.seq;}
  for(const key of ['analyzedFrames','hybridFrames','rescueFrames','tenFrames','dualConfirmations','dualRejections'])if(Number.isSafeInteger(analysis?.evidence?.[key])&&analysis.evidence[key]>=0)e[key]=(e[key]||0)+analysis.evidence[key];
  if(Number.isFinite(analysis?.evidence?.sileroMaxProbability))e.sileroMaxProbability=Math.max(e.sileroMaxProbability,analysis.evidence.sileroMaxProbability);
  if(Number.isFinite(analysis?.evidence?.tenMaxProbability))e.tenMaxProbability=Math.max(e.tenMaxProbability||0,analysis.evidence.tenMaxProbability);
  this.samples+=bytes.byteLength/2;this.emit(bytes);
  const retained=Math.round(this.config.overlapMs*32);if(retained){const joined=new Uint8Array(this.tail.length+bytes.length);joined.set(this.tail);joined.set(bytes,this.tail.length);this.tail=joined.slice(-retained);}
  const duration=this.samples/16-c.startMs;
  const target=this.sequence===1?3500:5200;
  const adaptiveCut=this.adaptive&&duration>=target&&(c.silenceMs>=160||duration>=target+1800);
  if(c.speech&&duration>=this.config.minChunkMs&&c.silenceMs>=this.config.silenceMs)this.closeChunk('silence');
  else if(duration>=this.config.maxChunkMs||adaptiveCut)this.closeChunk('maximum');
  return true;
 }
 closeChunk(reason){if(!this.chunk)return;this.emit(new Uint8Array(),true,reason);this.pendingActivityEnd=reason==='maximum'&&this.continuous;this.prefix=reason==='maximum'&&this.tail.length?this.tail.slice():null;this.tail=new Uint8Array();this.chunk=null;}
 finish(){if(this.closed)return;this.closeChunk('finalization');this.skippedSilenceBytes+=this.idle.length;if(this.skippedSilenceBytes)this.diagnostic('vad-silence',{skippedSilenceMs:this.skippedSilenceBytes/32});this.closed=true;this.idle=new Uint8Array();this.prefix=null;}
 cancel(){this.closed=true;this.chunk=null;this.tail=new Uint8Array();this.idle=new Uint8Array();this.prefix=null;}
}
function joinTranscript(left,right){
 if(!left||!right)return left+right;
 return left+(/\s$/u.test(left)||/^\s/u.test(right)?'':' ')+right;
}
function orderPositioned(items){
 const positioned=items.filter(item=>Number.isFinite(item.start)).sort((a,b)=>a.start-b.start||((a.end??0)-(b.end??0)));
 let index=0;
 return items.map(item=>Number.isFinite(item.start)?positioned[index++]:item);
}
function mergeTranscriptionChunks(chunks){
 const sorted=[...chunks].sort((a,b)=>a.sequence-b.sequence);
 let result='',expected=1;
 for(const chunk of sorted){
  if(chunk.sequence!==expected++)break;
  result=joinTranscript(result,typeof chunk.text==='string'?chunk.text:'');
 }
 return result;
}
class TranscriptionMerger{
 constructor(){this.chunks=new Map();this.closed=false;}
 set(chunk){if(this.closed)return false;if(!Number.isInteger(chunk.sequence)||chunk.sequence<1)throw failure('Sequência de transcrição inválida.');const previous=this.chunks.get(chunk.sequence);if(previous?.status==='final')return false;this.chunks.set(chunk.sequence,{...chunk});return true;}
 snapshot(){const all=[...this.chunks.values()],confirmedText=mergeTranscriptionChunks(all.filter(c=>c.status==='final')),text=mergeTranscriptionChunks(all);return{text,confirmedText,partialText:text.startsWith(confirmedText)?text.slice(confirmedText.length).trimStart():text};}
 cancel(){this.closed=true;this.chunks.clear();}
}
// Um transporte sequencial na mesma sessão Live. Nenhuma chave/modelo pertence a esta interface.
class LiveChunkTransport{
 constructor({jobId,sendAudio,endAudio,onPartial=()=>{},onChunk=()=>{},onFailure=()=>{},onDiagnostic=()=>{},verbatim=false,requiresIdle=false,timeoutMs=15000,config={},now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){Object.assign(this,{jobId,sendAudio,endAudio,onPartial,onChunk,onFailure,onDiagnostic,verbatim,requiresIdle,timeoutMs,now});
  // Timers WebIDL exigem Window: this.setTimer() não pode receber o transporte como receptor.
  this.setTimer=setTimer.bind(globalThis);this.clearTimer=clearTimer.bind(globalThis);this.config={...CONFIG,...config};this.chunks=new Map();this.merger=new TranscriptionMerger();this.pendingBytes=0;this.packetSequence=0;this.next=1;this.cancelled=false;this.stopping=false;this.active=null;this.latencies=[];}
 diagnostic(stage,chunk=this.active,extra={}){this.onDiagnostic({stage,sequence:chunk?.sequence,chunkId:chunk?.chunkId,overlapMs:chunk?.overlapMs,startMs:chunk?.startMs,endMs:chunk?.endMs,durationMs:chunk?chunk.endMs-chunk.startMs:undefined,pendingChunks:this.chunks.size,pendingBytes:this.pendingBytes,...extra});}
 submitAudioChunk({pcm,chunk,endOnly=false}){if(this.cancelled||this.stopping)throw failure('Tarefa STT encerrada.','CANCELLED');try{
  if(!chunk||chunk.jobId!==this.jobId||chunk.chunkId!==this.jobId+':'+chunk.sequence||!Number.isSafeInteger(chunk.sequence)||chunk.sequence<this.next||!Number.isSafeInteger(chunk.packetSequence)||chunk.packetSequence!==this.packetSequence+1||chunk.status!==(endOnly?'closed':'streaming')||![chunk.startMs,chunk.endMs,chunk.overlapMs].every(v=>Number.isFinite(v)&&v>=0)||chunk.endMs<chunk.startMs||!(pcm instanceof Uint8Array)||(!endOnly&&!pcm.length)||pcm.length%2||endOnly&&pcm.length)throw failure('Identidade/ordem do chunk STT inválida.');
  let item=this.chunks.get(chunk.sequence);if(!item){if(chunk.sequence!==(this.lastCreatedSequence||0)+1)throw failure('Chunk STT fora da sequência de captura.');if(this.chunks.size>=this.config.maxQueuedChunks)throw failure('Fila STT cheia; ditado interrompido sem descartar áudio silenciosamente.','BACKPRESSURE');item={...chunk,queuedAt:this.now(),frames:[],text:'',interim:'',status:'streaming',closed:false};this.chunks.set(item.sequence,item);this.lastCreatedSequence=item.sequence;}
  if(item.closed||item.startMs!==chunk.startMs||item.overlapMs!==chunk.overlapMs||chunk.endMs<item.endMs)throw failure('Chunk STT já encerrado ou fronteira inválida.');
  if(this.pendingBytes+pcm.length>this.config.maxQueuedBytes)throw failure('Fila STT excedeu 30 segundos de PCM pendente; ditado interrompido.','BACKPRESSURE');
  this.packetSequence=chunk.packetSequence;item.endMs=chunk.endMs;if(chunk.speechAfterOverlap===true)item.speechAfterOverlap=true;if(pcm.length){item.frames.push(pcm);this.pendingBytes+=pcm.length;}if(endOnly){if(!['silence','maximum','manual','finalization'].includes(chunk.cutReason))throw failure('Motivo de corte inválido.');item.closed=true;item.cutReason=chunk.cutReason;this.diagnostic('chunk-queued',item,{cutReason:item.cutReason});}this.flush();return true;
 }catch(error){this.fail(error);throw error;}}
 flush(){if(this.cancelled)return;try{if(!this.active){this.active=this.chunks.get(this.next)||null;if(!this.active){this.maybeFinish();return;}this.active.sentAt=this.now();this.diagnostic('chunk-send',this.active,{queueWaitMs:this.active.sentAt-this.active.queuedAt});}
  const c=this.active;while(c.frames.length){const pcm=c.frames.shift();this.sendAudio(pcm);this.pendingBytes-=pcm.length;}
  if(c.closed&&!c.awaiting){c.awaiting=true;c.closedAt=this.now();this.deadline=this.setTimer(()=>this.fail(failure('Timeout aguardando transcrição do chunk STT.','CHUNK_TIMEOUT')),this.timeoutMs);this.endAudio();this.tryComplete();}
 }catch(error){this.fail(error);throw error;}}
 receive(sc){if(this.cancelled||!this.active||!sc.inputTranscription&&!sc.interimInputTranscription&&!sc.turnComplete&&!sc.interactionStatus)return;const c=this.active;if(sc.inputTranscription?.text||sc.interimInputTranscription?.text){this.clearTimer(this.settle);this.settle=null;c.firstResponseAt??=this.now();}if(sc.interactionStatus){this.interactionStatus=sc.interactionStatus;c.idle=sc.interactionStatus==='IDLE';}if(sc.interimInputTranscription?.text)c.interim=sc.interimInputTranscription.text;if(sc.inputTranscription?.text){c.text+=sc.inputTranscription.text;c.interim='';this.diagnostic('chunk-response',c,{characters:c.text.length,latencyMs:this.now()-(c.closedAt??c.sentAt),inputFinished:sc.inputTranscription.finished===true});}if(sc.inputTranscription?.finished)c.inputFinished=true;if(sc.turnComplete)c.turnComplete=true;
  this.merger.set({...c,text:[c.text,c.interim].filter(Boolean).join(' '),status:'partial'});this.onPartial({...this.merger.snapshot(),sequence:c.sequence});this.tryComplete();
 }
 tryComplete(){const c=this.active;if(!c?.awaiting||!c.text.trim())return;if(this.requiresIdle&&this.interactionStatus!=='IDLE'){this.clearTimer(this.settle);this.settle=null;return;}if(c.inputFinished)this.complete();else if(!this.settle)this.settle=this.setTimer(()=>{this.settle=null;this.complete();},this.config.settleMs);}
 complete(){const c=this.active;if(this.cancelled||!c||this.requiresIdle&&this.interactionStatus!=='IDLE')return;this.clearTimer(this.deadline);this.clearTimer(this.settle);this.settle=null;this.merger.set({...c,text:c.text,status:'final'});const latencyMs=this.now()-(c.closedAt??c.sentAt);this.latencies.push(latencyMs);if(this.latencies.length>100)this.latencies.shift();const snapshot=this.merger.snapshot();this.diagnostic('chunk-merge',c,{characters:snapshot.text.length,latencyMs,confirmationWaitMs:c.firstResponseAt===undefined?0:this.now()-c.firstResponseAt,inputFinished:c.inputFinished===true,turnComplete:c.turnComplete===true,meanChunkLatencyMs:this.latencies.reduce((a,b)=>a+b,0)/this.latencies.length,cutReason:c.cutReason});this.onChunk({...snapshot,sequence:c.sequence,latencyMs});this.chunks.delete(c.sequence);this.next++;this.active=null;try{this.flush();}catch{/* fail() já informou e encerrou a tarefa. */}}
 finish(){if(this.finishPromise)return this.finishPromise;this.stopping=true;this.finishPromise=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject;});this.finishPromise.catch(()=>{});if(this.cancelled)this.reject(failure('Ditado cancelado.','CANCELLED'));else{const last=[...this.chunks.values()].at(-1);if(last&&!last.closed){last.closed=true;last.cutReason='finalization';}try{this.flush();}catch{/* Falha propagada pela promessa e pelo callback. */}}return this.finishPromise;}
 maybeFinish(){if(this.stopping&&!this.chunks.size&&!this.cancelled)this.resolve?.({...this.merger.snapshot(),meanChunkLatencyMs:this.latencies.length?this.latencies.reduce((a,b)=>a+b,0)/this.latencies.length:null});}
 fail(error){if(this.cancelled)return;this.diagnostic('chunk-error',this.active,{outcome:error.code==='BACKPRESSURE'?'BACKPRESSURE':error.code==='CHUNK_TIMEOUT'?'CHUNK_TIMEOUT':'CONNECTION',stopReason:error.code==='BACKPRESSURE'?'backpressure':error.code==='CHUNK_TIMEOUT'?'chunk-timeout':'transport-error'});this.cancel(error);this.onFailure(error);}
 cancel(error=failure('Ditado cancelado.','CANCELLED')){if(this.cancelled)return;this.cancelled=true;this.clearTimer(this.deadline);this.clearTimer(this.settle);this.chunks.clear();this.pendingBytes=0;this.active=null;this.merger.cancel();this.reject?.(error);}
}
// O áudio de recuperação pertence ao ditado, nunca à telemetria ou às credenciais.
// Sem TTL/evicção: material inconclusivo só é removido por ação explícita do usuário.
class RecoveryStore{
 get maxActiveJobs(){return 129;}
 constructor({indexedDB,maxJobBytes=64*1024*1024,maxTotalBytes=256*1024*1024,preflightBytes=0,name='stt-audio-recovery-v1',archive=globalThis.TaskArchive?.getDefault?.(),onArchive}={}){Object.assign(this,{indexedDB,maxJobBytes,maxTotalBytes,preflightBytes,name,archive,onArchive:onArchive||(()=>{try{const pending=globalThis.chrome?.runtime?.sendMessage?.({type:'STT_RECOVERY_ARCHIVED'});pending?.catch?.(()=>{});}catch{}})});}
 open(){
  if(this.opening)return this.opening;
  const opening=Promise.resolve().then(()=>new Promise((resolve,reject)=>{
   const provider=this.indexedDB||globalThis.indexedDB;
   if(!provider){reject(failure('IndexedDB STT indisponível.','RECOVERY_STORAGE'));return;}
   const request=provider.open(this.name,1);
   let blocked=false;
   request.onupgradeneeded=()=>{
    const db=request.result;
    db.createObjectStore('jobs',{keyPath:'jobId'});
    db.createObjectStore('audio',{keyPath:['jobId','packetSequence']}).createIndex('jobId','jobId');
   };
   request.onsuccess=()=>{
    const db=request.result;
    if(blocked){db.close();return;}
    db.onversionchange=db.onclose=()=>{db.close();if(this.opening===opening)this.opening=null;};
    resolve(db);
   };
   request.onerror=()=>reject(storageFailure(request.error,'Não foi possível abrir a recuperação STT local.'));
   request.onblocked=()=>{blocked=true;reject(failure('Recuperação STT bloqueada por outra página.','RECOVERY_STORAGE'));};
  })).catch(error=>{if(this.opening===opening)this.opening=null;throw storageFailure(error,'IndexedDB STT indisponível.');});
  this.opening=opening;
  return opening;
 }
 async capacity(){
  const estimate=await globalThis.navigator?.storage?.estimate?.().catch(()=>null);
  const active=await this.list();
  return {activeBytes:active.reduce((sum,row)=>sum+(row.bytes||0),0),activeJobs:active.length,
   maxActiveBytes:this.maxTotalBytes,maxJobBytes:this.maxJobBytes,
   ...(estimate?{originUsageBytes:estimate.usage,originQuotaBytes:estimate.quota}:{})};
 }
 async reconcileOwners(activeIds,cutoff){
  const active=new Set(activeIds);
  return this.transaction(['jobs'],(tx,done)=>{
   const jobs=tx.objectStore('jobs'),request=jobs.openCursor();
   let count=0;
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor){done(count);return;}
    const row=cursor.value;
    if(row.state==='recording'&&row.createdAt<cutoff&&!active.has(row.jobId)){
     cursor.update({...row,state:'interrupted',completionStatus:'INCOMPLETE',transcriptionOutcome:'OWNER_LOST',version:(row.version||0)+1});
     count++;
    }
    cursor.continue();
   };
  });
 }
 checkpoint(jobId,{revision,confirmedText,sequence,textBoundaries,packetSequence,joinOffsets}){
  return this.transaction(['jobs'],(tx,done)=>{
   const jobs=tx.objectStore('jobs'),request=jobs.get(jobId);
   request.onsuccess=()=>{
    const job=request.result;
    if(!job||job.state!=='recording'||!(revision>(job.checkpoint?.revision||0))){done(false);return;}
    job.confirmedText=confirmedText;
    job.checkpoint={revision,sequence,packetSequence,textBoundaries,joinOffsets};
    job.version=(job.version||0)+1;
    jobs.put(job);
    done(true);
   };
  });
 }
 async begin(stores,mode){
  // Only retry creation. No request or user callback has run at this point.
  for(let attempt=0;;attempt++){
   const pending=this.open(),db=await pending;
   try{return db.transaction(stores,mode);}
   catch(error){
    if(error.name!=='InvalidStateError')throw error;
    if(this.opening===pending)this.opening=null;
    db.close();
    if(attempt)throw error;
   }
  }
 }
 async transaction(stores,work){
  try{
   const tx=await this.begin(stores,'readwrite');
   return await new Promise((resolve,reject)=>{
   let value,reason;
   tx.oncomplete=()=>resolve(value);
   tx.onerror=event=>{reason??=event.target?.error;};
   tx.onabort=()=>reject(reason||tx.error);
   const fail=error=>{reason=error;tx.abort();};
   try{work(tx,result=>{value=result;},fail);}catch(error){fail(error);}
  });}catch(error){throw storageFailure(error);}
 }
 recoveryLock(jobId,action){
  const name='falamermo-stt-recovery:'+this.name+':'+jobId;
  return globalThis.navigator?.locks?.request?globalThis.navigator.locks.request(name,action):action();
 }
 async settleTransfer(jobId,transfer){
  const archived=await this.archive.getRecovery(jobId);
  if(!archived?.recoveryTransfer)return false;
  if(JSON.stringify(archived?.recoveryTransfer)!==JSON.stringify(transfer))throw failure('Recibo de arquivamento STT indisponível; origem preservada.','RECOVERY_CONFLICT');
  const source=(await this.list()).find(job=>job.jobId===jobId);
  const removed=source?await this.remove(jobId,{expected:transfer.expected}):{removed:true};
  // The receipt commits with the byte-verified copy. A changed/protected source
  // stays authoritative; an interrupted handover can resume without recopying PCM.
  if(!await this.archive.finishRecoveryTransfer(jobId,transfer,{discard:removed?.removed!==true}))throw failure('Finalização do arquivo STT não confirmada; reconciliação necessária.','RECOVERY_CONFLICT');
  return removed?.removed===true;
 }
 async reconcileTransfers(){
  if(!this.archive?.pendingRecoveryTransfers)return 0;
  let completed=0;
  for(const job of await this.archive.pendingRecoveryTransfers(this.name)){
   if(await this.recoveryLock(job.jobId,()=>this.settleTransfer(job.jobId,job.recoveryTransfer)))completed++;
  }
  if(completed)this.onArchive(completed);
  return completed;
 }
 async archiveOldest(excludeJobId){
  if(!this.archive)throw failure('Arquivo persistente de recuperações indisponível; os dados existentes foram preservados.','RECOVERY_STORAGE');
  const eligible=job=>job&&job.jobId!==excludeJobId&&['completed','incomplete','interrupted','cancelled','error','no-speech'].includes(job.state)&&job.pinned!==true;
  const candidate=(await this.list()).filter(eligible).sort((a,b)=>(a.state==='completed'?0:1)-(b.state==='completed'?0:1)||(a.createdAt||0)-(b.createdAt||0))[0];
  if(!candidate)return false;
  return this.recoveryLock(candidate.jobId,async()=>{
   const job=(await this.list()).find(item=>item.jobId===candidate.jobId);
   if(!eligible(job))return false;
   const packets=await this.packets(job.jobId);
   const transfer={store:this.name,expected:Object.fromEntries(['jobId','state','createdAt','version','bytes'].filter(key=>job[key]!==undefined).map(key=>[key,job[key]]))};
   try{await this.archive.archiveRecovery(job,packets,{compress:false,transfer});}
   catch(error){throw storageFailure(error,'Falha ao verificar e arquivar a recuperação STT.');}
   if(this.archive.finishRecoveryTransfer)return this.settleTransfer(job.jobId,transfer);
   const removed=await this.remove(job.jobId,{expected:job});
   return removed?.removed===true;
  });
 }
 async ensureRecoverySlot(){let items=await this.list(),archived=0;while(items.length>=this.maxActiveJobs){if(!await this.archiveOldest())throw failure('Não há recuperação encerrada e não fixada que possa ser arquivada; nenhuma captura foi removida.','RECOVERY_LIMIT');archived++;items=await this.list();}if(archived)this.onArchive(archived);}
 async ensureAudioRoom(incoming,excludeJobId){let items=await this.list(),size=items.reduce((sum,job)=>sum+(job.bytes||0),0),archived=0;while(size+incoming>this.maxTotalBytes){if(!await this.archiveOldest(excludeJobId))throw failure('Limite de áudio das recuperações ativas atingido; não há recuperação encerrada e não fixada que possa ser arquivada.','RECOVERY_LIMIT');archived++;items=await this.list();size=items.reduce((sum,job)=>sum+(job.bytes||0),0);}if(archived)this.onArchive(archived);}
 // The watermark is maintenance, not a reservation or prerequisite for start.
 prepareHeadroom(jobId){
  if(!this.headroom)this.headroom=this.recoveryLock('__admission',async()=>{
   await this.reconcileTransfers();
   if(this.preflightBytes)await this.ensureAudioRoom(Math.min(this.preflightBytes,this.maxTotalBytes),jobId);
  })
   .finally(()=>{this.headroom=null;});
  return this.headroom;
 }
 async start(jobId,rawSettings={}){
  const allowed=['agentId','modelId','models','sttRecognition','transformInstruction','transformModels','thinkingLevel','thinkingBudget','vad','chunked','distributed','realtime'],secrets=Array.isArray(rawSettings.apiKeys)?rawSettings.apiKeys.filter(value=>typeof value==='string'&&value.length):[],clean=value=>{if(typeof value==='string')return secrets.reduce((safe,key)=>safe.split(key).join('[segredo removido]'),value);if(Array.isArray(value))return value.map(clean);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!/(api.?key|token|secret|authorization)/i.test(key)).map(([key,item])=>[key,clean(item)]));return value;},settings=Object.fromEntries(allowed.filter(key=>rawSettings?.[key]!==undefined).map(key=>[key,clean(rawSettings[key])]));
  const minimum=this.preflightBytes?Math.min(3200,this.maxJobBytes,this.maxTotalBytes):0;
  const admit=()=>this.transaction(['jobs'],(tx,done,fail)=>{
   const store=tx.objectStore('jobs'),request=store.getAll();
   request.onsuccess=()=>{
    const rows=request.result;
    if(rows.some(job=>job.jobId===jobId))return fail(failure('Recuperação STT já existe para este job; nenhum replay foi iniciado.','REQUEST'));
    if(rows.filter(job=>job.jobId!=='__budget').length>=this.maxActiveJobs)return fail(failure('Limite de recuperações ativas atingido.','RECOVERY_SLOT_NEEDED'));
    const budget=rows.find(job=>job.jobId==='__budget');
    if((budget?.bytes||0)+minimum>this.maxTotalBytes)return fail(failure('Sem espaço para iniciar a recuperação STT.','RECOVERY_ARCHIVE_NEEDED'));
    const job={jobId,createdAt:Date.now(),state:'recording',bytes:0,packets:0,blocks:0,unresolved:0,pinned:false,completionStatus:'IN_PROGRESS',coverageStatus:'UNKNOWN',pcmIntegrityStatus:'UNKNOWN',audioLossStatus:'NOT_DEMONSTRATED',settings};
    store.add(job);done(job);
   };
  });
  try{return await admit();}catch(error){
   if(!['RECOVERY_SLOT_NEEDED','RECOVERY_ARCHIVE_NEEDED'].includes(error.code))throw error;
  }
  // Only a real capacity limit may put a verified transfer on the critical path.
  return this.recoveryLock('__admission',async()=>{
   await this.ensureRecoverySlot();
   if(minimum)await this.ensureAudioRoom(minimum,jobId);
   try{return await admit();}catch(error){
    if(!['RECOVERY_SLOT_NEEDED','RECOVERY_ARCHIVE_NEEDED'].includes(error.code))throw error;
    throw Object.assign(new Error('Capacidade da recuperação STT ocupada por outra operação.',{cause:error}),{code:'RECOVERY_LIMIT'});
   }
  });
 }
 async append(jobId,packet){
  const trace=globalThis.DiagnosticsTraceHooks;
  const observation=(kind,status,code)=>{if(trace?.active(jobId))trace.emit(jobId,'storage.state',
   {kind,status,code,packet:packet.chunk?.packetSequence,sequence:packet.chunk?.sequence,bytes:packet.pcm.byteLength},
   {refs:{packet:packet.chunk?.packetSequence,block:packet.chunk?.sequence}});};
  const diagnostic=globalThis.FalaDiagnostics?.start('stt','persist-packet',jobId,{packetSequence:packet.chunk?.packetSequence,sequence:packet.chunk?.sequence,bytes:packet.pcm.byteLength});let diagnosticCode;
  try{for(;;){
   try{observation('pcm-journal','begin');const committed=await this.transaction(['jobs','audio'],(tx,done,fail)=>{
    const jobs=tx.objectStore('jobs'),jobRequest=jobs.get(jobId),budgetRequest=jobs.get('__budget');
    let received=0;
    const append=()=>{
     if(++received!==2)return;
     const job=jobRequest.result,budget=budgetRequest.result||{jobId:'__budget',bytes:0},size=packet.pcm.byteLength;
     if(!job||job.state!=='recording')return fail(failure('Recuperação STT não está disponível para gravação.','RECOVERY_STORAGE'));
     if(job.bytes+size>this.maxJobBytes)return fail(failure('A captura atingiu o limite de áudio por ditado; o material já retido foi preservado.','RECOVERY_LIMIT'));
     // The persisted counter is authoritative across extension contexts. No full journal scans on the hot path.
     if(budget.bytes+size>this.maxTotalBytes)return fail(failure('Arquivamento necessário para liberar o orçamento ativo.','RECOVERY_ARCHIVE_NEEDED'));
     tx.objectStore('audio').add({jobId,packetSequence:packet.chunk.packetSequence,sequence:packet.chunk.sequence,startMs:packet.chunk.startMs,endMs:packet.chunk.endMs,overlapMs:packet.chunk.overlapMs,pcm:packet.pcm.slice().buffer});
     job.bytes+=size;job.packets++;job.version=(job.version||0)+1;budget.bytes+=size;jobs.put(job);jobs.put(budget);done(job);
    };
    jobRequest.onsuccess=budgetRequest.onsuccess=append;
   });observation('pcm-journal','commit');return committed;}catch(error){
    observation('pcm-journal','abort',error.code);
    if(error.code!=='RECOVERY_ARCHIVE_NEEDED')throw error;
    if(this.preflightBytes)throw failure('Orçamento ativo de PCM esgotado; preservação de emergência necessária.','RECOVERY_LIMIT');
    // Compression/migration belongs only to the exceptional capacity path. Retry with a fresh atomic budget check.
    if(!this.archiving)this.archiving=this.ensureAudioRoom(packet.pcm.byteLength,jobId).finally(()=>{this.archiving=null;});
    await this.archiving;
   }
  }}catch(error){diagnosticCode=error.code||'RECOVERY_STORAGE';throw error;}finally{globalThis.FalaDiagnostics?.finish(diagnostic,{},diagnosticCode);}
 }

 // Recuperação é somente local. Uma chave já gravada só é confirmada se todos os bytes coincidirem.
 async preservePending(jobId,packets){
  const maxPacketBytes=65536,maxBatchBytes=1025536;
  if(typeof jobId!=='string'||!jobId||jobId==='__budget'||!Array.isArray(packets)||!packets.length||packets.length>324){
   throw failure('Lote de recuperação STT inválido.','RECOVERY_REQUEST');
  }
  let previous=0,total=0;
  for(const {pcm,chunk} of packets){
   if(!(pcm instanceof Uint8Array)||!pcm.length||pcm.length%2||pcm.length>maxPacketBytes||
      !Number.isSafeInteger(chunk?.packetSequence)||chunk.packetSequence<=previous||
      !Number.isSafeInteger(chunk.sequence)||chunk.sequence<1||
      ![chunk.startMs,chunk.endMs,chunk.overlapMs].every(value=>Number.isFinite(value)&&value>=0)||chunk.endMs<chunk.startMs){
    throw failure('Identidade, ordem ou amostras inválidas na recuperação STT.','RECOVERY_REQUEST');
   }
   previous=chunk.packetSequence;total+=pcm.length;
  }
  if(total>maxBatchBytes)throw failure('Lote de recuperação STT excede o limite.','RECOVERY_LIMIT');
  const match=(stored,{pcm,chunk})=>stored&&['sequence','startMs','endMs','overlapMs'].every(key=>stored[key]===chunk[key])&&
   stored.pcm.byteLength===pcm.byteLength&&new Uint8Array(stored.pcm).every((byte,i)=>byte===pcm[i]);
  return this.recoveryLock(jobId,async()=>{
   const pendingTransfer=await this.archive?.getRecovery?.(jobId);
   if(pendingTransfer?.recoveryTransfer?.store===this.name)await this.settleTransfer(jobId,pendingTransfer.recoveryTransfer);
   if(await this.archive?.getRecovery?.(jobId)){
    const saved=await Promise.all(packets.map(async ({chunk})=>{
     const row=await this.archive.read('recoveryAudio',[jobId,chunk.packetSequence]);
     return row?{...row.metadata,pcm:await this.archive.decodePacket(row)}:null;
    }));
    if(packets.every((packet,index)=>match(saved[index],packet)))return{newBytes:0,existingBytes:total};
    throw failure('Restaure o áudio arquivado em Opções antes de recuperar os pacotes pendentes.','RECOVERY_ARCHIVED');
   }
   return this.transaction(['jobs','audio'],(tx,done,fail)=>{
    const jobs=tx.objectStore('jobs'),audio=tx.objectStore('audio');
    const all=jobs.getAll(),previousPackets=packets.map(packet=>audio.get([jobId,packet.chunk.packetSequence]));
    let remaining=previousPackets.length+1;
    const reconcile=()=>{
     if(--remaining)return;
     let job=all.result.find(row=>row.jobId===jobId);
     const budget=all.result.find(row=>row.jobId==='__budget')||{jobId:'__budget',bytes:0};
     if(!job&&all.result.filter(row=>row.jobId!=='__budget').length>=this.maxActiveJobs){
      return fail(failure('Limite de recuperações ativas atingido.','RECOVERY_LIMIT'));
     }
     const missing=[];
     let newBytes=0;
     for(let i=0;i<packets.length;i++){
      const record=previousPackets[i].result,packet=packets[i];
      if(record&&!match(record,packet))return fail(failure('O pacote retido tem dados diferentes para a mesma identidade.','RECOVERY_CONFLICT'));
      if(!record){missing.push(packet);newBytes+=packet.pcm.length;}
     }
     if(newBytes===0)return done({newBytes:0,existingBytes:total});
     if((job?.bytes||0)+newBytes>this.maxJobBytes||budget.bytes+newBytes>this.maxTotalBytes){
      return fail(failure('Sem espaço no RecoveryStore; os pacotes continuam sob responsabilidade da captura.','RECOVERY_LIMIT'));
     }
     job??={jobId,createdAt:Date.now(),state:'incomplete',bytes:0,packets:0,blocks:0,unresolved:0,pinned:false,settings:{}};
     // A fila de origem parou. Uma entrega tardia não pode enviar áudio salvo somente para recuperação.
     if(job.state==='recording')job.state='incomplete';
     for(const {pcm,chunk} of missing)audio.add({jobId,packetSequence:chunk.packetSequence,sequence:chunk.sequence,
      startMs:chunk.startMs,endMs:chunk.endMs,overlapMs:chunk.overlapMs,pcm:pcm.slice().buffer});
     job.bytes+=newBytes;job.packets+=missing.length;job.version=(job.version||0)+1;budget.bytes+=newBytes;
     jobs.put(job);jobs.put(budget);done({newBytes,existingBytes:total-newBytes});
    };
    all.onsuccess=reconcile;
    for(const request of previousPackets)request.onsuccess=reconcile;
   });
  });
 }

 update(jobId,patch){return this.transaction(['jobs'],(tx,done)=>{const store=tx.objectStore('jobs'),r=store.get(jobId);r.onsuccess=()=>{if(!r.result)return;const job=r.result;for(const key of ['state','blocks','unresolved','transcribed','coverageContiguous','coverageUnknown','noSpeech','ambiguous','unresolvedSequences','recoveredSequences','confirmedText','unresolvedResults','transcriptionOutcome','completionStatus','coverageStatus','pcmIntegrityStatus','audioLossStatus','arbitration','arbitrationTotals'])if(patch[key]!==undefined)job[key]=patch[key];job.version=(job.version||0)+1;store.put(job);done(job);};});}
 async list(){const transaction=await this.begin('jobs',"readonly");return new Promise((resolve,reject)=>{const tx=transaction,r=tx.objectStore('jobs').getAll();r.onsuccess=()=>resolve(r.result.filter(j=>j.jobId!=='__budget'));r.onerror=()=>reject(storageFailure(r.error,'Falha ao ler recuperações STT.'));});}
 pin(jobId,pinned){return this.transaction(['jobs'],(tx,done)=>{const store=tx.objectStore('jobs'),request=store.get(jobId);request.onsuccess=()=>{if(!request.result)return done(false);const job=request.result;job.pinned=pinned===true;job.version=(job.version||0)+1;store.put(job);done(true);};});}
 async packets(jobId,sequence){const transaction=await this.begin('audio',"readonly");return new Promise((resolve,reject)=>{const r=transaction.objectStore('audio').index('jobId').getAll(jobId);r.onsuccess=()=>resolve(r.result.filter(p=>sequence===undefined||p.sequence===sequence).sort((a,b)=>a.packetSequence-b.packetSequence));r.onerror=()=>reject(storageFailure(r.error,'Falha ao ler PCM STT retido.'));});}
 async replayBlock(jobId,sequence){
  if(!Number.isSafeInteger(sequence)||sequence<1)throw failure('Bloco inválido.','REQUEST');
  return this.recoveryLock(jobId,async()=>{
   const active=(await this.list()).find(row=>row.jobId===jobId);
   const original=active||await this.archive?.getRecovery(jobId);
   if(!original||original.state==='recording'||!(original.unresolvedSequences||[]).includes(sequence))
    throw failure('Selecione um bloco não resolvido de um ditado encerrado.','REQUEST');
   const packets=active?await this.packets(jobId,sequence):await this.archive.packets(jobId,sequence);
   let bytes=0;
   for(let i=0;i<packets.length;i++){
    const packet=packets[i];
    if(packet.jobId!==jobId||packet.sequence!==sequence||!packet.pcm.byteLength||packet.pcm.byteLength%2||
       i&&packet.packetSequence!==packets[i-1].packetSequence+1)
     throw failure('O PCM do bloco tem uma lacuna ou identidade incompatível.','RECOVERY_STORAGE');
    bytes+=packet.pcm.byteLength;
   }
   if(!bytes||bytes>CONFIG.maxQueuedBytes)throw failure('PCM do bloco ausente ou acima do limite para nova tentativa.','RECOVERY_LIMIT');
   return {packets,bytes};
  });
 }
 async wave(jobId,sequence){const packets=await this.packets(jobId,sequence),size=packets.reduce((sum,p)=>sum+p.pcm.byteLength,0);if(!size)throw failure('Nenhum PCM retido para este ditado/bloco.','REQUEST');const header=new ArrayBuffer(44),v=new DataView(header),ascii=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};ascii(0,'RIFF');v.setUint32(4,36+size,true);ascii(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ascii(36,'data');v.setUint32(40,size,true);return{blob:new Blob([header,...packets.map(p=>p.pcm)],{type:'audio/wav'}),bytes:size,packets:packets.length,silencesCompacted:true};}
 async download(jobId,sequence){const{blob,...metadata}=await this.wave(jobId,sequence),url=URL.createObjectURL(blob);try{const a=document.createElement('a');a.href=url;a.download='stt-'+jobId+(sequence===undefined?'':'-bloco-'+sequence)+'.wav';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}return metadata;}
 async archivedWave(jobId){const packets=await this.archive?.packets(jobId);if(!packets?.length)throw failure('Nenhum áudio arquivado para este ditado.','REQUEST');const size=packets.reduce((sum,p)=>sum+p.pcm.byteLength,0),header=new ArrayBuffer(44),view=new DataView(header),ascii=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};ascii(0,'RIFF');view.setUint32(4,36+size,true);ascii(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);ascii(36,'data');view.setUint32(40,size,true);return{blob:new Blob([header,...packets.map(packet=>packet.pcm)],{type:'audio/wav'}),bytes:size,packets:packets.length};}
 restoreArchived(jobId){return this.recoveryLock(jobId,()=>this.restoreArchivedLocked(jobId));}
 async restoreArchivedLocked(jobId){const archived=await this.archive?.getRecovery?.(jobId);if(!archived)throw failure('Recuperação arquivada não encontrada.','REQUEST');if(archived.recoveryTransfer)throw failure('Transferência de áudio pendente; reconcilie antes de restaurar.','RECOVERY_BUSY');const packets=await this.archive.packets(jobId),size=packets.reduce((sum,p)=>sum+p.pcm.byteLength,0);if(size>this.maxJobBytes)throw failure('Esta recuperação excede o limite ativo por ditado. O original arquivado foi preservado.','RECOVERY_LIMIT');await this.ensureRecoverySlot();await this.ensureAudioRoom(size,null);const{archivedAt,...job}=archived;await this.transaction(['jobs','audio'],(tx,done,fail)=>{const jobs=tx.objectStore('jobs'),current=jobs.get(jobId);current.onsuccess=()=>{if(current.result)return fail(failure('Recuperação já existe na área ativa.','REQUEST'));const all=jobs.getAll();all.onsuccess=()=>{if(all.result.filter(item=>item.jobId!=='__budget').length>=this.maxActiveJobs)return fail(failure('Não há vaga ativa para restaurar a recuperação.','RECOVERY_LIMIT'));const budgetRequest=jobs.get('__budget');budgetRequest.onsuccess=()=>{const budget=budgetRequest.result||{jobId:'__budget',bytes:0};if(budget.bytes+size>this.maxTotalBytes)return fail(failure('Não há espaço ativo suficiente para restaurar a recuperação.','RECOVERY_LIMIT'));for(const packet of packets){const{pcm,...metadata}=packet;tx.objectStore('audio').add({...metadata,jobId,pcm:pcm.slice().buffer});}job.bytes=size;job.packets=packets.length;jobs.put(job);budget.bytes+=size;jobs.put(budget);done({jobId,bytes:size,packets:packets.length});};};};});await this.archive.removeRecovery(jobId);return{...job,archivedAt:undefined};}
 remove(jobId,{force=false,expected}={}){return this.transaction(['jobs','audio'],(tx,done,fail)=>{const jobs=tx.objectStore('jobs'),r=jobs.get(jobId);r.onsuccess=()=>{const job=r.result;if(!job)return;if(expected&&(job.pinned||job.state!==expected.state||job.createdAt!==expected.createdAt||job.version!==expected.version||job.bytes!==expected.bytes)){done({removed:false});return;}if(job.state==='recording'&&!force)return fail(failure('Pare o ditado antes de remover seu áudio de recuperação.','REQUEST'));const b=jobs.get('__budget');b.onsuccess=()=>{const budget=b.result||{jobId:'__budget',bytes:0};budget.bytes=Math.max(0,budget.bytes-job.bytes);jobs.put(budget);jobs.delete(jobId);const cursor=tx.objectStore('audio').index('jobId').openCursor(jobId);cursor.onsuccess=()=>{const row=cursor.result;if(row){row.delete();row.continue();}};done({removed:true,bytes:job.bytes});};};});}
}
// Entrada é um fluxo da sessão. Não há ID obrigatório de bloco na transcrição Gemini.
// Nunca se aguarda texto para encaminhar áudio, nem se atribui resposta tardia ao próximo bloco.
class DictationTransport{
 constructor({jobId,sendAudio,endAudio,retain=async()=>{},onPartial=()=>{},onChunk=()=>{},onWarning=()=>{},onFailure=()=>{},onDiagnostic=()=>{},verbatim=false,smart=false,requiresIdle=false,timeoutMs=15000,config={},now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){Object.assign(this,{jobId,sendAudio,endAudio,retain,onPartial,onChunk,onWarning,onFailure,onDiagnostic,verbatim,requiresIdle,timeoutMs,now});this.smart=smart?new SmartTranscription():null;this.config={...CONFIG,...config};this.setTimer=setTimer.bind(globalThis);this.clearTimer=clearTimer.bind(globalThis);this.blocks=new Map();this.timeline=[];this.offsetKeys=new Map();this.unfinishedActivities=new Set();this.activities=new Map();this.pendingBytes=0;this.pendingPackets=0;this.packetSequence=0;this.next=1;this.work=Promise.resolve();this.cancelled=false;this.stopping=false;this.revision=0;this.ambiguous=false;}
 diagnostic(stage,c,extra={}){this.onDiagnostic({stage,sequence:c?.sequence,chunkId:c?.chunkId,startMs:c?.startMs,endMs:c?.endMs,durationMs:c?c.endMs-c.startMs:undefined,overlapMs:c?.overlapMs,pendingBytes:this.pendingBytes,pendingChunks:this.pendingPackets,...extra});}
 snapshot(){
  // Um evento sem offset mantém sua posição de chegada; os slots conhecidos são ordenados dentro de cada sessão.
  const epochs=new Map();
  for(const item of this.timeline){
   if(!epochs.has(item.epoch))epochs.set(item.epoch,[]);
   epochs.get(item.epoch).push(item);
  }
  const ordered=[...epochs.values()].flatMap(orderPositioned);
  const text=this.smart?this.smart.text:ordered.reduce((previous,item,index)=>
   this.verbatim||ordered[index-1]?.finished||/[.!?…]$/.test(previous)?joinTranscript(previous,item.text):previous+item.text,'');
  const unresolved=[...this.blocks.values()].filter(c=>c.state==='unresolved').length;
  const coverageUnknown=[...this.blocks.values()].some(c=>c.state==='coverage-unknown'||c.state==='unresolved'||c.state==='no-speech')||this.ambiguous;
  return{text,confirmedText:text,explicitEmpty:!!this.smart?.hasFinal&&!text,partialText:this.interim||'',incomplete:unresolved>0||!!this.interim||this.ambiguous&&!this.operationalComplete,unresolved,ambiguous:this.ambiguous,
   completionStatus:this.finished?'OPERATIONAL_COMPLETE':this.stopping?'FINALIZING':'IN_PROGRESS',coverageStatus:coverageUnknown?'UNKNOWN':this.stats.transcribed?'CONTIGUOUS_OFFSETS':'UNKNOWN',
   pcmIntegrityStatus:'UNKNOWN',audioLossStatus:'NOT_DEMONSTRATED'};
 }
 resumeEpoch(){this.connectionEpoch=(this.connectionEpoch||0)+1;this.unfinishedActivities.clear();this.lastFinishedActivity=null;}
 recoveryText(){const {text,partialText}=this.snapshot();return{confirmedText:text,unresolvedResults:partialText?[{partialText}]:[]};}
 get idle(){return!this.openBlock&&!this.pendingPackets;}
 get stats(){const all=[...this.blocks.values()];return{blocks:all.length,unresolved:all.filter(c=>c.state==='unresolved').length,transcribed:all.filter(c=>c.state==='transcribed').length,coverageUnknown:all.filter(c=>c.state==='coverage-unknown').length,noSpeech:all.filter(c=>c.state==='no-speech').length,ambiguous:this.ambiguous};}
 submitAudioChunk(packet){
  if(this.cancelled||this.stopping)return Promise.reject(failure('Tarefa STT encerrada.','CANCELLED'));
  try{
   if(packet.activityEndOnly){if(packet.packetSequence!==this.packetSequence+1||packet.pcm.length)throw failure('Fim de atividade STT fora de ordem.');this.packetSequence=packet.packetSequence;const work=this.work.then(async()=>{if(this.cancelled)return;const activity=this.openBlock?.activity;if(activity!==undefined){await this.endAudio();this.openBlock=null;this.closeActivity(activity);}});this.work=work.catch(error=>this.fail(error));return work;}
   const{pcm,chunk:c,endOnly=false}=packet;
   if(!c||c.jobId!==this.jobId||c.chunkId!==this.jobId+':'+c.sequence||!Number.isSafeInteger(c.sequence)||c.sequence<1||c.packetSequence!==this.packetSequence+1||c.status!==(endOnly?'closed':'streaming')||![c.startMs,c.endMs,c.overlapMs].every(n=>Number.isFinite(n)&&n>=0)||c.endMs<c.startMs||!(pcm instanceof Uint8Array)||pcm.byteLength%2||(!endOnly&&!pcm.length)||(endOnly&&pcm.length))throw failure('Identidade/ordem do bloco STT inválida.');
   let block=this.blocks.get(c.sequence);
   if(!block){if(c.sequence!==this.next||this.blocks.size>=10000)throw failure('Sequência/limite de blocos STT inválido.','BACKPRESSURE');this.next++;block={...c,state:'pending',hasText:false};this.blocks.set(c.sequence,block);}
   if(block.closed||block.startMs!==c.startMs||block.overlapMs!==c.overlapMs||c.endMs<block.endMs)throw failure('Fronteira STT inválida.');
   if(this.pendingBytes+pcm.length>this.config.maxQueuedBytes||this.pendingPackets>=this.config.maxPendingPackets)throw failure('Fila de envio STT congestionada; áudio anterior retido para recuperação.','BACKPRESSURE');
   if(endOnly&&!['silence','maximum','manual','finalization'].includes(c.cutReason))throw failure('Motivo de corte STT inválido.');
   Object.assign(block,{endMs:c.endMs,...(endOnly?{closed:true,cutReason:c.cutReason}:{})});this.packetSequence=c.packetSequence;this.pendingBytes+=pcm.length;this.pendingPackets++;
   const work=this.work.then(async()=>{
    if(this.cancelled)return;
    if(pcm.length){
     await this.retain(packet);if(this.cancelled)return;
     block.hasSignal=block.hasSignal||pcm.some(byte=>byte!==0);block.sentAt??=this.now();
     if(!this.openBlock){this.activitySequence=(this.activitySequence||0)+1;this.activities.set(this.activitySequence,{startByte:this.streamBytes||0,bytes:0,ranges:[]});}
     block.activity=this.activitySequence;this.unfinishedActivities.add(block.activity);this.openBlock=block;
     const wireActivity=await this.sendAudio(pcm),activity=this.activities.get(block.activity);
     this.unfinishedActivities.add(block.activity);activity.wire=wireActivity;activity.bytes+=pcm.length;this.streamBytes=(this.streamBytes||0)+pcm.length;
    }
    else{
     block.closedAt=this.now();
     // Máximo é apenas fronteira local. Fala contínua não reinicia a atividade remota.
     if(block.cutReason!=='maximum'){this.openBlock=null;await this.endAudio();if(!this.cancelled)this.closeActivity(block.activity);}
     if(this.cancelled)return;this.diagnostic('chunk-queued',block,{cutReason:block.cutReason});
    }
   }).finally(()=>{this.pendingBytes-=pcm.length;this.pendingPackets--;});
   this.work=work.catch(error=>this.fail(error));return work;
  }catch(error){this.fail(error);return Promise.reject(error);}
 }
 closeActivity(activity){
  const state=this.activities.get(activity);if(!state)return;
  state.closed=true;
  for(const c of this.blocks.values())if(c.activity===activity&&c.state==='pending'){
   c.closedAt=this.now();
   if(!c.hasSignal){c.state='no-speech';this.diagnostic('chunk-no-speech',c,{outcome:'NO_SPEECH'});}
   else c.deadline=this.setTimer(()=>this.unresolved(c),this.timeoutMs);
  }
 }
 unresolved(c){if(this.cancelled||c.state!=='pending')return;c.state='unresolved';this.clearTimer(c.deadline);this.diagnostic('chunk-unresolved',c,{outcome:'NO_TRANSCRIPTION'});this.onWarning({code:'NO_TRANSCRIPTION',sequence:c.sequence,...this.snapshot()});}
 receive(sc,wire){
  if(this.cancelled||this.finished)return;
  if(sc.interactionStatus)this.interactionStatus=sc.interactionStatus;
  if(this.smart){
   const changed=this.smart.update(sc);
   if(this.smart.length>1000000){this.fail(failure('Limite de texto STT atingido.','BACKPRESSURE'));return;}
   this.interim=this.smart.interim;
   if(sc.inputTranscription&&this.stopping&&wire?.afterAudioEnd!==false){
    this.finalAfterStop=true;
   }
   if(changed){this.onPartial(this.snapshot());if(sc.inputTranscription)this.onChunk({...this.snapshot(),resultSequence:++this.revision});}
   this.observeTerminal(sc,wire,changed&&!!sc.inputTranscription);
   this.maybeFinish();
   return;
  }
  const input=sc.inputTranscription;
  const interim=sc.interimInputTranscription;
  let freshFinal=false;
  if(typeof interim?.text==='string'){this.interim=interim.text.slice(0,100000);this.interimEnd=transcriptOffset(interim.endOffset);this.supersededInterim=false;this.onPartial(this.snapshot());}
  if(input&&typeof input.text==='string'){
   if(input.text){
    const range=transcriptRange(input),epoch=this.connectionEpoch||0;
    const fits=range?[...this.activities.entries()].filter(([,candidate])=>range.start>=candidate.startByte/32000-1/32000&&range.end<=(candidate.startByte+candidate.bytes)/32000+1/32000):[];
    const id=fits.length===1?fits[0][0]:null,state=id===null?null:this.activities.get(id),sameActivity=!!state;
    const key=range?JSON.stringify([epoch,range.start,range.end]):null,entry=key?this.offsetKeys.get(key):null,text=input.text;
    const repeatedFinal=!!entry&&entry.text===text;
    const positionedRepeat=this.stopping&&sameActivity&&!entry&&!this.timeline.some(prior=>
     prior.epoch===epoch&&prior.text===text&&(prior.start==null||prior.end==null||prior.start<range.end&&range.start<prior.end));
    freshFinal=!repeatedFinal;
    if(!repeatedFinal){
     const currentLength=this.timeline.reduce((n,p)=>n+p.text.length,0),nextLength=currentLength-(entry?.text.length||0)+text.length;
     if(nextLength>1000000){this.fail(failure('Limite de texto STT atingido; texto confirmado e áudio local preservados.','BACKPRESSURE'));return;}
     if(entry){entry.text=text;entry.finished=this.verbatim||input.finished===true;entry.order=++this.revision;}
     else{
      const item={text,start:transcriptOffset(input.startOffset),end:transcriptOffset(input.endOffset),epoch,order:++this.revision,finished:this.verbatim||input.finished===true};
      this.timeline.push(item);
      if(key)this.offsetKeys.set(key,item);
     }
    }
    if(clearsInterim(input,this.interim,this.interimEnd)){this.interim='';this.interimEnd=null;}
    if(!sameActivity)this.ambiguous=true;
    if(range&&sameActivity){
     state.ranges.push(range);
     if(state.closed&&wire?.afterAudioEnd!==false&&(!state.postEnd||range.end>state.postEnd.end))state.postEnd=range;
    }
    if(this.stopping&&wire?.afterAudioEnd!==false&&!repeatedFinal){
     if(this.interim&&this.interimEnd==null&&!range&&!interim)this.supersededInterim=true;
     const seenBeforeStop=this.finalTextsBeforeStop?.has(text)===true;
     const afterStopTexts=this.finalTextsAfterStop??=new Set(),firstAfterStop=!afterStopTexts.has(text);
     afterStopTexts.add(text);
     if(positionedRepeat||!seenBeforeStop&&firstAfterStop)this.finalAfterStop=true;
    }else if(!this.stopping||wire?.afterAudioEnd===false)(this.finalTextsBeforeStop??=new Set()).add(text);
    this.diagnostic('input-transcription',undefined,{characters:input.text.length,ambiguous:this.ambiguous});this.onPartial(this.snapshot());this.onChunk({...this.snapshot(),resultSequence:this.revision});
   }
  }
  this.observeTerminal(sc,wire,freshFinal);
  if(this.canFinalizeUnknownCoverage(false))this.finalizeUnknownCoverage();
  for(const [id,state] of this.activities){
   if(!state.closed||this.interim||this.requiresIdle&&this.interactionStatus!=='IDLE'||
      !transcriptCovers(state.ranges,state.bytes,state.postEnd,state.startByte))continue;
   this.unfinishedActivities.delete(id);
   for(const c of this.blocks.values())if(c.activity===id&&(c.state==='pending'||c.state==='unresolved')){
    c.state='transcribed';this.clearTimer(c.deadline);const latencyMs=this.now()-c.closedAt;
    this.diagnostic('chunk-merge',c,{latencyMs});this.onChunk({...this.snapshot(),sequence:c.sequence,latencyMs});
   }
  }
  this.maybeFinish();
 }
 observeTerminal(sc,wire,freshFinal){
  if(!this.stopping||wire?.afterAudioEnd===false)return;
  const terminal=sc.turnComplete===true||sc.generationComplete===true||sc.interactionStatus==='IDLE';
  if(terminal&&(this.finalAfterStop||sc.generationComplete===true))this.sawTerminalAfterStop=true;
  if(!this.sawTerminalAfterStop||!this.finalAfterStop||!terminal&&!freshFinal&&!sc.interimInputTranscription)return;
  this.clearTimer(this.terminalDrain);
  if(this.requiresIdle&&this.interactionStatus!=='IDLE'||this.interim&&!this.supersededInterim)return;
  if(terminal&&freshFinal&&!this.interim){this.terminalWithFinalAfterStop=true;return;}
  this.terminalDrain=this.setTimer(()=>{
   if(this.cancelled||this.finished)return;
   if(this.supersededInterim){this.interim='';this.interimEnd=null;}
   this.terminalWithFinalAfterStop=true;
   this.maybeFinish();
  },TERMINAL_DRAIN_MS);
 }
 finish(){if(this.finishPromise)return this.finishPromise;this.stopping=true;this.finishPromise=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject;});this.finishPromise.catch(()=>{});if(this.cancelled){this.reject(failure('Ditado cancelado.','CANCELLED'));return this.finishPromise;}void this.work.then(async()=>{if(this.cancelled)return;if(this.openBlock){const activity=this.openBlock.activity;await this.endAudio();this.openBlock=null;this.closeActivity(activity);}if(this.cancelled)return;this.sendFinished=true;this.stopDeadline=this.setTimer(()=>{if(!this.finalizeUnknownCoverage(true))for(const c of this.blocks.values())if(c.state==='pending')this.unresolved(c);this.finishResult();},this.timeoutMs);this.maybeFinish();}).catch(error=>this.fail(error));return this.finishPromise;}
 canFinalizeUnknownCoverage(atDeadline=false){return this.stopping&&this.sendFinished&&!this.finished&&!this.cancelled&&this.finalAfterStop&&!this.interim&&
  (atDeadline||this.terminalWithFinalAfterStop)&&(!this.requiresIdle||this.interactionStatus==='IDLE'||atDeadline);}
 finalizeUnknownCoverage(atDeadline=false){
  if(!this.canFinalizeUnknownCoverage(atDeadline))return false;
  for(const c of this.blocks.values())if(c.state==='pending'||c.state==='unresolved'){
   this.clearTimer(c.deadline);c.state='coverage-unknown';
  }
  this.operationalComplete=true;return true;
 }
 maybeFinish(){if(!this.stopping||!this.sendFinished||this.cancelled)return;if(this.canFinalizeUnknownCoverage(false))this.finalizeUnknownCoverage();if(this.requiresIdle&&this.interactionStatus!=='IDLE'||[...this.blocks.values()].some(c=>c.state==='pending'||c.state==='unresolved'))return;this.finishResult();}
 finishResult(){if(this.cancelled||this.finished)return;this.finished=true;this.operationalComplete=true;for(const c of this.blocks.values())this.clearTimer(c.deadline);this.clearTimer(this.stopDeadline);this.clearTimer(this.terminalDrain);const result=this.snapshot();this.resolve?.({...result,...this.stats,outcome:result.incomplete?(result.text?'UNCERTAIN':'TIMEOUT'):result.coverageStatus==='UNKNOWN'?'FINAL_COVERAGE_UNKNOWN':'FINAL'});}
 fail(error){if(this.cancelled)return;this.diagnostic('error',this.openBlock,{outcome:'CONNECTION'});this.cancel(error);this.onFailure(error);}
 cancel(error=failure('Ditado cancelado.','CANCELLED')){if(this.cancelled)return;this.cancelled=true;for(const c of this.blocks.values())this.clearTimer(c.deadline);this.clearTimer(this.stopDeadline);this.clearTimer(this.terminalDrain);this.reject?.(error);}
}
// One Live session carries one local block. Its responses need no remote block ID.
// As confirmações do Transcribe são segmentos; interims são revisões da hipótese.
function transcriptOffset(value){
 return typeof value==='string'&&/^\d+(?:\.\d+)?s$/.test(value)?Number(value.slice(0,-1)):null;
}
function transcriptRange(input){
 const start=transcriptOffset(input?.startOffset),end=transcriptOffset(input?.endOffset);
 return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start,end}:null;
}
function transcriptCovers(ranges,bytes,postEnd,startByte=0){
 if(!bytes||!postEnd)return false;
 const first=startByte/32000,last=(startByte+bytes)/32000,epsilon=1/32000;
 if(Math.abs(postEnd.end-last)>epsilon)return false;
 let covered=first;
 for(const range of [...ranges].sort((a,b)=>a.start-b.start)){
  const start=Math.max(first,range.start),end=Math.min(last,range.end);
  if(start>covered+epsilon||range.end>last+epsilon)return false;
  covered=Math.max(covered,end);
 }
 return covered>=last-epsilon;
}
function clearsInterim(input,interim,interimEnd){
 if(!interim)return true;
 const end=transcriptOffset(input.endOffset);
 if(end!==null&&interimEnd!==null)return end>=interimEnd;
 return !!input.text?.trim().startsWith(interim.trim());
}
class VerbatimTranscription{
 constructor(){this.segments=[];this.offsets=new Map();this.interim='';this.interimEnd=null;this.finalEnd=null;this.length=0;}
 update(content){
  const final=content.inputTranscription;
  const value=typeof final?.text==='string'?final.text:'';
  if(final){
   const start=transcriptOffset(final.startOffset),end=transcriptOffset(final.endOffset);
   const key=start!==null&&end!==null&&end>start?JSON.stringify([start,end]):null;
   const previous=key?this.offsets.get(key):null;
   if(previous?.text===value)return false;
   if(value){
    if(previous){this.length-=previous.text.length+1;previous.text=value;this.length+=value.length+1;}
    else{const segment={start,end,text:value};this.segments.push(segment);if(key)this.offsets.set(key,segment);this.length+=value.length+1;}
   }
   if(end!==null)this.finalEnd=Math.max(this.finalEnd??0,end);
   if(clearsInterim(final,this.interim,this.interimEnd)){
    this.interim='';this.interimEnd=null;
   }
   return true;
  }
  const interim=content.interimInputTranscription;
  if(typeof interim?.text!=='string')return false;
  const start=transcriptOffset(interim.startOffset),end=transcriptOffset(interim.endOffset);
  if(start!==null&&this.finalEnd!==null&&start<this.finalEnd&&end!==null&&end<=this.finalEnd)return false;
  if(end!==null&&this.interimEnd!==null&&end<this.interimEnd)return false;
  if(interim.text===this.interim&&end===this.interimEnd)return false;
  this.interim=interim.text.slice(0,100000);this.interimEnd=end;
  return true;
 }
 get text(){return orderPositioned(this.segments).reduce((text,segment)=>joinTranscript(text,segment.text),'');}
 covers(bytes,postEnd,startByte=0){return transcriptCovers(this.segments.filter(segment=>segment.start!==null&&segment.end>segment.start),bytes,postEnd,startByte);}
}
class SmartTranscription{
 constructor(){this.text='';this.interim='';this.hasFinal=false;this.interimEnd=null;this.finalEnd=null;}
 update(content){
  if(content.inputTranscription){
   const text=typeof content.inputTranscription.text==='string'?content.inputTranscription.text:'';
   const changed=!this.hasFinal||text!==this.text||!!this.interim;
   this.text=text;this.interim='';this.hasFinal=true;
   return changed;
  }
  const text=content.interimInputTranscription?.text;
  if(typeof text!=='string'||text===this.interim)return false;
  this.interim=text.slice(0,100000);
  return true;
 }
 get length(){return this.text.length;}
 covers(){return false;}
}
const ARBITRATION_WAIT_MS=1200;
const TERMINAL_DRAIN_MS=650;
const ARBITRATION_HISTORY_LIMIT=128;
class DistributedDictation {
 constructor({jobId,retain,openLane,budget={take:()=>true,release:()=>{}},copies=2,
   onPartial=()=>{},onChunk=()=>{},onWarning=()=>{},onFailure=()=>{},config={},traceText=value=>value,
   setTimer=setTimeout,clearTimer=clearTimeout,now=Date.now,wireBurstPackets=8,wireCloseDrainMs=3000,reviewBlock}){
  Object.assign(this,{jobId,retain,openLane,budget,copies,onPartial,onChunk,onWarning,onFailure,now,wireBurstPackets,wireCloseDrainMs,traceText,reviewBlock});
  this.setTimer=setTimer.bind(globalThis);
  this.clearTimer=clearTimer.bind(globalThis);
  this.config={...CONFIG,...config};
  this.work=Promise.resolve();
  this.blocks=new Map();
  this.counts={blocks:0,unresolved:0,transcribed:0,noSpeech:0,coverageContiguous:0,coverageUnknown:0};
  this.gaps=[];
  this.unresolvedResults=[];
  this.arbitration=[];
  this.arbitrationTotals={requested:0,admitted:0,fed:0,conclusive:0,divergent:0,failed:0,degradedBlocks:0,divergentBlocks:0};
  this.provisionalCharacters=0;
  this.packetSequence=0;
  this.nextPublish=1;
  this.textBoundaries=[];
  this.joinOffsets=[];
  this.contextualDiscards=[];
  this.recoveredSequences=[];
  this.queuedPackets=0;
  this.queuedBytes=0;
  this.bufferedBytes=0;
  this.bufferedPackets=0;
  this.wireMetrics={peakWirePackets:0,peakWirePcmBytes:0,wireCopyBytes:0,maxWireQueueWaitMs:0};
  this.pendingBlocks=0;
  this.revision=0;
  this.text='';
  this.reviewContext='';
  this.partial='';
  this.projected=null;
  this.tail=new Uint8Array();
 }
 wireSnapshot(){return {...this.wireMetrics,pendingWirePackets:this.bufferedPackets,pendingWireBytes:this.bufferedBytes};}
 get stats(){return {...this.counts,arbitration:[...this.arbitration],arbitrationTotals:{...this.arbitrationTotals},unresolvedSequences:[...this.gaps].sort((a,b)=>a-b),recoveredSequences:[...this.recoveredSequences]};}
 recoveryText(){
  if(this.cancelledText)return this.cancelledText;
  const pending=[];
  let remaining=1000000-this.provisionalCharacters;
  for(const block of this.blocks.values()){
   const lane=this.bestAvailable(block);
   const text=(block.settled?block.text:lane?.text||'').slice(0,remaining);remaining-=text.length;
   const partialText=(block.settled?'':lane?.interim||'').slice(0,remaining);remaining-=partialText.length;
   if(text||partialText)pending.push({sequence:block.sequence,text,partialText});
  }
  return {confirmedText:this.text,unresolvedResults:[...this.unresolvedResults,...pending].sort((a,b)=>a.sequence-b.sequence)};
 }
 snapshot(partialText=''){
  const reasons=this.unresolvedResults.map(result=>result.outcome);
  const coverageUnknown=this.counts.coverageUnknown>0||this.counts.unresolved>0||this.counts.noSpeech>0;
  const coverageStatus=coverageUnknown?'UNKNOWN':this.counts.coverageContiguous>0?'CONTIGUOUS_OFFSETS':'UNKNOWN';
  const outcome=reasons.includes('TRANSPORT_ERROR')?'TRANSPORT_ERROR':reasons.includes('TIMEOUT')?'TIMEOUT':
   reasons.length&&reasons.every(reason=>reason==='REMOTE_EMPTY')?'REMOTE_EMPTY':reasons.length?'UNCERTAIN':this.counts.coverageUnknown?'FINAL_COVERAGE_UNKNOWN':'FINAL';
  return {text:this.text,confirmedText:this.text,explicitEmpty:this.counts.transcribed>0&&!this.counts.unresolved&&this.smartEmpty&&!this.text,partialText,joinOffsets:[...this.joinOffsets],textBoundaries:this.textBoundaries.map(boundary=>[...boundary]),incomplete:this.counts.unresolved>0,
   completionStatus:this.inputClosed&&!this.blocks.size?'OPERATIONAL_COMPLETE':this.stopping?'FINALIZING':'IN_PROGRESS',coverageStatus,
   pcmIntegrityStatus:'UNKNOWN',audioLossStatus:'NOT_DEMONSTRATED',outcome,...this.stats};
 }
 submitAudioChunk(packet){
  if(this.stopping||this.cancelled)return Promise.reject(failure('Tarefa STT encerrada.','CANCELLED'));
  const bytes=packet.pcm?.byteLength||0;
  if(this.queuedPackets>=this.config.maxPendingPackets||this.queuedBytes+bytes>this.config.maxQueuedBytes){
   const error=failure('Fila de persistência STT excedida; áudio anterior preservado.','BACKPRESSURE');
   this.fail(error);
   return Promise.reject(error);
  }
  this.diagnosticPersist??=globalThis.FalaDiagnostics?.queue('persist-send',this.jobId);
  const diagnostic=this.diagnosticPersist?.enter({bytes,packetSequence:packet.chunk?.packetSequence??packet.packetSequence,sequence:packet.chunk?.sequence});
  this.queuedPackets++;
  this.queuedBytes+=bytes;
  const work=this.work.then(()=>{this.diagnosticPersist?.begin(diagnostic);return this.accept(packet);}).finally(()=>{
   this.diagnosticPersist?.leave(diagnostic);
   this.queuedPackets--;
   this.queuedBytes-=bytes;
  });
  this.work=work.catch(error=>this.fail(error));
  return work;
 }
 async accept(packet){
  if(this.cancelled)return;
  const {pcm,chunk,endOnly=false,activityEndOnly=false}=packet;
  if(!(pcm instanceof Uint8Array)||pcm.byteLength%2||(chunk?.packetSequence??packet.packetSequence)!==this.packetSequence+1){
   throw failure('PCM ou ordem de pacote STT inválida.');
  }
  this.packetSequence++;
  if(activityEndOnly){
   if(pcm.length||chunk||this.current)throw failure('Fim de atividade STT inválido.');
   this.tail=new Uint8Array();
   return;
  }
  if(!chunk||chunk.jobId!==this.jobId||chunk.chunkId!==this.jobId+':'+chunk.sequence||
     !Number.isSafeInteger(chunk.sequence)||chunk.status!==(endOnly?'closed':'streaming')||
     ![chunk.startMs,chunk.endMs,chunk.overlapMs].every(n=>Number.isFinite(n)&&n>=0)||
     chunk.endMs<chunk.startMs||(endOnly?pcm.length||!['silence','maximum','manual','finalization'].includes(chunk.cutReason):!pcm.length)){
   throw failure('Identidade ou fronteira do bloco STT inválida.');
  }
  const previous=this.current;
  if(previous?(chunk.sequence!==previous.sequence||chunk.startMs!==previous.startMs||
     chunk.overlapMs!==previous.sourceOverlapMs||chunk.endMs<previous.endMs):
     (endOnly||chunk.sequence!==this.counts.blocks+1||this.counts.blocks>=10000)){
   throw failure('Sequência de blocos STT inválida.');
  }
  if(endOnly){
   this.close(previous,chunk.cutReason);
   return;
  }
  // Setup can run while the journal commits. No lane receives audio before that commit.
  const block=previous||this.createBlock(chunk,pcm);
  await this.retain(packet);
  if(this.cancelled)return;
  block.endMs=chunk.endMs;
  block.sourceBytes=(block.sourceBytes||0)+pcm.length;
  // O primeiro pacote pode ser só pre-roll; a fala nova chega nos seguintes.
  if(chunk.speechAfterOverlap===true)block.speechAfterOverlap=true;
  const keep=Math.round(this.config.overlapMs*32);
  if(keep){
   const suffix=pcm.subarray(Math.max(0,pcm.length-keep));
   const prefix=this.tail.subarray(Math.max(0,this.tail.length-(keep-suffix.length)));
   this.tail=new Uint8Array(prefix.length+suffix.length);
   this.tail.set(prefix);
   this.tail.set(suffix,prefix.length);
  }
  this.enqueue(block,pcm,chunk.speechAfterOverlap!==false,chunk.packetSequence);
 }
 createBlock(chunk,pcm){
  const context=chunk.startMs===this.previousEnd&&chunk.overlapMs===0?this.tail:new Uint8Array();
  const declaredPrefix=Math.round(chunk.overlapMs*32);
  const observedPrefix=declaredPrefix>0&&this.previousEnd!==undefined&&chunk.speechAfterOverlap===false&&
   declaredPrefix<=this.tail.length&&declaredPrefix<=pcm.length&&
   this.tail.subarray(this.tail.length-declaredPrefix).every((byte,index)=>byte===pcm[index]);
  this.tail=new Uint8Array();
  const block={sequence:chunk.sequence,startMs:chunk.startMs,endMs:chunk.endMs,
   contextBytes:context.byteLength||(observedPrefix?declaredPrefix:0),copiedContextBytes:context.byteLength,sourceOverlapMs:chunk.overlapMs,overlapMs:chunk.overlapMs+context.length/32,speechAfterOverlap:chunk.speechAfterOverlap,
   lanes:[],packets:[],offset:0,admitted:0};
  this.diagnosticBlocks??=globalThis.FalaDiagnostics?.queue('block-admission',this.jobId);
  block.diagnostic=this.diagnosticBlocks?.enter({sequence:block.sequence,overlapMs:block.overlapMs});
  this.blocks.set(block.sequence,block);
  this.current=block;
  this.counts.blocks++;
  this.admitWaiting();
  if(context.length)this.enqueue(block,context);
  return block;
 }
 admitWaiting(){
  if(this.cancelled)return;
  for(const block of this.blocks.values()){
   if(this.pendingBlocks>=this.config.maxQueuedChunks)break;
   if(block.processing||block.settled)continue;
   this.diagnosticBlocks?.begin(block.diagnostic);
   block.processing=true;
   this.pendingBlocks++;
   const accounts=new Set();
   for(let copy=1;copy<=this.copies;copy++){
    const lane={copy,cursor:block.offset,text:'',interim:'',controller:new AbortController()};
    block.lanes.push(lane);
    void this.connect(block,lane,accounts);
   }
  }
 }

 async connect(block,lane,accounts){
  const diagnostic=globalThis.FalaDiagnostics?.start('stt','lane-open',this.jobId,{sequence:block.sequence,copy:lane.copy});let diagnosticCode;
  try{
   const session=await this.openLane({
    sequence:block.sequence,copy:lane.copy,accounts,signal:lane.controller.signal,
    receive:(content,afterAudioEnd,afterNewSpeech,wire)=>this.receive(block,lane,content,afterAudioEnd,afterNewSpeech,wire),
    fail:error=>this.endLane(block,lane,error)
   });
   if(lane.done){session.close();return;}
   lane.session=session;
   block.admitted++;
   this.flushLane(block,lane);
  }catch(error){diagnosticCode=error.code||'CONNECTION';this.endLane(block,lane,error);}finally{globalThis.FalaDiagnostics?.finish(diagnostic,{},diagnosticCode);}
 }
 enqueue(block,pcm,hasNewSpeech=false,packetSequence){
  if(block.settled||block.lanes.length&&block.lanes.every(lane=>lane.done))return;
  const reserve=()=>this.bufferedPackets<this.config.maxPendingPackets&&
   this.bufferedBytes+pcm.length<=this.config.maxQueuedBytes&&this.budget.take(pcm.length);
  if(!reserve()){
   const error=failure('Fila local de WebSocket STT cheia; PCM retido para recuperação.','BACKPRESSURE');
   if(!block.processing)throw error;
   // A réplica que ainda possui pacotes antigos cede espaço à saudável. Não pule o FIFO.
   const tail=block.offset+block.packets.length;
   for(const lane of block.lanes)if(!lane.done&&(!lane.session||lane.cursor<tail))this.endLane(block,lane,error);
   if(block.settled||block.lanes.every(lane=>lane.done))return;
   if(!reserve()){
    for(const lane of block.lanes)if(!lane.done)this.endLane(block,lane,error);
    return;
   }
  }
  this.bufferedBytes+=pcm.length;
  this.bufferedPackets++;
  this.wireMetrics.peakWirePackets=Math.max(this.wireMetrics.peakWirePackets,this.bufferedPackets);
  this.wireMetrics.peakWirePcmBytes=Math.max(this.wireMetrics.peakWirePcmBytes,this.bufferedBytes);
  this.diagnosticSend??=globalThis.FalaDiagnostics?.queue('gemini-send',this.jobId);
  block.packets.push({pcm,hasNewSpeech,packetSequence,queuedAt:this.now(),
   diagnostic:this.diagnosticSend?.enter({sequence:block.sequence,packetSequence,bytes:pcm.length})});
  for(const lane of block.lanes)this.flushLane(block,lane);
  this.trim(block);
 }
 send(block,lane,{pcm,hasNewSpeech,diagnostic,packetSequence,queuedAt}){
  this.diagnosticSend?.begin(diagnostic);
  lane.session.send(pcm,hasNewSpeech,packetSequence);
  lane.sentBytes=(lane.sentBytes||0)+pcm.length;
  if(hasNewSpeech)lane.sentNewSpeech=true;
  this.wireMetrics.wireCopyBytes+=pcm.length;
  this.wireMetrics.maxWireQueueWaitMs=Math.max(this.wireMetrics.maxWireQueueWaitMs,this.now()-queuedAt);
  globalThis.FalaDiagnostics?.aggregate({component:'stt',category:'transport',stage:'chunk-send',jobId:this.jobId,chunkId:this.jobId+':'+block.sequence,details:{sequence:block.sequence,copy:lane.copy,packetSequence,bytes:pcm.length}});
 }
 flushLane(block,lane){
  if(lane.done||!lane.session||lane.ended)return;
  const writable=lane.session.writable;
  if(block.closed&&writable&&lane.drainDeadline===undefined){
   lane.drainDeadline=this.setTimer(()=>this.endLane(block,lane,failure('Prazo local de drenagem antes de encerrar o bloco STT esgotado.','WS_DRAIN_TIMEOUT')),this.wireCloseDrainMs);
  }
  if(lane.flushing)return;
  lane.flushing=true;
  const resume=()=>{lane.flushing=false;this.flushLane(block,lane);};
  const pauseFor=bytes=>{
   const pending=writable?.(bytes);
   if(!pending)return false;
   this.trim(block);
   void pending.then(resume,error=>this.endLane(block,lane,error));
   return true;
  };
  try{
   let burst=0;
   while(!lane.done&&lane.cursor<block.offset+block.packets.length){
    const packet=block.packets[lane.cursor-block.offset];
    if(pauseFor(packet.pcm.length))return;
    this.send(block,lane,packet);
    if(lane.done)return;
    lane.cursor++;
    if(writable&&++burst>=this.wireBurstPackets&&lane.cursor<block.offset+block.packets.length){
     this.trim(block);
     lane.yieldTimer=this.setTimer(resume,0);
     return;
    }
   }
   this.trim(block);
   if(lane.done||!block.closed){lane.flushing=false;return;}
   if(pauseFor(0))return;
   this.clearTimer(lane.drainDeadline);
   lane.ended=true;lane.flushing=false;
   this.watchLaneResponse(block,lane);
   lane.session.end();
  }catch(error){this.endLane(block,lane,error);}
 }
 watchLaneResponse(block,lane){
  this.clearTimer(lane.deadline);
  lane.responseExpired=false;
  const expire=()=>{
   if(lane.done||block.settled)return;
   lane.responseExpired=true;
   if(lane.terminalDrain!==undefined)return;
   this.endLane(block,lane,failure(lane.resultProgress?'Timeout sem progresso STT.':
    'Timeout aguardando o primeiro resultado STT.','CHUNK_TIMEOUT'));
  };
  lane.deadline=this.setTimer(()=>{
   const pending=lane.session.pendingResponses?.();
   if(!pending){expire();return;}
   lane.deadlineFrames=pending.through;
   const resume=()=>{
    if(lane.done||lane.deadlineFrames!==pending.through)return;
    lane.deadlineFrames=undefined;
    this.clearTimer(lane.decodeDrain);
    expire();
   };
   lane.decodeDrain=this.setTimer(resume,TERMINAL_DRAIN_MS);
   void pending.done.then(resume,resume);
  },lane.session.timeoutMs);
 }
 trim(block){
  if(!block.processing)return;
  const consumed=Math.min(block.offset+block.packets.length,...block.lanes.filter(lane=>!lane.done).map(lane=>lane.cursor));
  for(const {pcm,diagnostic} of block.packets.splice(0,consumed-block.offset)){
   this.diagnosticSend?.leave(diagnostic);
   this.bufferedBytes-=pcm.length;
   this.bufferedPackets--;
   this.budget.release(pcm.length);
  }
  block.offset=consumed;
 }
 receive(block,lane,content,afterAudioEnd,afterNewSpeech,wire){
  // Setup, pre-roll e overlap não contêm a primeira fala nova desta réplica.
  if(lane.done||!lane.session||!lane.sentNewSpeech||afterNewSpeech===false)return;
  if(lane.deadlineFrames!==undefined&&wire?.frameSequence>lane.deadlineFrames)return;
  const input=content.inputTranscription,interim=content.interimInputTranscription;
  if(content.interrupted)lane.interrupted=true;
  const traceUpdate=(input||interim)&&globalThis.DiagnosticsTraceHooks?.active(this.jobId);
  const previousText=traceUpdate?lane.text:undefined,previousInterim=traceUpdate?lane.interim:undefined;
  let previousSegment;
  if(traceUpdate&&input&&lane.transcription?.offsets){
   const start=transcriptOffset(input.startOffset),end=transcriptOffset(input.endOffset);
   if(start!==null&&end!==null&&end>start)previousSegment=lane.transcription.offsets.get(JSON.stringify([start,end]))?.text;
  }
  let freshFinal=!!input,updatedInterim=false;
  const unpositionedInterim=!!lane.interim&&(lane.transcription?.interimEnd??lane.interimEnd)==null;
  if(lane.session.verbatim||lane.session.smart){
   lane.transcription??=lane.session.smart?new SmartTranscription():new VerbatimTranscription();
   freshFinal=!!input&&lane.transcription.update({inputTranscription:input});
   updatedInterim=!!interim&&lane.transcription.update({interimInputTranscription:interim});
   if(lane.transcription.length>100000){
    this.endLane(block,lane,failure('Limite de texto do bloco STT.','BACKPRESSURE'));
    return;
   }
   lane.text=lane.transcription.text;
   lane.interim=lane.transcription.interim;
  }else{
   if(typeof input?.text==='string'&&input.text){
   if(lane.text.length+input.text.length>100000){
    this.endLane(block,lane,failure('Limite de texto do bloco STT.','BACKPRESSURE'));
    return;
   }
    lane.text+=input.text;
    if(clearsInterim(input,lane.interim,lane.interimEnd)){lane.interim='';lane.interimEnd=null;}
   }
   if(typeof interim?.text==='string'){
    const next=interim.text.slice(0,100000),end=transcriptOffset(interim.endOffset);
    updatedInterim=next!==lane.interim||end!==lane.interimEnd;
    lane.interim=next;lane.interimEnd=end;
   }
  }
  if(interim||input)this.observeInterim(lane,interim,updatedInterim,afterAudioEnd,wire);
  if(freshFinal&&typeof input?.text==='string'&&input.text.trim())
   lane.finalObservation={bytes:wire?.audioBytes??lane.sentBytes};
  const smartFinal=!!lane.session.smart&&!!input;
  const finalText=freshFinal&&typeof input?.text==='string'?input.text.trim():'';
  const range=finalText?transcriptRange(input):null;
  if((input||interim)&&globalThis.DiagnosticsTraceHooks?.active(this.jobId)){
   const trace=globalThis.DiagnosticsTraceHooks;
   const refs={block:block.sequence,replica:block.sequence*16+lane.copy};
   if(input)trace.emit(this.jobId,'replica.hypothesis',{kind:'final-message',block:block.sequence,copy:lane.copy,
     final:true,text:this.traceText(input.text),hasOffsets:!!range,startMs:range?.start===undefined?undefined:range.start*1000,
     endMs:range?.end===undefined?undefined:range.end*1000,bytes:lane.sentBytes,coverage:lane.coverage},
     {refs,phase:'remote-observed',remember:'final:'+block.sequence+':'+lane.copy});
   if(interim)trace.emit(this.jobId,'replica.hypothesis',{kind:'interim-message',block:block.sequence,copy:lane.copy,
     final:false,text:this.traceText(interim.text),bytes:lane.sentBytes},{refs,phase:'remote-observed'});
   const rule=lane.session.smart?'smart-snapshot':lane.session.verbatim?'verbatim-offsets':'append';
   if(input){
    const action=previousSegment!==undefined?(freshFinal?'replace-same-offset':'duplicate-same-offset'):
     freshFinal?(lane.session.smart?'replace-snapshot':'append-segment'):'unchanged';
    trace.emit(this.jobId,'merge.state',{kind:'replica-final-update',sequence:block.sequence,
     text:this.traceText(previousText),text2:this.traceText(lane.text),text3:this.traceText(previousSegment),
     reason:rule,status:action},{refs,follow:'final:'+block.sequence+':'+lane.copy});
   }
   if(interim||previousInterim!==lane.interim)trace.emit(this.jobId,'merge.state',
    {kind:'replica-interim-update',sequence:block.sequence,text:this.traceText(previousInterim),
     text2:this.traceText(lane.interim),reason:rule,status:previousInterim===lane.interim?'unchanged':'updated'},{refs});
  }
  let newRange=range;
  if(range&&!lane.transcription){
   lane.ranges??=[];
   if(lane.ranges.some(item=>item.start===range.start&&item.end===range.end))newRange=null;
   else lane.ranges.push(range);
  }
  if(!lane.ended||afterAudioEnd===false){
   if(finalText)(lane.finalTextsBeforeEnd??=new Set()).add(finalText);
   if(freshFinal||updatedInterim)this.publishPartial(block,lane);
   return;
  }
  if(finalText||updatedInterim){
   lane.resultProgress=true;
   lane.deadlineFrames=undefined;
   this.clearTimer(lane.decodeDrain);
   this.watchLaneResponse(block,lane);
  }
  if(content.interactionStatus)lane.interactionStatus=content.interactionStatus;
  if(finalText){
   const seenBeforeEnd=lane.finalTextsBeforeEnd?.has(finalText)===true;
   const afterEndTexts=lane.finalTextsAfterEnd??=new Set();
   const firstAfterEnd=!afterEndTexts.has(finalText);
   afterEndTexts.add(finalText);
   if(newRange||!seenBeforeEnd&&firstAfterEnd)lane.finalAfterAudioEnd=true;
  }
  if(smartFinal)lane.finalAfterAudioEnd=true;
  if(!lane.session.smart&&typeof input?.text==='string')lane.emptyResponse=!input.text.trim()&&!lane.text.trim();
  if(newRange&&(!lane.postEnd||newRange.end>lane.postEnd.end))lane.postEnd=newRange;
  const idle=!lane.session.requiresIdle||lane.interactionStatus==='IDLE';
  const terminal=content.turnComplete===true||content.generationComplete===true||content.interactionStatus==='IDLE';
  const terminalWithFinal=terminal&&!!(finalText||smartFinal);
  // A transcrição e o fim da geração chegam em mensagens independentes.
  if(terminal&&(lane.finalAfterAudioEnd||lane.emptyResponse||content.generationComplete===true))lane.terminalAfterAudioEnd=true;
  if(terminalWithFinal&&!lane.interim)lane.combinedTerminal=true;
  if(updatedInterim)lane.supersededInterim=false;
  else if(finalText&&unpositionedInterim&&lane.interim)lane.supersededInterim=true;
  if(freshFinal||updatedInterim)this.publishPartial(block,lane);
  if(!finalText&&!smartFinal&&!updatedInterim&&!terminal&&!newRange&&!lane.emptyResponse)return;
  if(lane.responseExpired&&lane.terminalDrain!==undefined)return;
  this.clearTimer(lane.terminalDrain);
  lane.terminalDrain=undefined;
  lane.coverage=undefined;
  lane.terminalDrained=false;
  if(!lane.interim&&idle&&(lane.transcription?lane.transcription.covers(lane.sentBytes,lane.postEnd):transcriptCovers(lane.ranges||[],lane.sentBytes,lane.postEnd))){
   this.considerFinal(block,lane,'CONTIGUOUS_OFFSETS');
  }else if(lane.finalAfterAudioEnd&&lane.terminalAfterAudioEnd&&idle){
   if(lane.combinedTerminal&&!lane.interim){this.considerFinal(block,lane,'UNKNOWN');return;}
   if(!lane.interim||lane.supersededInterim)lane.terminalDrain=this.setTimer(()=>{
    lane.terminalDrain=undefined;
    if(lane.done||block.settled)return;
    if(lane.supersededInterim){
     lane.interim='';lane.interimEnd=null;
     if(lane.transcription){lane.transcription.interim='';lane.transcription.interimEnd=null;}
    }
    lane.terminalDrained=true;
    this.considerFinal(block,lane,'UNKNOWN');
   },TERMINAL_DRAIN_MS);
  }else if(lane.emptyResponse&&lane.terminalAfterAudioEnd&&idle&&!lane.interim){
   lane.terminalDrain=this.setTimer(()=>{
    lane.terminalDrain=undefined;
    lane.confirmedEmpty=true;
    this.endLane(block,lane);
   },TERMINAL_DRAIN_MS);
  }
  if(lane.responseExpired&&lane.terminalDrain===undefined)
   this.endLane(block,lane,failure('Timeout sem progresso STT.','CHUNK_TIMEOUT'));
 }
 observeInterim(lane,interim,updated,afterAudioEnd,wire){
  if(!lane.interim){lane.hypothesis=null;return;}
  if(typeof interim?.text!=='string')return;
  const prior=lane.hypothesis;
  if(!updated&&(interim.text!==lane.interim||!prior||prior.text!==lane.interim||
     (interim.endOffset??null)!==prior.rawEnd||(interim.startOffset??null)!==prior.rawStart))return;
  const bytes=wire?.audioBytes??lane.sentBytes;
  const same=prior?.text===lane.interim&&prior.bytes===bytes&&prior.rawStart===(interim.startOffset??null)&&prior.rawEnd===(interim.endOffset??null);
  const at=wire?.receivedAt??this.now();
  lane.hypothesis={
   text:lane.interim,bytes,rawStart:interim.startOffset??null,rawEnd:interim.endOffset??null,
   firstAt:same?prior.firstAt:at,lastAt:at,afterEnd:same&&prior.afterEnd||afterAudioEnd===true,
  };
 }
 expiredHypotheses(block){
  const options=[];
  for(const lane of block.lanes){
   if(lane.error?.code!=='CHUNK_TIMEOUT'||lane.interrupted||!lane.ended||
      lane.sentBytes!==block.sourceBytes+block.copiedContextBytes)continue;
   const hint=lane.hypothesis;
   const provisional=!!lane.interim;
   // In VERBATIM an unpositioned tail cannot safely be concatenated to final segments.
   if(provisional&&(!hint||hint.text!==lane.interim||lane.supersededInterim||(!lane.session?.smart&&lane.text)))continue;
   const text=provisional?hint.text:lane.text;
   const bytes=provisional?hint.bytes:lane.finalObservation?.bytes;
   if(bytes!==lane.sentBytes||!/[\p{L}\p{N}]/u.test(text)||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/u.test(text))continue;
   const duration=lane.sentBytes/32000,epsilon=1/32000,overlap=block.overlapMs/1000;
   if(provisional){
    const start=transcriptOffset(hint.rawStart),end=transcriptOffset(hint.rawEnd);
    // A hipótese deve excluir toda a sobreposição se o bloco carregar um prefixo reutilizado.
    if((overlap>0&&(start===null||end===null))||
       (hint.rawStart!==null&&(start===null||Math.abs(start-overlap)>epsilon))||
       (hint.rawEnd!==null&&(end===null||Math.abs(end-duration)>epsilon)))continue;
   }else{
    const transcription=lane.transcription;
    if(overlap>0&&(!transcription?.segments?.length||transcription.segments.some(segment=>
      segment.start===null||segment.end===null||segment.start<overlap-epsilon)))continue;
    if(transcription?.finalEnd!=null&&Math.abs(transcription.finalEnd-duration)>epsilon)continue;
   }
   // These observations only qualify submission to Decision. They do not establish coverage.
   const stableAfterEnd=provisional&&hint.afterEnd&&hint.lastAt-hint.firstAt>=this.config.settleMs;
   options.push({lane,text,stableAfterEnd});
  }
  return new Map(options.filter(option=>option.stableAfterEnd||options.some(peer=>
   peer!==option&&peer.text===option.text)).map(({lane,text})=>[lane,text]));
 }
 publishPartial(block,lane){
  if(block.settled||this.cancelled)return;
  if(lane){
   const text=joinTranscript(lane.text,lane.session?.smart||lane.supersededInterim?'':lane.interim);
   const end=(lane.supersededInterim?null:lane.transcription?.interimEnd)??lane.transcription?.finalEnd;
   if(text!==lane.preview||end!=null&&(lane.previewEnd==null||end>lane.previewEnd)){
    lane.preview=text;
    lane.previewEnd=end;
    lane.revision=++this.revision;
    lane.updatedAt=this.now();
   }
  }
  const leader=block.leader;
  const candidates=block.lanes.filter(copy=>!copy.done&&copy.preview&&
   (!leader?.text||copy.text===leader.text||copy.text.startsWith(leader.text+' ')));
  const latest=candidates.reduce((best,copy)=>!best||copy.revision>best.revision?copy:best,null);
  if(!leader?.preview||leader.done)block.leader=latest||leader;
  else if(latest&&latest!==leader&&latest.revision>leader.revision){
   const leaderEnd=leader.transcription?.interimEnd??leader.transcription?.finalEnd;
   const latestEnd=latest.transcription?.interimEnd??latest.transcription?.finalEnd;
   const extendsConfirmed=Boolean(latest.text&&latest.text.length>leader.text.length&&
    (!leader.text||latest.text.startsWith(leader.text+' ')));
   const progressed=latestEnd!=null&&leaderEnd!=null?latestEnd>leaderEnd:latest.preview.length>leader.preview.length;
   if(extendsConfirmed||progressed&&latest.updatedAt-leader.updatedAt>=this.config.settleMs)block.leader=latest;
  }
  block.preview=block.leader?.preview||'';
  this.publishPreviews();
 }
 previews(){
  const head=this.blocks.get(this.nextPublish);
  const partial=head?.preview||'';
  const fragments=[];
  for(const block of this.blocks.values()){
   const value=block.settled?block.text:block.lanes.find(lane=>lane.session?.smart&&lane.interim)?.interim||block.preview;
   if(value)fragments.push(value);
  }
  const visual=fragments.join('\n').slice(0,100000);
  return {partial,visual:fragments.length>1||visual!==partial?visual:undefined};
 }
 editorProjection(partial){
  const ready=[];
  for(const block of this.blocks.values()){
   if(block.sequence>this.nextPublish&&block.settled&&block.text)ready.push(block);
  }
  if(!ready.length)return {editorProjection:null};
  let text=this.text;
  const boundaries=this.textBoundaries.slice(),joins=this.joinOffsets.slice();
  const append=(sequence,value)=>{
   const combined=joinTranscript(text,value);
   if(combined.length>text.length+value.length)joins.push(text.length);
   text=combined;
   boundaries.push([sequence,text.length]);
  };
  if(partial)append(this.nextPublish,partial);
  for(const block of ready)append(block.sequence,block.text);
  if(text.length>1000000||boundaries.length>10000)return {editorProjection:null};
  return {editorProjection:text,editorProjectionBoundaries:boundaries,editorProjectionJoinOffsets:joins};
 }
 publishPreviews(){
  const {partial,visual}=this.previews();
  const projection=this.editorProjection(partial);
  const boundaries=projection.editorProjectionBoundaries;
  const projectionChanged=projection.editorProjection!==this.projected||
   (boundaries?.length||0)!==(this.projectedBoundaries?.length||0)||
   !!boundaries?.some(([sequence,end],index)=>sequence!==this.projectedBoundaries?.[index]?.[0]||end!==this.projectedBoundaries?.[index]?.[1]);
  if(partial===this.partial&&visual===this.visual&&!projectionChanged)return;
  const headChanged=partial!==this.partial;
  this.partial=partial;this.visual=visual;
  this.projected=projection.editorProjection;
  this.projectedBoundaries=boundaries;
  this.onPartial({...this.snapshot(partial),sequence:this.nextPublish,previewText:visual??null,...projection,previewOnly:!headChanged&&!projectionChanged});
 }
 close(block,reason){
  block.closed=true;
  block.closedAt=this.now();
  this.previousEnd=reason==='maximum'?block.endMs:undefined;
  if(reason!=='maximum')this.tail=new Uint8Array();
  this.current=null;
  for(const lane of block.lanes)this.flushLane(block,lane);
  if(block.processing&&block.lanes.every(lane=>lane.done))this.arbitrate(block);
 }
 endLane(block,lane,error){
  if(lane.done)return;
  lane.done=true;
  lane.error=error;
  this.clearTimer(lane.deadline);
  this.clearTimer(lane.drainDeadline);
  this.clearTimer(lane.decodeDrain);
  this.clearTimer(lane.yieldTimer);
  this.clearTimer(lane.terminalDrain);
  if(lane.session)lane.session.close(error);
  lane.controller.abort(error);
  this.trim(block);
  if(block.closed&&!block.settled)this.arbitrate(block);
  else this.publishPartial(block);
 }
 bestAvailable(block){return [block.leader,...block.lanes].find(lane=>lane?.text?.trim())||block.leader||block.lanes.find(lane=>lane.interim);}
 considerFinal(block,lane,coverage){
  lane.coverage=coverage;
  block.firstConclusiveAt??=this.now();
  this.arbitrate(block);
 }
 arbitrate(block){
  if(block.settled||block.reviewing||this.cancelled)return;
  const allDone=block.lanes.every(lane=>lane.done);
  const ready=block.lanes.filter(lane=>lane.coverage&&(lane.text.trim()||lane.session?.smart&&lane.transcription?.hasFinal)&&!lane.interim);
  const elapsed=this.now()-(block.firstConclusiveAt??this.now());
  const waiting=this.copies>1&&!allDone&&elapsed<ARBITRATION_WAIT_MS;
  // Offset coverage is stronger evidence of an ended activity. With unknown
  // coverage, allow late segments even when both replicas already sent a final.
  const allResolved=block.lanes.every(lane=>lane.done||lane.coverage==='CONTIGUOUS_OFFSETS'||lane.terminalDrained);
  if(ready.length&&waiting&&!allResolved){
   block.arbitrationTimer??=this.setTimer(()=>{
    block.arbitrationTimer=undefined;
    this.arbitrate(block);
   },ARBITRATION_WAIT_MS-elapsed);
   return;
  }
  if(!ready.length&&!allDone)return;
  const definitive=block.lanes.filter(lane=>ready.includes(lane)||
   (lane.error?.code==='CHUNK_TIMEOUT'&&lane.finalAfterAudioEnd&&!lane.interim&&(lane.text.trim()||lane.session?.smart&&lane.transcription?.hasFinal)));
  const recovered=!definitive.length&&this.reviewBlock?this.expiredHypotheses(block):new Map();
  const candidates=definitive.length?definitive:[...recovered.keys()];
  const candidateText=lane=>recovered.get(lane)??lane.text;
  // Prefer coverage evidence for operational completion, then the configured
  // replica order. Neither criterion establishes acoustic correctness.
  const proven=lane=>lane.coverage==='CONTIGUOUS_OFFSETS';
  let winner=candidates.find(proven)||candidates[0];
  let selectionReason=winner?(proven(winner)?'contiguous-offsets':'replica-order'):'no-conclusive-replica';
  let agreement=candidates.length>1?'EQUIVALENT':'NO_ALTERNATIVE';
  if(candidates.length>1){
   const [first,second]=candidates;
   const normalize=lane=>candidateText(lane).trim().replace(/\s+/gu,' ');
   const left=normalize(first),right=normalize(second);
   if(left!==right){
    const extension=right.startsWith(left+' ')?second:left.startsWith(right+' ')?first:null;
    agreement=extension?'COMPATIBLE_EXTENSION':'DIVERGENT';
    if(extension){
     const shorter=extension===first?second:first;
     if(proven(extension)===proven(shorter)&&extension.postEnd&&shorter.postEnd&&
        extension.postEnd.end>shorter.postEnd.end){winner=extension;selectionReason='compatible-later-end';}
    }
   }
  }
  if(this.reviewBlock&&candidates.length){
   block.reviewing=true;
   this.clearTimer(block.arbitrationTimer);
   for(const lane of block.lanes){
    if(candidates.includes(lane)&&!lane.done&&!lane.error)lane.session.confirm(this.now()-block.closedAt);
    this.endLane(block,lane);
   }
   block.review=async()=>{
    const result=await this.reviewBlock({
     sequence:block.sequence,positionMs:block.startMs,bytes:block.sourceBytes,
     candidates:candidates.map(candidateText),context:this.reviewContext,agreement,
    });
    if(this.cancelled)return;
    if(result?.rounds){
     block.contextualRejection=result.rounds;
     block.retryFailure=result.retryFailure===true;
     if(!block.retryFailure)this.contextualDiscards.push({sequence:block.sequence,reasons:result.rounds});
    }
    let chosen=winner;
    if(result?.rounds)chosen=null;
    else if(typeof result?.text==='string')chosen={...winner,text:result.text,coverage:'UNKNOWN',transcription:null};
    else if(Number.isInteger(result?.index))chosen=candidates[result.index];
    else if(recovered.size)chosen=null;
    if(chosen&&recovered.has(chosen)){
     block.recovered=true;
     chosen={...chosen,text:recovered.get(chosen),coverage:'UNKNOWN',transcription:null};
    }
    this.finishArbitration(block,candidates,chosen,agreement,result?.arbiter||selectionReason,recovered);
   };
   this.reviewNext();
   return;
  }
  this.finishArbitration(block,candidates,winner,agreement,selectionReason);
 }
 reviewNext(){
  const block=this.blocks.get(this.nextPublish);
  if(this.cancelled||!block?.review)return;
  const run=block.review;block.review=null;
  void run().catch(error=>{if(!this.cancelled)this.fail(error);});
 }
 finishArbitration(block,candidates,winner,agreement,selectionReason,recovered){
  const decision=this.recordArbitration(block,candidates,winner,agreement);
  const trace=globalThis.DiagnosticsTraceHooks;
  if(trace?.active(this.jobId)){
   for(const lane of block.lanes)trace.emit(this.jobId,'replica.candidate',{kind:'candidate-at-decision',block:block.sequence,copy:lane.copy,
    text:this.traceText(recovered?.get(lane)??(lane.text||lane.interim)),eligible:candidates.includes(lane),coverage:lane.coverage,bytes:lane.sentBytes,
    startMs:lane.postEnd?.start==null?undefined:lane.postEnd.start*1000,endMs:lane.postEnd?.end==null?undefined:lane.postEnd.end*1000,
    explicitEmpty:lane.confirmedEmpty,reason:lane.error?.code},
    {refs:{block:block.sequence,replica:block.sequence*16+lane.copy},follow:'final:'+block.sequence+':'+lane.copy,
     remember:'candidate:'+block.sequence+':'+lane.copy});
   trace.emit(this.jobId,'replica.decision',{kind:'arbitration',block:block.sequence,requested:decision.requested,admitted:decision.admitted,
    fed:decision.fed,conclusive:decision.conclusive,failed:decision.failed,divergent:decision.divergent,degraded:decision.degraded,
    candidateCount:candidates.length,selected:winner?.copy,coverage:winner?.coverage,reason:selectionReason,
    criteria:candidates.length>1?'coverage,replica-order,compatible-extension,end-offset':'coverage,replica-order',outcome:agreement,
    elapsedMs:decision.decisionMs},{refs:{block:block.sequence},follow:winner?'candidate:'+block.sequence+':'+winner.copy:undefined,
    remember:'arbitration:'+block.sequence});
  }
  this.complete(block,winner,winner?.coverage||'UNKNOWN',decision);
 }
 recordArbitration(block,candidates,winner,agreement){
  this.clearTimer(block.arbitrationTimer);
  const replicas=block.lanes.map(lane=>({
   copy:lane.copy,admitted:!!lane.session,fed:!!lane.sentBytes,conclusive:candidates.includes(lane),
   failed:!!lane.error,partial:!!lane.interim,ended:!!lane.ended,
   coverage:lane.coverage??null,response:lane.confirmedEmpty?'REMOTE_EMPTY':lane.text?'FINAL_TEXT':lane.interim?'INTERIM_ONLY':'NO_TEXT',
   lastFinalStart:lane.postEnd?.start??null,lastFinalEnd:lane.postEnd?.end??null
  }));
  const decision={
   sequence:block.sequence,agreement,selectedCopy:winner?.copy??null,
   requested:this.copies,admitted:block.admitted,fed:replicas.filter(lane=>lane.fed).length,
   conclusive:candidates.length,failed:replicas.filter(lane=>lane.failed).length,
   divergent:agreement==='DIVERGENT'?candidates.length:0,
   degraded:candidates.length<this.copies||replicas.some(lane=>lane.failed),
   waitMs:Math.round(block.firstConclusiveAt===undefined?0:this.now()-block.firstConclusiveAt),
   decisionMs:Math.round(this.now()-block.closedAt),replicas
  };
  for(const key of ['requested','admitted','fed','conclusive','failed','divergent'])this.arbitrationTotals[key]+=decision[key];
  if(decision.degraded)this.arbitrationTotals.degradedBlocks++;
  if(decision.divergent)this.arbitrationTotals.divergentBlocks++;
  this.arbitration.push(decision);
  if(this.arbitration.length>ARBITRATION_HISTORY_LIMIT)this.arbitration.shift();
  const {replicas:unused,...details}=decision;
  globalThis.FalaDiagnostics?.event({component:'stt',category:'result',stage:'replica-arbitration',jobId:this.jobId,details});
  return decision;
 }
 complete(block,winner,coverageStatus,decision){
  this.diagnosticBlocks?.leave(block.diagnostic,winner?undefined:'NO_TRANSCRIPTION');
  block.settled=true;
  block.hasWinner=!!winner;
  const confirmed=block.contextualRejection?null:winner||this.bestAvailable(block);
  block.text=confirmed?.text||'';
  block.explicitEmpty=!!winner?.session?.smart&&winner.transcription?.hasFinal&&!block.text;
  if(block.processing)this.pendingBlocks--;
  if(winner){
   this.counts.transcribed++;
   if(coverageStatus==='CONTIGUOUS_OFFSETS')this.counts.coverageContiguous++;
   else this.counts.coverageUnknown++;
   if(!winner.error)winner.session.confirm(this.now()-block.closedAt);
  }else this.counts.coverageUnknown++;
  const gap=!winner;
  const outcome=block.recovered?'RECOVERED_HYPOTHESIS':block.contextualRejection?(block.retryFailure?'CONTEXT_RETRY_FAILED':'CONTEXT_REJECTED'):winner?(coverageStatus==='CONTIGUOUS_OFFSETS'?'FINAL':'FINAL_COVERAGE_UNKNOWN'):block.lanes.some(lane=>lane.error?.code==='CHUNK_TIMEOUT')?
   (block.text||confirmed?.interim?'UNCERTAIN':'TIMEOUT'):block.lanes.some(lane=>lane.confirmedEmpty)?'REMOTE_EMPTY':'TRANSPORT_ERROR';
  if(globalThis.DiagnosticsTraceHooks?.active(this.jobId))globalThis.DiagnosticsTraceHooks.emit(this.jobId,'merge.state',
   {kind:'block-result',sequence:block.sequence,text:this.traceText(block.text),
    status:outcome,reason:block.contextualRejection?'decision-review':winner?'selected-replica':confirmed?'local-partial':'no-candidate',
    text2:block.contextualRejection?.join(',')},
   {refs:{block:block.sequence},follow:'arbitration:'+block.sequence,remember:'block-result:'+block.sequence});
  if(gap){
   this.counts.unresolved++;
   this.gaps.push(block.sequence);
   const remaining=Math.max(0,1000000-this.provisionalCharacters),partialText=(confirmed?.interim||'').slice(0,remaining);
   this.provisionalCharacters+=partialText.length;
   this.unresolvedResults.push({sequence:block.sequence,partialText,outcome,codes:[...new Set(block.lanes.map(lane=>lane.error?.code).filter(Boolean))],
    ...(block.lanes.some(lane=>lane.confirmedEmpty)?{remoteEmptyCopies:block.lanes.filter(lane=>lane.confirmedEmpty).length}:{})});
  }
  for(const lane of block.lanes)this.endLane(block,lane);
  block.segments=winner?.transcription?.segments?orderPositioned(winner.transcription.segments):null;
  block.selectedBytes=winner?.sentBytes||0;
  block.lanes=[];
  block.leader=null;
  if(gap||decision.degraded||decision.divergent||block.recovered)this.onWarning({
   sequence:block.sequence,gap,degraded:decision.degraded,divergent:!!decision.divergent,
   ...(gap?{outcome,partial:!!(block.text||confirmed?.interim),contextualRejection:block.contextualRejection}:block.recovered?{outcome}:{})
  });
  this.publish();
  this.admitWaiting();
 }
 composeBlock(block){
  let value=block.text,removedCount=0;
  // Use só o contexto PCM copiado ou cujo prefixo coincidiu byte a byte com a cauda anterior.
  const history=this.previousSegments;
  const replay=block.contextBytes/32000;
  if(replay&&history&&block.segments){
   let count=0;
   const shift=history.duration-replay;
   const epsilon=1/32000;
   for(const segment of block.segments){
    if(segment.start===null||segment.end===null||segment.end>replay+epsilon)break;
    if(!history.segments.some(prior=>prior.start!==null&&prior.end!==null&&prior.text===segment.text&&
       Math.abs(prior.start-(segment.start+shift))<=epsilon&&Math.abs(prior.end-(segment.end+shift))<=epsilon))break;
    count++;
   }
   if(count){
    removedCount=count;
    value=block.segments.slice(count).reduce((text,segment)=>joinTranscript(text,segment.text),'');
   }
  }
  this.previousSegments=block.segments?{segments:block.segments,duration:block.selectedBytes/32000}:null;
  const joined=joinTranscript(this.text,value);
  if(globalThis.DiagnosticsTraceHooks?.active(this.jobId))globalThis.DiagnosticsTraceHooks.emit(this.jobId,'merge.state',
   {kind:'compose-block',sequence:block.sequence,overlapMs:replay*1000,text:this.traceText(block.text),text2:this.traceText(value),
    text3:removedCount?this.traceText(block.segments.slice(0,removedCount).reduce((text,segment)=>joinTranscript(text,segment.text),'')):undefined,
    reason:joined.length>this.text.length+value.length?'insert-space':'join',status:removedCount?'removed-overlap-prefix':'retained'},
   {refs:{block:block.sequence},follow:'block-result:'+block.sequence,remember:'merge:'+block.sequence});
  if(joined.length>this.text.length+value.length)this.joinOffsets.push(this.text.length);
  return joined.slice(this.text.length);
 }
 publish(){
  let advanced=false;
  while(this.blocks.get(this.nextPublish)?.settled){
   const block=this.blocks.get(this.nextPublish);
   this.blocks.delete(this.nextPublish++);
   if(block.recovered)this.recoveredSequences.push(block.sequence);
   if(!block.hasWinner||block.recovered)this.reviewContext='';
   if(block.text){
    const suffix=this.composeBlock(block);
    if(this.text.length+suffix.length>1000000){
     this.fail(failure('Limite de texto STT; áudio local preservado.','BACKPRESSURE'));
     return;
    }
    this.text+=suffix;
    if(block.hasWinner&&!block.recovered)this.reviewContext=(this.reviewContext+suffix).slice(-8000).trimStart();
   }else this.previousSegments=null;
   if(block.explicitEmpty)this.smartEmpty=true;
   this.textBoundaries.push([block.sequence,this.text.length]);
   advanced=true;
  }
  if(advanced){
   const {partial,visual}=this.previews();
   this.partial='';
   this.visual=visual??(partial||undefined);
   this.onChunk({...this.snapshot(),sequence:this.nextPublish-1,previewText:this.visual??null,...this.editorProjection(partial)});
  }
  this.publishPreviews();
  this.reviewNext();
  if(this.inputClosed&&!this.blocks.size)this.resolve?.(this.snapshot());
 }
 finish(){
  if(this.finishing)return this.finishing;
  this.stopping=true;
  this.finishing=new Promise((resolve,reject)=>{this.resolve=resolve;this.reject=reject;});
  if(this.cancelled)this.reject(failure('Ditado cancelado.','CANCELLED'));
  else void this.work.then(()=>{
   if(this.cancelled)return;
   if(this.current)this.close(this.current,'finalization');
   this.tail=new Uint8Array();
   this.inputClosed=true;
   this.publish();
  }).catch(error=>this.fail(error));
  return this.finishing;
 }
 fail(error){if(!this.cancelled){globalThis.FalaDiagnostics?.event({component:'stt',category:'transport',stage:'chunk-error',jobId:this.jobId,severity:'error',code:error.code||'STT_PIPELINE'});this.cancel(error);this.onFailure(error);}}
 cancel(error=failure('Ditado cancelado.','CANCELLED')){
  if(this.cancelled)return;
  this.cancelledText=this.recoveryText();
  this.diagnosticPersist?.abandon(error.code);this.diagnosticBlocks?.abandon(error.code);this.diagnosticSend?.abandon(error.code);
  this.cancelled=true;
  for(const block of this.blocks.values()){
   if(!block.settled&&block.firstConclusiveAt!==undefined){
    this.recordArbitration(block,block.lanes.filter(lane=>lane.coverage),null,'CANCELLED');
   }
   for(const lane of block.lanes)this.endLane(block,lane);
   // Blocks waiting for admission have no lanes to release their PCM.
   for(const {pcm} of block.packets.splice(0)){this.bufferedBytes-=pcm.length;this.bufferedPackets--;this.budget.release(pcm.length);}
  }
  this.blocks.clear();
  this.tail=new Uint8Array();
  this.reject?.(error);
 }
}
return{CONFIG,VerbatimTranscription,SmartTranscription,joinTranscript,transcriptRange,pcmRms,CapturePipeline,mergeTranscriptionChunks,TranscriptionMerger,LiveChunkTransport,DictationTransport,DistributedDictation,RecoveryStore,recovery:new RecoveryStore({preflightBytes:8*1024*1024})};
});
