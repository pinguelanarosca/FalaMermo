(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.DictationRuntime=api;})(globalThis,function(root){
'use strict';
const ACK_TIMEOUT_MS=10000;
function timeout(promise,ms,code){let timer;return Promise.race([Promise.resolve(promise),new Promise((_,reject)=>{timer=setTimeout(()=>{const error=new Error(code);error.code=code;reject(error);},ms);})]).finally(()=>clearTimeout(timer));}
function requireAudioAck(reply,payload,bytes){
 if(!reply?.success){
  throw Object.assign(Error(reply?.error||'Áudio Live sem confirmação de envio.'),{code:reply?.code||'STT_AUDIO_DELIVERY_FAILED'});
 }
 const ack=reply.audioAck;
 const sequence=payload.chunk?.packetSequence??payload.packetSequence;
 const kind=payload.endOnly===true||payload.activityEndOnly===true?'boundary':'persisted';
 if(!ack||typeof payload.jobId!=='string'||!payload.jobId||!Number.isSafeInteger(sequence)||sequence<1||
    ack.jobId!==payload.jobId||ack.packetSequence!==sequence||ack.bytes!==bytes||ack.kind!==kind||
    (kind==='boundary'?bytes!==0:bytes<=0)){
  throw Object.assign(Error('O documento de áudio não confirmou este pacote STT.'),{code:'STT_AUDIO_INVALID_ACK'});
 }
}
// Um orçamento por contexto cobre PCM em filas ativas, em voo e em recuperação.
const captureBudget={bytes:0,packets:0};
const recoveryPending=new Set();
function reserveCapturePacket(bytes){
 if(!Number.isSafeInteger(bytes)||bytes<0||captureBudget.bytes+bytes>2*1024*1024||captureBudget.packets>=1024)return null;
 captureBudget.bytes+=bytes;captureBudget.packets++;
 let active=true;
 return ()=>{if(active){active=false;captureBudget.bytes-=bytes;captureBudget.packets--;}};
}
class CaptureRecovery{
 constructor(preserve){this.preserve=preserve;this.entries=[];}
 save(entries=this.entries){
  if(!this.entries.length)this.entries=entries;
  if(!this.entries.length)return Promise.resolve(true);
  if(this.saving)return this.saving;
  if(!this.preserve)return Promise.resolve(false);
  recoveryPending.add(this);
  this.saving=Promise.resolve().then(async()=>{
   for(let attempt=0;attempt<2;attempt++){
    try{
     const batch=this.entries;
     // A late receipt is still authoritative for this exact batch.
     const pending=Promise.resolve(this.preserve(batch)).then(result=>{
     if(this.entries!==batch)return;
     this.complete?.(this.entries,result);
     for(const entry of this.entries)entry.release?.();
     this.entries=[];recoveryPending.delete(this);
     });
     await timeout(pending,4000,'STT_RECOVERY_TIMEOUT');
     return true;
    }catch(error){if(!this.entries.length)return true;this.error=error;}
   }
   return false;
  }).finally(()=>{this.saving=null;});
  return this.saving;
 }
}
async function retryCaptureRecovery(){
 return (await Promise.all([...recoveryPending].map(recovery=>recovery.save()))).every(Boolean);
}
function hasPendingCaptureRecovery(){return recoveryPending.size>0;}
function haltCapture(capture){
 capture.unwatch?.();
 if(capture.node)capture.node.port.onmessage=null;
 capture.stream?.getTracks().forEach(track=>track.stop());
 // A chamada pode ocorrer dentro de consume. O VAD espera a transferência em curso.
 void Promise.resolve().then(()=>capture.vad?.cancel()).catch(error=>root.console?.error('[STT VAD recovery]',error?.name||'Error'));
}
function captureRecoveryMessage(send,jobId,kind){
 return async entries=>{
  const packets=entries.filter(entry=>kind==='vad'||entry.bytes>0).map(entry=>{
   if(kind==='audio')return {audioBase64:entry.payload.audioBase64,chunk:entry.payload.chunk};
   let raw='';
   for(let i=0;i<entry.pcm.length;i+=8192)raw+=String.fromCharCode(...entry.pcm.subarray(i,i+8192));
   return {audioBase64:btoa(raw),chunk:{packetSequence:entry.captureSequence,sequence:1,
    startMs:entry.captureStartMs,endMs:entry.captureEndMs,overlapMs:0}};
  });
  if(!packets.length)return {newBytes:0,existingBytes:0};
  const bytes=entries.reduce((sum,e)=>sum+(kind==='vad'?e.pcm.length:e.bytes),0);
  const result=await send({type:'STT_RECOVER_PCM',payload:{jobId,kind,packets}});
  if(result?.ok!==true||result.jobId!==jobId||result.kind!==kind||
     !Number.isSafeInteger(result.newBytes)||result.newBytes<0||
     !Number.isSafeInteger(result.existingBytes)||result.existingBytes<0||
     result.newBytes+result.existingBytes!==bytes){
   throw Object.assign(Error(result?.error||'O armazenamento não confirmou a recuperação do PCM.'),{code:result?.code||'RECOVERY_STORAGE'});
  }
  return result;
 };
}
class AudioQueue{
 constructor({send,preserve,onHalt=()=>{},onFailure=()=>{},onProgress=()=>{},metrics={},ackTimeoutMs=ACK_TIMEOUT_MS,maxPendingChunks=root.SttRealtime?.CONFIG.maxPendingPackets??320,maxPendingBytes=root.SttRealtime?.CONFIG.maxQueuedBytes??960000}){
  Object.assign(this,{send,onHalt,onFailure,onProgress,metrics,ackTimeoutMs,maxPendingChunks,maxPendingBytes});
  this.tail=Promise.resolve();this.failure=null;this.closed=false;this.records=new Set();
  this.recovery=new CaptureRecovery(preserve);
  this.recovery.complete=(entries,result)=>{
   for(const entry of entries){
    const key=entry.overflow?'recoveredRejectedBytes':'recoveredAcceptedBytes';
    metrics[key]=(metrics[key]||0)+entry.bytes;
    this.forget(entry);
   }
   metrics.recoveryExistingBytes=result?.existingBytes||0;
   metrics.recoveryNewBytes=result?.newBytes||0;
   metrics.recoveryPendingBytes=0;
   this.progress();
  };
  Object.assign(metrics,{queuedChunks:0,queuedBytes:0,pendingChunks:0,pendingBytes:0,forwardedChunks:0,forwardedBytes:0,
   ackTimeouts:0,unknownBytes:0,rejectedBytes:0,unownedRejectedBytes:0,recoveredAcceptedBytes:0,recoveredRejectedBytes:0,overflowPendingBytes:0});
 }
 progress(){try{this.onProgress(this.metrics);}catch(error){root.console?.error('[STT queue progress]',error?.name||'Error');}}
 stopAdmission(error){
  if(this.failure)return;
  this.failure=error;
  try{this.onHalt(error);}catch(reason){root.console?.error('[STT queue halt]',reason?.name||'Error');}
  this.notifyFailure();
 }
 notifyFailure(){
  if(!this.notification)this.notification=this.tail.then(async()=>{
   await this.savePending();
   const error=this.failure;
   if(error.code==='ACK_TIMEOUT')error.message='O envio de PCM ficou sem confirmação. A gravação foi interrompida.';
   if(this.metrics.unownedRejectedBytes)error.message+=' A fila recusou '+this.metrics.unownedRejectedBytes+' bytes.';
   if(this.metrics.recoveryPendingBytes){
    error.message+=' PCM ainda retido nesta página. Mantenha-a aberta e tente iniciar o ditado para repetir a recuperação.';
   }else if(this.metrics.recoveredAcceptedBytes||this.metrics.recoveredRejectedBytes){
    error.message+=' PCM disponível em Opções → Recuperações.';
   }
   try{await this.onFailure(error);}catch(reason){root.console?.error('[STT queue cleanup]',reason?.name||'Error');}
  });
 }
 forget(entry){
  this.records.delete(entry);
  const m=this.metrics;
  if(entry.overflow)m.overflowPendingBytes-=entry.bytes;
  else{m.pendingChunks--;m.pendingBytes-=entry.bytes;}
  if(entry.state==='unknown')m.unknownBytes-=entry.bytes;
  entry.release?.();
 }
 savePending(){
  const entries=[...this.records];
  this.metrics.recoveryPendingBytes=entries.reduce((sum,entry)=>sum+entry.bytes,0);
  return this.recovery.save(entries).then(saved=>{
   if(saved)this.metrics.recoveryPendingBytes=0;
   this.progress();
   return saved;
  });
 }
 push(payload,bytes){return this.offer(payload,bytes,false).sent;}
 // Na captura, uma pequena reserva guarda emissões do mesmo frame que não cabem na fila de envio.
 // Retornar false deixa a responsabilidade com o produtor.
 pushCaptured(payload,bytes){return this.offer(payload,bytes,true).owned;}
 offer(payload,bytes,holdRejected){
  payload={...payload,...(payload.chunk?{chunk:{...payload.chunk}}:{})};
  const m=this.metrics;
  const full=m.pendingChunks>=this.maxPendingChunks||m.pendingBytes+bytes>this.maxPendingBytes;
  const trace=root.DiagnosticsTraceHooks;
  if(trace?.active(payload.jobId))trace.emit(payload.jobId,'queue.state',{kind:'offer',bytes,
   queuedBytes:m.queuedBytes,pendingBytes:m.pendingBytes,packet:payload.chunk?.packetSequence??payload.packetSequence,
   block:payload.chunk?.sequence,status:full?'backpressure':'pending'},
   {refs:{packet:payload.chunk?.packetSequence??payload.packetSequence,block:payload.chunk?.sequence},phase:'enqueued'});
  const release=(!this.closed&&!this.failure&&!full&&this.recovery.preserve)?reserveCapturePacket(bytes):null;
  if(this.closed||this.failure||full||this.recovery.preserve&&!release){
   m.rejectedBytes+=bytes;
   let owned=bytes===0;
   if(bytes&&holdRejected&&!this.closed&&this.recovery.preserve&&
      m.overflowPendingBytes+bytes<=65536&&(this.overflowPackets||0)<4){
    const reserve=reserveCapturePacket(bytes);
    if(reserve){
     this.records.add({payload,bytes,release:reserve,overflow:true,state:'queued'});
     this.overflowPackets=(this.overflowPackets||0)+1;m.overflowPendingBytes+=bytes;owned=true;
    }
   }
   if(!owned)m.unownedRejectedBytes+=bytes;
   if(!this.closed)this.stopAdmission(Object.assign(Error('Fila STT cheia; captura interrompida.'),{code:'BACKPRESSURE'}));
   return {sent:false,owned};
  }
  const entry={payload,bytes,release,state:'queued',queuedAt:Date.now()};
  this.diagnosticQueue??=root.FalaDiagnostics?.queue('capture-send',payload.jobId??payload.chunk?.jobId);
  entry.diagnostic=this.diagnosticQueue?.enter({bytes,packetSequence:payload.chunk?.packetSequence??payload.packetSequence,sequence:payload.chunk?.sequence});
  this.records.add(entry);m.queuedChunks++;m.queuedBytes+=bytes;m.pendingChunks++;m.pendingBytes+=bytes;
  this.progress();
  const work=this.tail.then(()=>this.dispatch(entry));
  this.tail=work.catch(error=>{
   if(trace?.active(payload.jobId))trace.emit(payload.jobId,'queue.state',{kind:'send-failure',bytes,status:'error',reason:error.code},
    {refs:{packet:payload.chunk?.packetSequence??payload.packetSequence,block:payload.chunk?.sequence}});
   this.diagnosticQueue?.leave(entry.diagnostic,error.code||'MESSAGE_FAILED');
   if(this.closed)return;
   this.transportFailed=true;
   if(entry.state==='sending'&&error.code!=='STT_AUDIO_OFFSCREEN_UNAVAILABLE'){
    entry.state='unknown';m.unknownBytes=(m.unknownBytes||0)+bytes;
   }else entry.state='queued';
   if(error.code==='ACK_TIMEOUT')m.ackTimeouts++;
   if(!this.closed)this.stopAdmission(error);
   this.progress();
  });
  return {sent:true,owned:true};
 }
 async dispatch(entry){
  if(this.transportFailed||this.closed)return;
  const {payload,bytes}=entry,m=this.metrics;
  this.diagnosticQueue?.begin(entry.diagnostic);
  const waiting=Date.now()-entry.queuedAt;
  m.queueWaitMs=waiting;m.maxQueueWaitMs=Math.max(m.maxQueueWaitMs||0,waiting);
  // A transferência de propriedade requer o recibo da 1A.
  entry.state='sending';m.forwardedChunks++;m.forwardedBytes+=bytes;this.progress();
  const reply=await timeout(this.send(payload),this.ackTimeoutMs,'ACK_TIMEOUT');
  if(root.DiagnosticsTraceHooks?.active(payload.jobId))root.DiagnosticsTraceHooks.emit(payload.jobId,'queue.state',
   {kind:'reply',bytes,waitingMs:waiting,status:reply?.success===true?'accepted':'rejected',reason:reply?.code},
   {refs:{packet:payload.chunk?.packetSequence??payload.packetSequence,block:payload.chunk?.sequence},phase:'acknowledged'});
  if(this.closed)return;
  requireAudioAck(reply,payload,bytes);
  m.ackChunks=(m.ackChunks||0)+1;m.ackBytes=(m.ackBytes||0)+bytes;
  entry.state='persisted';this.forget(entry);this.diagnosticQueue?.leave(entry.diagnostic);this.progress();
 }
 async drain(){
  await this.tail;
  if(this.closing)await this.closing;
  if(this.notification)await this.notification;
  if(this.failure)throw this.failure;
  if(this.closed&&this.metrics.pendingChunks)throw Error('A fila STT foi encerrada antes de confirmar todo o áudio.');
 }
 close(){
  if(this.closing)return this.closing;
  this.closed=true;this.diagnosticQueue?.abandon();
  for(const entry of this.records)if(entry.state==='sending'){
   entry.state='unknown';this.metrics.unknownBytes=(this.metrics.unknownBytes||0)+entry.bytes;
  }
  this.closing=this.savePending();
  return this.closing;
 }
}
// FIR centrado. O relógio racional é comum às rotas e independe dos pacotes.
class Pcm16Resampler{
 constructor(sourceRate){
  if(!Number.isInteger(sourceRate)||sourceRate<16000||sourceRate>192000)throw Error('Taxa de captura STT inválida.');
  this.rate=sourceRate;this.radius=sourceRate===16000?0:Math.ceil(sourceRate*.003);
  this.delayMs=this.radius/sourceRate*1000;
  this.ring=new Float32Array(this.radius*2+4);
  this.phases=new Map();
  this.frames=0;this.position=0;this.closed=false;
 }
 coefficients(phase){
  if(this.phases.has(phase))return this.phases.get(phase);
  const r=this.radius,fraction=phase/16000,cutoff=2*7500/this.rate;
  const weights=new Float64Array(r*2+1);
  let sum=0;
  for(let tap=-r;tap<=r;tap++){
   const x=tap-fraction,angle=Math.PI*x/r;
   const window=Math.abs(x)>r?0:.42+.5*Math.cos(angle)+.08*Math.cos(2*angle);
   const sinc=x===0?cutoff:Math.sin(Math.PI*cutoff*x)/(Math.PI*x);
   weights[tap+r]=window*sinc;sum+=weights[tap+r];
  }
  for(let i=0;i<weights.length;i++)weights[i]/=sum;
  // Os clocks usuais têm no máximo 160 fases; taxas arbitrárias não ampliam o cache sem limite.
  if(this.phases.size<256)this.phases.set(phase,weights);
  return weights;
 }
 convert(input,final=false){
  if(this.closed)return new Uint8Array();
  const end=this.frames+input.length,limit=(final?end:Math.max(0,end-this.radius))*16000;
  const count=Math.max(0,Math.ceil((limit-this.position)/this.rate));
  const out=new Int16Array(count);
  let index=0;
  const emit=frame=>{
   while(index<count&&Math.floor(this.position/16000)+this.radius<=frame){
    const center=Math.floor(this.position/16000);
    let value;
    if(!this.radius)value=this.ring[center%this.ring.length];
    else{
     const weights=this.coefficients(this.position%16000);
     value=0;
     for(let i=0;i<weights.length;i++){
      const sample=center+i-this.radius;
      if(sample>=0&&sample<end)value+=weights[i]*this.ring[sample%this.ring.length];
     }
    }
    value=Math.max(-1,Math.min(1,value));
    out[index++]=value<0?value*32768:value*32767;
    this.position+=this.rate;
   }
  };
  for(let i=0;i<input.length;i++,this.frames++){
   this.ring[this.frames%this.ring.length]=Number.isFinite(input[i])?input[i]:0;emit(this.frames);
  }
  if(final){emit(end+this.radius);this.closed=true;}
  return new Uint8Array(out.buffer);
 }
 finish(){return this.convert(new Float32Array(),true);}
}
function resampleCapture(state,input,rate){
 state.resampler??=new Pcm16Resampler(rate);
 return state.resampler.convert(input);
}
async function finishCaptureAudio(capture){
 const tail=capture.resampler?.finish()||new Uint8Array();
 if(tail.length&&root.DiagnosticsTraceHooks?.active(capture.jobId))root.DiagnosticsTraceHooks.pcm(capture.jobId,tail,
  {kind:'resampler-tail',start:capture.metrics.pcmSamples,final:true});
 if(tail.length)capture.metrics.capturedBytes=(capture.metrics.capturedBytes||0)+tail.length;
 if(capture.vad){
  await capture.vad.finalize(tail);
  await capture.vad.barrier(()=>capture.chunker.finish());
 }else capture.chunker?.finish();
}
async function pauseCapture(capture,{jobId,paused}){
 if(!capture||capture.jobId!==jobId||capture.starting||capture.stopping||capture.released||!capture.node||typeof paused!=='boolean')
  throw Error('Captura indisponível.');
 const port=capture.node.port,id=capture.pauseSeq=(capture.pauseSeq||0)+1;
 let confirm;
 try{
  await timeout(new Promise(resolve=>{
   confirm=({data})=>{
    if(data?.type==='capture-paused'&&data.id===id&&data.paused===paused)resolve();
   };
   port.addEventListener('message',confirm);
   port.postMessage({type:'capture-pause',id,paused});
  }),2000,'CAPTURE_PAUSE_TIMEOUT');
  if(capture.released||capture.stopping)throw Error('Captura encerrada.');
  capture.capturePaused=paused;
  capture.lastPhysicalAt=root.performance?.now()??Date.now();
  return {success:true,jobId,paused};
 }finally{port.removeEventListener('message',confirm);}
}
function captureFrame(capture,frames){
 capture.physicalFrames=(capture.physicalFrames||0)+frames;
 capture.lastPhysicalAt=root.performance?.now()??Date.now();
}
// Apenas captura STT: falhas reais de dispositivo/worklet não podem parecer um Stop.
function watchCapture(capture,{onFailure,onState=()=>{},now=()=>root.performance?.now()??Date.now(),stallMs=2500}){
 const removers=[];let failed=false,interruptedAt;
 capture.captureWatchStart=now();
 const listen=(target,event,fn)=>{if(!target?.addEventListener)return;target.addEventListener(event,fn);removers.push(()=>target.removeEventListener(event,fn));};
 const fail=(reason,message)=>{if(failed||capture.stopping||capture.released)return;failed=true;const error=Object.assign(Error(message),{code:'CAPTURE_FAILURE',stopReason:reason});Promise.resolve().then(()=>onFailure(error)).catch(error=>root.console?.error('[STT capture failure]',error?.name||'Error'));};
 const tracks=capture.stream?.getAudioTracks?.()||capture.stream?.getTracks()||[];
 const check=()=>{
  if(failed||capture.starting||capture.stopping||capture.released)return;
  if(capture.capturePaused){interruptedAt=undefined;return;}
  const time=now(),last=capture.lastPhysicalAt??capture.captureWatchStart;
  const interrupted=tracks.some(track=>track.muted)||capture.context?.state==='suspended'||time-last>300;
  if(interrupted){
   interruptedAt??=time;
   const gap=time-Math.min(interruptedAt,last);
   if(gap>=stallMs){capture.captureGapMs=gap;fail('capture-stalled','Microfone sem quadros por tempo prolongado. O áudio já recebido permanece recuperável.');}
  }else if(interruptedAt!==undefined){
   capture.captureGapMs=Math.max(capture.captureGapMs||0,time-interruptedAt);
   interruptedAt=undefined;onState();
  }
 };
 for(const track of tracks){listen(track,'mute',check);listen(track,'unmute',check);}
 const timer=root.setInterval?.(check,250);timer?.unref?.();
 if(timer!==undefined)removers.push(()=>root.clearInterval?.(timer));
 for(const track of tracks)listen(track,'ended',()=>fail('microphone-ended','O dispositivo encerrou o microfone durante o ditado. O resultado pode estar incompleto.'));
 listen(capture.node,'processorerror',()=>fail('worklet-error','O AudioWorklet do microfone falhou. O ditado foi interrompido; o texto recebido permanece no cartão.'));
 listen(capture.context,'statechange',()=>{onState();if(capture.context.state==='closed')fail('context-closed','O AudioContext do microfone foi encerrado inesperadamente. O resultado pode estar incompleto.');});
 return()=>{failed=true;for(const remove of removers)remove();};
}
function eligibleTarget(element){
 if(!element||element.isConnected===false||element.disabled||element.readOnly||element.matches?.(':disabled,[aria-disabled="true"],[aria-readonly="true"]'))return false;
 if(element.tagName==='INPUT'&&!['text','search','url','tel'].includes(element.type||'text'))return false;
 for(let node=element;node;node=node.getRootNode?.().host){
  if(node.closest?.('#ext-tts-stt-host,#ext-tts-stt-task-host,[inert]')||
     ['ext-tts-stt-host','ext-tts-stt-task-host'].includes(node.id))return false;
 }
 return Boolean(element.isContentEditable||typeof element.value==='string'&&typeof element.selectionStart==='number');
}
const editable=eligibleTarget;
function controlCanInsert(element,value,replacement,start,end){
 if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>element.value.length)return 'TARGET_SELECTION_LOST';
 if((start>0&&/[\uD800-\uDBFF]/.test(element.value[start-1])&&/[\uDC00-\uDFFF]/.test(element.value[start]))||
    (end>0&&/[\uD800-\uDBFF]/.test(element.value[end-1])&&/[\uDC00-\uDFFF]/.test(element.value[end]))||
    (typeof replacement.isWellFormed==='function'&&!replacement.isWellFormed()))return 'EDITOR_UNSUPPORTED_TEXT';
 if((element.tagName==='INPUT'&&/[\r\n]/.test(replacement))||(element.tagName==='TEXTAREA'&&/\r/.test(replacement)))return 'EDITOR_UNSUPPORTED_TEXT';
 if(element.type==='url'&&/^[\t\f ]|[\t\f ]$/u.test(value))return 'EDITOR_UNSUPPORTED_TEXT';
 if(Number.isInteger(element.maxLength)&&element.maxLength>=0&&value.length>element.maxLength)return 'EDITOR_MAX_LENGTH';
 return null;
}
function activeElement(doc){
 let element=doc?.activeElement;
 while(element?.shadowRoot?.activeElement)element=element.shadowRoot.activeElement;
 return element;
}
function fromDictationHud(doc){
 let element=activeElement(doc);
 while(element){
  if(['ext-tts-stt-host','ext-tts-stt-task-host'].includes(element.id)||element.closest?.('#ext-tts-stt-host,#ext-tts-stt-task-host'))return true;
  element=element.getRootNode?.().host;
 }
 return false;
}
function reusableTarget(target,doc){
 return !!target&&target.document===doc&&target.documentUrl===doc.location?.href&&editable(target.element)&&textOf(target.element)===target.original&&
  (typeof target.element.value!=='string'||target.selectionStart===target.element.selectionStart&&target.selectionEnd===target.element.selectionEnd);
}
// Chromium preserva espaços visuais do contenteditable usando NBSP ao editar. Não é reversão do editor.
function textOf(element){return typeof element.value==='string'?element.value:(element.textContent||'').replace(/\u00a0/g,' ');}
function visualText(element){return typeof element.value==='string'?element.value:(typeof element.innerText==='string'?element.innerText:element.textContent||'').replace(/\u00a0/g,' ');}
function visualOffset(raw,visible,offset){let cursor=0;for(let i=0;i<offset;i++){while(visible[cursor]==='\n'&&raw[i]!=='\n')cursor++;if(raw[i]!==visible[cursor])return null;cursor++;}return cursor;}
function rawOffset(raw,visible,offset){let cursor=0;for(let i=0;i<=raw.length;i++){while(cursor<offset&&visible[cursor]==='\n'&&raw[i]!=='\n')cursor++;if(cursor===offset)return i;if(i===raw.length||raw[i]!==visible[cursor])return null;cursor++;}return null;}
function offsetOf(element,node,offset){const doc=element.ownerDocument||root.document,range=doc.createRange();range.selectNodeContents(element);range.setEnd(node,offset);return range.toString().length;}
function atOffset(element,offset,forward=false){const doc=element.ownerDocument||root.document,walker=doc.createTreeWalker(element,4);let node,last;while((node=walker.nextNode())){last=node;if(offset<node.textContent.length||offset===node.textContent.length&&!forward)return{node,offset};offset-=node.textContent.length;}return last?{node:last,offset:last.textContent.length}:{node:element,offset:element.childNodes?.length||0};}
// BR sobrevive ao parser de editores estruturados; LF em um Text pode virar espaço.
function rangeText(node){
 if(node.nodeType===3)return node.data;
 if(node.nodeName==='BR')return node.classList?.contains('ProseMirror-trailingBreak')?'':'\n';
 return Array.from(node.childNodes||[],rangeText).join('');
}
function rangeOffset(element,node,offset){const range=(element.ownerDocument||root.document).createRange();range.selectNodeContents(element);range.setEnd(node,offset);return rangeText(range.cloneContents()).length;}
function atRangeOffset(element,offset,forward=false){
 const walker=(element.ownerDocument||root.document).createTreeWalker(element,5);let node,last;
 while((node=walker.nextNode())){
  if(node.nodeType!==3&&node.nodeName!=='BR')continue;
  const length=node.nodeType===3?node.length:rangeText(node).length;
  if(!length)continue;
  last=node;
  if(offset<length||offset===length&&!forward){
   if(node.nodeType===3)return{node,offset};
   return{node:node.parentNode,offset:Array.prototype.indexOf.call(node.parentNode.childNodes,node)+(offset?1:0)};
  }
  offset-=length;
 }
 return last?.nodeType===3?{node:last,offset:last.length}:{node:element,offset:element.childNodes.length};
}
function editorSelection(element,doc){return element.getRootNode?.().getSelection?.()||(doc.defaultView||root.window)?.getSelection();}
function captureTarget(doc=root.document){const element=activeElement(doc);if(!editable(element)||element.getRootNode?.().host?.id==='ext-tts-stt-host')return null;const original=textOf(element),snapshot={element,document:doc,documentUrl:doc.location?.href,original,documentAlive:true};
 if(typeof element.value==='string'){snapshot.selectionStart=element.selectionStart;snapshot.selectionEnd=element.selectionEnd;}
 else{const selection=editorSelection(element,doc),range=selection?.rangeCount?selection.getRangeAt(0):null;if(!range||!element.contains(range.startContainer)||!element.contains(range.endContainer))return null;snapshot.originalVisual=visualText(element);snapshot.range=range.cloneRange();snapshot.rangeBaseline={value:rangeText(element),start:rangeOffset(element,range.startContainer,range.startOffset),end:rangeOffset(element,range.endContainer,range.endOffset)};snapshot.startNode=range.startContainer;snapshot.endNode=range.endContainer;snapshot.selectionStart=offsetOf(element,range.startContainer,range.startOffset);snapshot.selectionEnd=offsetOf(element,range.endContainer,range.endOffset);}
 return snapshot;
}
function inputEvent(type,text){if(typeof root.InputEvent==='function')return new root.InputEvent(type,{bubbles:true,composed:true,cancelable:type==='beforeinput',inputType:'insertText',data:text});return new root.Event(type,{bubbles:true,cancelable:type==='beforeinput'});}
function replacementRange(previous,next){
 let start=0,end=0;
 while(start<previous.length&&start<next.length&&previous[start]===next[start])start++;
 if(start&&/[\uD800-\uDBFF]/.test(previous[start-1]))start--;
 while(end<previous.length-start&&end<next.length-start&&previous[previous.length-1-end]===next[next.length-1-end])end++;
 if(end&&/[\uDC00-\uDFFF]/.test(previous[previous.length-end]))end--;
 return {start,end:previous.length-end,text:next.slice(start,next.length-end)};
}
function settleEditor(doc,ms,final=false){
 if(!final&&doc?.visibilityState==='hidden'&&typeof root.MessageChannel==='function'){
  return new Promise(resolve=>{
   const {port1,port2}=new root.MessageChannel();
   port1.onmessage=()=>{port1.close();port2.close();resolve();};
   port2.postMessage(null);
  });
 }
 return new Promise(resolve=>setTimeout(resolve,ms));
}
class Insertion{
 constructor(target,{normalize=text=>String(text||''),settleMs=40,finalSettleMs=300}={}){
  const element=target?.element;
  Object.assign(this,{target,normalize,settleMs,finalSettleMs,applied:'',expected:target?.original??(element?textOf(element):''),
   expectedVisual:target?.originalVisual??(element?visualText(element):''),start:target?.selectionStart,end:target?.selectionEnd,
   invalidReason:null,writing:false,finalized:false,serial:Promise.resolve(),checkpoints:[]});
  this.textControl=typeof element?.value==='string';
  if(target?.range&&element)this.rangeBaseline=target.rangeBaseline||(element.contains(target.range.startContainer)&&element.contains(target.range.endContainer)?{value:rangeText(element),start:rangeOffset(element,target.range.startContainer,target.range.startOffset),end:rangeOffset(element,target.range.endContainer,target.range.endOffset)}:undefined);
  this.onBeforeInput=event=>{
   if(this.writing||!this.textControl)return;
   this.manual={start:element.selectionStart,end:element.selectionEnd,type:event.inputType};
  };
  this.onManual=event=>{
   if(this.writing)return;
   this.externalInputs=(this.externalInputs||0)+1;
   this.lastInputTrusted=event?.isTrusted;
   if(this.textControl)this.rebaseManual();
   else if(!this.rangeMatchesOwned(element))this.invalidate('TARGET_CHANGED');
  };
  element?.addEventListener?.('beforeinput',this.onBeforeInput);
  element?.addEventListener?.('input',this.onManual);
 }
 invalidate(reason='TARGET_DOCUMENT_LOST'){this.invalidReason=reason;}
 dispose(){
  this.target?.element?.removeEventListener?.('beforeinput',this.onBeforeInput);
  this.target?.element?.removeEventListener?.('input',this.onManual);
 }
 apply(rawText,{final=false,isCurrent=()=>true,editorTrace}={}){
  const run=this.serial.then(async()=>{
   if(!isCurrent())return{inserted:false,reason:'SUPERSEDED'};
   if(editorTrace)editorTrace.before=this.editorSnapshot();
   try{
    const result=await this.perform(rawText,final,isCurrent);
    if(editorTrace)editorTrace.verification=result.reason==='EDITOR_REVERTED'?'REVERTED':result.inserted?(final?'CONFIRMED':'OBSERVED'):'UNVERIFIED';
    return result;
   }
   finally{if(editorTrace){editorTrace.after=this.editorSnapshot();editorTrace.editorWriteAt=this.editorWriteAt;}}
  });
  this.serial=run.catch(()=>{});
  return run;
 }
 editorSnapshot(){
  try{
   const {element,document:doc,range}=this.target;
   let active=doc?.activeElement;
   while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;
   const snapshot={
    kind:this.textControl?(element.tagName==='INPUT'?'input':'textarea'):'contenteditable',
    connected:element.isConnected!==false,editable:editable(element),focused:active===element,
    fieldCharacters:textOf(element).length,fieldLineBreaks:(visualText(element).match(/\n/g)||[]).length,ownedCharacters:this.applied.length,hasOwned:!!this.hasOwned,
    writes:this.editorWrites||0,rebinds:this.editorRebinds||0,externalInputs:this.externalInputs||0,
    lastInputTrusted:this.lastInputTrusted,invalidReason:this.invalidReason
   };
   if(this.textControl){
    return {...snapshot,valueMatches:element.value===this.expected,ownedStart:this.start,ownedEnd:this.end,
     ownedMatches:!!this.hasOwned&&element.value.slice(this.start,this.end)===this.applied,
     selectionStart:element.selectionStart,selectionEnd:element.selectionEnd};
   }
   const selection=doc?.defaultView?.getSelection?.(),selectionRange=selection?.rangeCount?selection.getRangeAt(0):null;
   const inside=part=>!!part&&element.contains(part.startContainer)&&element.contains(part.endContainer);
   const rangeAttached=inside(range),selectionInside=inside(selectionRange);
   return {...snapshot,rangeAttached,selectionInside,singleTextNode:rangeAttached&&range.startContainer===range.endContainer&&range.startContainer.nodeType===3,
    ownedStart:rangeAttached?range.startOffset:undefined,ownedEnd:rangeAttached?range.endOffset:undefined,
    ownedMatches:rangeAttached&&this.hasOwned&&range.toString()===this.applied,
    selectionStart:selectionInside?selectionRange.startOffset:undefined,selectionEnd:selectionInside?selectionRange.endOffset:undefined,
    selectionCollapsed:selectionInside?selectionRange.collapsed:undefined};
  }catch{return undefined;}
 }
 rebaseManual(){
  const actual=this.target.element.value,previous=this.expected,selection=this.manual;
  this.manual=null;
  if(actual===previous||this.invalidReason)return;
  if(!selection)return this.invalidate('TARGET_CHANGED');
  let {start,end,type}=selection;
  if(start===end&&actual.length<previous.length){
   const removed=previous.length-actual.length;
   if(type?.endsWith('Backward'))start-=removed;
   else if(type?.endsWith('Forward'))end+=removed;
  }
  const delta=actual.length-previous.length;
  if(start<0||end>previous.length||end+delta<start||actual.slice(0,start)!==previous.slice(0,start)||
     actual.slice(end+delta)!==previous.slice(end))return this.invalidate('TARGET_CHANGED');
  if(end<=this.start){this.start+=delta;this.end+=delta;}
  else if(start<this.end)return this.invalidate('TARGET_CHANGED');
  this.expected=actual;
  this.checkpoints=[];
 }
 checkpoint(){
  this.checkpoints.push({expected:this.expected,applied:this.applied,start:this.start,end:this.end,currentText:this.currentText,hasOwned:this.hasOwned});
  if(this.checkpoints.length>8)this.checkpoints.splice(1,1);
 }
 async performControl(text,final,element,doc){
  const actual=element.value;
  if(actual!==this.expected){
   if(this.checkpoints.some(point=>point.expected===actual))return{inserted:false,reason:this.invalidReason='EDITOR_REVERTED'};
   return{inserted:false,reason:'TARGET_CHANGED'};
  }
  if(!text&&!this.hasOwned)return{inserted:false,reason:'EMPTY_TEXT'};
  const previous=actual.slice(this.start,this.end);
  const owned=text;
  const unchanged=previous===owned&&this.hasOwned;
  const follow=doc?.activeElement===element&&element.selectionStart===this.end&&element.selectionEnd===this.end;
  if(unchanged&&!final){
   this.currentText=text;
   return{inserted:true,reason:'UNCHANGED',characters:text.length};
  }
  this.writing=true;
  try{
   if(!unchanged){
    const patch=replacementRange(previous,owned),start=this.start+patch.start,end=this.start+patch.end;
    const value=actual.slice(0,start)+patch.text+actual.slice(end);
    const rejected=controlCanInsert(element,value,patch.text,start,end);
    if(rejected)return{inserted:false,reason:rejected};
    if(element.dispatchEvent(inputEvent('beforeinput',patch.text))===false)return{inserted:false,reason:'EDITOR_REJECTED'};
    if(!editable(element)||element.value!==actual)return{inserted:false,reason:'TARGET_CHANGED'};
    const changedConstraint=controlCanInsert(element,value,patch.text,start,end);
    if(changedConstraint)return{inserted:false,reason:changedConstraint};
    if(typeof element.setRangeText==='function')element.setRangeText(patch.text,start,end,'preserve');
    else element.value=value;
    this.editorWrites=(this.editorWrites||0)+1;this.editorWriteAt=Date.now();
    this.checkpoint();
    Object.assign(this,{expected:value,applied:owned,end:this.start+owned.length,hasOwned:true});
    if(follow)element.setSelectionRange?.(this.end,this.end);
    element.dispatchEvent(inputEvent('input',patch.text));
   }
   this.currentText=text;
   if(final)element.dispatchEvent(new root.Event('change',{bubbles:true}));
  }finally{this.writing=false;}
  if(element.value===this.expected)await settleEditor(doc,final?this.finalSettleMs:this.settleMs,final);
  if(this.invalidReason||!editable(element))return{inserted:false,reason:this.invalidReason||'TARGET_REMOVED'};
  if(element.value!==this.expected)return{inserted:false,reason:this.invalidReason='EDITOR_REVERTED'};
  if(final)this.finalized=true;
  return final&&!text?{inserted:false,reason:'EMPTY_TEXT',characters:0}:{inserted:true,reason:unchanged?'UNCHANGED':'INSERTED',characters:text.length};
 }
 rangeMatchesOwned(element){
  const range=this.target.range,node=range?.startContainer;
  if(!this.hasOwned||!node)return false;
  if(!this.applied)return range.collapsed&&element.contains(node);
  if(node.nodeType===3&&node===range.endContainer&&element.contains(node)&&
     node.data.slice(range.startOffset,range.endOffset)===this.applied)return true;
  if(element.contains(node)&&element.contains(range.endContainer)&&rangeText(range.cloneContents())===this.applied)return true;
  // O editor pode substituir o nó mesmo quando aceita toda a escrita.
  const saved=this.rangeCheckpoint;
  if(!saved||rangeText(element)!==saved.value)return false;
  const anchor=atRangeOffset(element,saved.offset,true),end=atRangeOffset(element,saved.offset+this.applied.length);
  const rebound=range.cloneRange();
  rebound.setStart(anchor.node,anchor.offset);
  rebound.setEnd(end.node,end.offset);
  if(rangeText(rebound.cloneContents())!==this.applied)return false;
  range.setStart(rebound.startContainer,rebound.startOffset);
  range.setEnd(rebound.endContainer,rebound.endOffset);
  this.editorRebinds=(this.editorRebinds||0)+1;
  return true;
 }
 rebindInitialRange(element){
  const range=this.target.range,saved=this.rangeBaseline;
  if(!saved||textOf(element)!==this.expected||rangeText(element)!==saved.value)return false;
  if(element.contains(range.startContainer)&&element.contains(range.endContainer)&&
     rangeOffset(element,range.startContainer,range.startOffset)===saved.start&&rangeOffset(element,range.endContainer,range.endOffset)===saved.end)return true;
  // Somente markup mudou; o conteúdo completo e os offsets capturados continuam iguais.
  const a=atRangeOffset(element,saved.start,true),b=atRangeOffset(element,saved.end);
  range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);
  this.target.startNode=a.node;this.target.endNode=b.node;this.editorRebinds=(this.editorRebinds||0)+1;
  return true;
 }
 async performRange(text,final,element,doc){
  const range=this.target.range;
  const validRange=()=>this.hasOwned?this.rangeMatchesOwned(element):this.rebindInitialRange(element);
  if(!text&&!this.hasOwned)return{inserted:false,reason:'EMPTY_TEXT'};
  if(!validRange())return{inserted:false,reason:'TARGET_CHANGED'};
  const owned=text;
  if(this.hasOwned&&this.applied===owned){
   if(final){
    await settleEditor(doc,this.finalSettleMs,true);
    if(!editable(element)||!validRange())return{inserted:false,reason:this.invalidReason='EDITOR_REVERTED'};
    this.finalized=true;
   }
   return{inserted:true,reason:'UNCHANGED',characters:text.length};
  }
  const patch=this.hasOwned?replacementRange(this.applied,owned):{text:owned};
  const selection=doc?.activeElement===element?editorSelection(element,doc):null;
  const cursor=selection?.rangeCount&&selection.isCollapsed?selection.getRangeAt(0):null;
  const follow=cursor&&element.contains(cursor.endContainer)&&rangeOffset(element,cursor.endContainer,cursor.endOffset)===rangeOffset(element,range.endContainer,range.endOffset);
  this.writing=true;
  try{
   if(element.dispatchEvent(inputEvent('beforeinput',patch.text))===false)return{inserted:false,reason:'EDITOR_REJECTED'};
   if(!validRange())return{inserted:false,reason:'TARGET_CHANGED'};
   let node=range.startContainer,start=range.startOffset;
   if(this.hasOwned&&node.nodeType===3&&node===range.endContainer&&!owned.includes('\n')){
    node.replaceData(start+patch.start,patch.end-patch.start,patch.text);
   }else{
    const fragment=doc.createDocumentFragment(),lines=owned.split('\n');
    lines.forEach((line,index)=>{if(index)fragment.append(doc.createElement('br'));fragment.append(doc.createTextNode(line));});
    node=fragment.firstChild;
    const last=fragment.lastChild;
    range.deleteContents();
    range.insertNode(fragment);
    start=0;
    range.setStart(node,0);
    range.setEnd(last,last.length);
   }
   if(!owned.includes('\n')){
    range.setStart(node,start);
    range.setEnd(node,start+owned.length);
   }
   // O Range acompanha o intervalo quando o editor mescla nós de texto adjacentes.
   this.rangeCheckpoint={offset:rangeOffset(element,node,start),value:rangeText(element)};
   this.editorWrites=(this.editorWrites||0)+1;this.editorWriteAt=Date.now();
   this.hasOwned=true;
   this.applied=owned;
   this.currentText=text;
   if(follow){const caret=range.cloneRange();caret.collapse(false);selection.removeAllRanges();selection.addRange(caret);}
   element.dispatchEvent(inputEvent('input',patch.text));
  }finally{this.writing=false;}
  await settleEditor(doc,final?this.finalSettleMs:this.settleMs,final);
  if(this.invalidReason||!editable(element)||!this.rangeMatchesOwned(element)){
   return{inserted:false,reason:this.invalidReason||(!editable(element)?'TARGET_REMOVED':'EDITOR_REVERTED')};
  }
  if(final)this.finalized=true;
  return final&&!text?{inserted:false,reason:'EMPTY_TEXT',characters:0}:{inserted:true,reason:'INSERTED',characters:text.length};
 }
 async perform(rawText,final,isCurrent){const text=this.normalize(rawText),target=this.target,element=target?.element,doc=target?.document||element?.ownerDocument||root.document;
  if(this.finalized)return{inserted:this.currentText===text,reason:this.currentText===text?'ALREADY_INSERTED':'FINAL_ALREADY_APPLIED'};
  if(this.invalidReason)return{inserted:false,reason:this.invalidReason};
  if(!editable(element))return{inserted:false,reason:'TARGET_REMOVED'};
  if(target?.document&&element.ownerDocument&&element.ownerDocument!==target.document)return{inserted:false,reason:'TARGET_DOCUMENT_LOST'};
  if(this.textControl)return this.performControl(text,final,element,doc);
  if(target.range)return this.performRange(text,final,element,doc);
  if(textOf(element)!==this.expected||visualText(element)!==this.expectedVisual){this.invalidReason='TARGET_CHANGED';return{inserted:false,reason:this.invalidReason};}
  if(this.currentText===text&&this.applied!==''){if(final)this.finalized=true;return{inserted:true,reason:'UNCHANGED'};}
  if(!text&&!this.applied)return{inserted:false,reason:'EMPTY_TEXT'};
  const original=this.expected,start=this.start??target?.selectionStart??0,end=this.applied?start+this.applied.length:(this.end??start),prefix=original.slice(0,start),suffix=original.slice(end);
  const owned=text,value=prefix+owned+suffix;
  let expectedVisual=value,editStart=start,editEnd=end,replacement=owned;if(typeof element.value!=='string'){const visible=visualText(element),from=visualOffset(original,visible,start),to=visualOffset(original,visible,end);if(from===null||to===null)return{inserted:false,reason:'TARGET_SELECTION_LOST'};expectedVisual=visible.slice(0,from)+owned+visible.slice(to);
   // Edite somente a diferença pertencente ao ditado. Recriar parágrafos já iguais com
   // execCommand pode consumir o espaço do sufixo e desnecessariamente alterar marcação.
   if(this.applied){const previous=visible.slice(from,to);let commonStart=0,commonEnd=0;while(commonStart<previous.length&&commonStart<owned.length&&previous[commonStart]===owned[commonStart])commonStart++;if(commonStart&&/[\uD800-\uDBFF]/.test(previous[commonStart-1]))commonStart--;while(commonEnd<previous.length-commonStart&&commonEnd<owned.length-commonStart&&previous[previous.length-1-commonEnd]===owned[owned.length-1-commonEnd])commonEnd++;if(commonEnd&&/[\uDC00-\uDFFF]/.test(previous[previous.length-commonEnd]))commonEnd--;const removed=previous.slice(commonStart,previous.length-commonEnd),added=owned.slice(commonStart,owned.length-commonEnd);if(!removed.includes('\n')){const a=rawOffset(original,visible,from+commonStart),b=rawOffset(original,visible,to-commonEnd);if(a!==null&&b!==null){editStart=a;editEnd=b;replacement=added;}}}
  }
  const previousFocus=doc.activeElement,previousCursor=previousFocus&&previousFocus!==element&&typeof previousFocus.selectionStart==='number'?{start:previousFocus.selectionStart,end:previousFocus.selectionEnd}:null;
  const selectionBefore=(doc.defaultView||root.window)?.getSelection?.(),previousRange=previousFocus!==element&&selectionBefore?.rangeCount?selectionBefore.getRangeAt(0).cloneRange():null;
  this.writing=true;
  try{
   element.focus?.({preventScroll:true});
   if(typeof element.value==='string'){element.setSelectionRange?.(start,end);element.selectionStart=start;element.selectionEnd=end;}
   else{const selection=(doc.defaultView||root.window)?.getSelection(),a=atOffset(element,editStart,true),b=editStart===editEnd?a:atOffset(element,editEnd),range=doc.createRange();range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);selection?.removeAllRanges();selection?.addRange(range);}
   const before=inputEvent('beforeinput',replacement);if(element.dispatchEvent(before)===false)return{inserted:false,reason:'EDITOR_REJECTED'};
   let command=false;if(typeof doc.execCommand==='function')command=doc.execCommand('insertText',false,replacement)===true;
   if(!command&&textOf(element)===original){
    if(typeof element.value==='string'){const prototype=element.tagName==='TEXTAREA'?root.HTMLTextAreaElement?.prototype:root.HTMLInputElement?.prototype;let setter=Object.getOwnPropertyDescriptor(prototype||{},'value')?.set;if(!setter&&root.HTMLTextAreaElement&&element instanceof root.HTMLTextAreaElement)setter=Object.getOwnPropertyDescriptor(root.HTMLTextAreaElement.prototype,'value')?.set;if(setter)setter.call(element,value);else element.value=value;}
    else{const selection=(doc.defaultView||root.window)?.getSelection(),range=selection?.rangeCount?selection.getRangeAt(0):null;if(!range||!element.contains(range.startContainer)||!element.contains(range.endContainer))return{inserted:false,reason:'TARGET_SELECTION_LOST'};range.deleteContents();const node=doc.createTextNode(replacement);range.insertNode(node);range.setStartAfter(node);range.collapse(true);selection.removeAllRanges();selection.addRange(range);}
    element.dispatchEvent(inputEvent('input',replacement));
   }
   if(typeof element.value==='string'){element.selectionStart=element.selectionEnd=start+owned.length;element.dispatchEvent(new root.Event('change',{bubbles:true}));}
  }finally{this.writing=false;if(previousFocus&&previousFocus!==element&&previousFocus.isConnected!==false){previousFocus.focus?.({preventScroll:true});if(previousCursor){previousFocus.selectionStart=previousCursor.start;previousFocus.selectionEnd=previousCursor.end;}else if(previousRange){const selection=(doc.defaultView||root.window)?.getSelection?.();selection?.removeAllRanges();selection?.addRange(previousRange);}}}
  // Frameworks may revert a DOM mutation in their next render. Check both immediate and deferred value.
  const persisted=()=>typeof element.value==='string'?textOf(element)===value:visualText(element)===expectedVisual;
  if(!persisted()){this.invalidReason='EDITOR_REVERTED';return{inserted:false,reason:this.invalidReason};}
  await settleEditor(doc,final?this.finalSettleMs:this.settleMs,final);
  if(this.invalidReason||!editable(element)||!persisted()){this.invalidReason=this.invalidReason||(!editable(element)?'TARGET_REMOVED':'EDITOR_REVERTED');return{inserted:false,reason:this.invalidReason};}
  const actual=textOf(element);if(!actual.startsWith(prefix)||!actual.endsWith(suffix)){this.invalidReason='EDITOR_REVERTED';return{inserted:false,reason:this.invalidReason};}
  this.expected=actual;this.expectedVisual=visualText(element);this.applied=actual.slice(start,actual.length-suffix.length);this.currentText=text;this.end=start+this.applied.length;if(final)this.finalized=true;return{inserted:true,reason:'INSERTED',characters:text.length};
 }
}
// Um destino lógico e vários intervalos de escrita ao longo da mesma captura.
// O transcript completo pertence ao card. Texto enviado/editado deixa de pertencer ao escritor.
class SessionInsertion{
 constructor(target,options={}){
  this.target=target;this.options=options;this.doc=target?.document||target?.element?.ownerDocument;
  this.writer=new Insertion(target,options);this.serial=Promise.resolve();this.epoch=0;
  this.seen='';this.meta={};this.sealed='';this.consumedSequence=0;this.removers=[];
  const element=target?.element;
  const identity=['id','name','data-testid','aria-label'].filter(key=>element?.getAttribute?.(key));
  this.signature=element?{tag:element.tagName,strong:identity.some(key=>key==='id'||key==='data-testid'),
   attributes:[...(identity.length?identity:['class']),'role','type','contenteditable'].map(key=>[key,this.attribute(element,key)])}:null;
  this.anchors=[];
  for(let parent=element?.parentElement,depth=0;parent&&parent!==this.doc?.body&&depth<5;parent=parent.parentElement,depth++)this.anchors.push(parent);
  this.editorParent=this.anchors[0]||element?.parentElement||null;
  this.documentUrl=this.doc?.location?.href;
  const tree=element?.getRootNode?.();
  this.editorTree=[9,11].includes(tree?.nodeType)?tree:null;
  this.originalForm=element?.closest?.('form')||null;
  this.formId=this.originalForm?.id||null;
  this.formRoute=this.originalForm?[this.originalForm.action,this.originalForm.method]:null;
  // Root-wide lookup requires an ID proven unique at capture, in the same DOM tree.
  this.editorId=element?.id||null;
  this.rootLookup=!!this.editorId&&this.uniqueId(this.editorId)===element;
  this.bindManual(element);
  if(this.doc?.nodeType===9){
   const listen=(type,fn)=>{this.doc.addEventListener(type,fn,true);this.removers.push(()=>this.doc.removeEventListener(type,fn,true));};
   listen('keydown',event=>{
    const field=this.target.element;
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&(event.target===field||field.contains(event.target)))this.armSend();
   });
   listen('submit',event=>{if(event.target===this.form())this.armSend();});
   listen('beforeinput',event=>{const field=this.candidate();if(field&&(event.target===field||field.contains(event.target)))this.refresh();});
   listen('click',event=>{
    const control=event.target.closest?.('button,input[type="submit"],[role="button"]');
    const scope=this.form()||this.anchors.find(node=>node.isConnected&&node.contains(control));
    if(!control||!scope?.contains(control))return;
    const label=[control.getAttribute('aria-label'),control.getAttribute('title'),control.textContent].filter(Boolean).join(' ').trim();
    this.armSend(control.form===this.form()&&control.type==='submit'||/^(?:send|enviar|submit)(?:\s|$)/i.test(label)?'send':'edit');
   });
   if(typeof root.MutationObserver==='function'){
    this.observer=new root.MutationObserver(()=>{if(!this.disposed&&!this.invalidReason)this.refresh();});
    const anchor=this.anchors.at(-1)||element?.parentElement;
    if(anchor)this.observer.observe(anchor,{subtree:true,childList:true,characterData:true});
   }
  }
  this.lastDraft=this.read(element);
 }
 get settleMs(){return this.writer.settleMs;}
 set settleMs(value){this.options.settleMs=value;this.writer.settleMs=value;}
 attribute(element,key){const value=element.getAttribute?.(key)||'';return key==='class'?value.split(/\s+/).filter(token=>token&&!['ProseMirror-focused','ProseMirror-hideselection'].includes(token)).join(' '):value;}
 form(){return this.target.element?.closest?.('form')||null;}
 read(element=this.target.element){return element?(typeof element.value==='string'?element.value:rangeText(element)):'';}
 clearPending(){this.pending=null;clearTimeout(this.poll);this.poll=null;}
 armSend(kind='send'){
  if(this.disposed||this.invalidReason||!this.read().trim())return;
  this.clearPending();
  this.pending={element:this.target.element,value:this.read(),kind};
  // A ação precisa efetivamente esvaziar/recriar o editor. Enter isolado não é envio.
  Promise.resolve().then(()=>this.refresh());
  let checks=0;
  const poll=()=>{if(!this.pending||this.disposed)return;this.refresh();if(this.pending&&++checks<100)this.poll=setTimeout(poll,100);};
  this.poll=setTimeout(poll,100);
 }
 bindManual(element){
  this.unbindManual?.();
  const before=event=>{
   if(this.writer.writing||this.waitingFor?.writer.writing)return;
   // Edição normal, inclusive Enter de parágrafo e exclusão manual, não confirma envio.
   this.clearPending();
   const writer=this.writer,selected=this.doc?.defaultView?.getSelection?.();
   this.manualAtEdge=writer.hasOwned&&(writer.textControl?element.selectionStart===writer.end:
    selected?.rangeCount&&element.contains(selected.getRangeAt(0).startContainer)&&rangeOffset(element,selected.getRangeAt(0).startContainer,selected.getRangeAt(0).startOffset)===writer.rangeCheckpoint?.offset+writer.applied.length);
  };
  const input=()=>{
   if(this.writer.writing||this.waitingFor?.writer.writing||this.disposed||this.invalidReason)return;
   this.refresh();
   this.clearPending();
   if(this.manualAtEdge||this.writer.invalidReason||!this.writer.textControl&&!this.writer.rangeMatchesOwned(element))this.protectManual();
   this.manualAtEdge=false;
   this.lastDraft=this.read();
  };
  element?.addEventListener?.('beforeinput',before);
  element?.addEventListener?.('input',input);
  this.unbindManual=()=>{element?.removeEventListener?.('beforeinput',before);element?.removeEventListener?.('input',input);};
 }
 pointTarget(element,{start,end=start,caret=false}={}){
  const doc=this.doc,original=textOf(element);
  if(typeof element.value==='string'){
   start??=caret&&typeof element.selectionEnd==='number'?element.selectionEnd:element.value.length;
   return{element,document:doc,original,selectionStart:start,selectionEnd:end??start};
  }
  const selection=editorSelection(element,doc),selected=selection?.rangeCount?selection.getRangeAt(0):null;
  let range;
  if(caret&&selected&&element.contains(selected.endContainer)){range=selected.cloneRange();range.collapse(false);}
  else{const a=atRangeOffset(element,start??rangeText(element).length,true),b=atRangeOffset(element,end??start??rangeText(element).length);range=doc.createRange();range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);}
  return{element,document:doc,original,originalVisual:visualText(element),range,rangeBaseline:{value:rangeText(element),start:rangeOffset(element,range.startContainer,range.startOffset),end:rangeOffset(element,range.endContainer,range.endOffset)},startNode:range.startContainer,endNode:range.endContainer,
   selectionStart:rangeOffset(element,range.startContainer,range.startOffset),selectionEnd:rangeOffset(element,range.endContainer,range.endOffset)};
 }
 replaceWriter(target){
  this.epoch++;this.writer.invalidate('SUPERSEDED');this.writer.dispose();
  Object.assign(this.target,target);
  this.writer=new Insertion(target,this.options);
  this.ownedThrough=0;
  this.bindManual(target.element);
 }
 protectManual({caret=true}={}){
  const seal=!this.manualProtected||this.writer.hasOwned;
  if(seal){
   this.sealed=this.seen;
   this.manualSequence=Number.isSafeInteger(this.meta.sequence)?this.meta.sequence:0;
   this.manualCutSequence=Math.max(this.manualCutSequence||0,this.ownedThrough||0);
   this.requestCut('manual');
  }
  this.manualProtected=true;
  this.replaceWriter(this.pointTarget(this.target.element,{caret}));
 }

 requestCut(kind){
  const token=(this.cutToken||0)+1;
  this.cutToken=token;
  const recovering=!!this.boundaryError;
  const fail=()=>{if(this.cutToken===token)this.boundaryError=kind;};
  const accept=value=>{
   if(this.cutToken!==token)return;
   if(!Number.isSafeInteger(value)||value<0){
    if(recovering)fail();
    return;
   }
   this.boundaryError=null;
   if(kind==='send')this.consumedSequence=Math.max(this.consumedSequence,value);
   else this.manualCutSequence=Math.max(this.manualCutSequence||0,value);
  };
  try{
   const result=(kind==='send'?this.options.onSend:this.options.onManual)?.();
   if(result?.then)this.cutPending=Promise.resolve(result).then(accept,fail);
   else accept(result);
  }catch{fail();}
 }
 uniqueId(id){
  const tree=this.editorTree;
  if(!tree?.querySelectorAll||!root.CSS?.escape)return null;
  const matches=tree.querySelectorAll('#'+root.CSS.escape(id));
  return matches.length===1?matches[0]:null;
 }
 sameForm(element){
  const form=element.closest?.('form')||null;
  return form===this.originalForm||!!form&&this.originalForm?.isConnected===false&&
   !!this.formId&&this.uniqueId(this.formId)===form&&
   form.action===this.formRoute[0]&&form.method===this.formRoute[1];
 }
 candidate(){
  const previous=this.target.element;
  if(previous?.isConnected!==false)return previous;
  const {tag,attributes,strong}=this.signature||{};
  if(!attributes?.some(([,value])=>value))return null;
  const equivalent=element=>editable(element)&&element.tagName===tag&&
   (!this.editorTree||element.getRootNode()===this.editorTree)&&this.sameForm(element)&&
   attributes.every(([key,value])=>this.attribute(element,key)===value);
  const anchor=this.editorParent?.isConnected?this.editorParent:this.anchors.find(node=>node.isConnected);
  if(anchor){
   const nodes=strong&&anchor!==this.editorParent?anchor.querySelectorAll?.('input,textarea,[contenteditable]'):anchor.children;
   const matches=Array.from(nodes||[]).filter(equivalent);
   if(matches.length===1)return matches[0];
   if(matches.length>1)return null;
  }
  // A matching ID outside every surviving anchor is insufficient on its own.
  // A confirmed manual cut or send gives continuity without rewriting the old draft.
  const continuity=this.manualProtected||this.consumedSequence||this.pending||this.originalForm;
  const byId=this.rootLookup&&continuity?this.uniqueId(this.editorId):null;
  return byId&&equivalent(byId)?byId:null;
 }
 refresh(){
  if(this.disposed||this.invalidReason||this.writer.writing)return;
  if(this.documentUrl&&this.doc?.location?.href!==this.documentUrl){this.invalidate('TARGET_DOCUMENT_LOST');return;}
  const previous=this.target.element,element=this.candidate();
  if(!element)return;
  if(!this.sameForm(element)||this.editorTree&&element.getRootNode()!==this.editorTree)return;
  if(element!==previous){
   this.reanchors=(this.reanchors||0)+1;
   this.editorParent=element.parentElement||this.editorParent;
  }
  const value=this.read(element);
  if(this.pending&&this.pending.value.trim()&&!value.trim()){
   // Limpeza observada após a ação: não inicia captura nem envia mensagens por conta própria.
   const kind=this.pending.kind;
   this.clearPending();
   if(kind==='edit'){this.replaceWriter(this.pointTarget(element,{start:0}));this.protectManual();this.lastDraft=value;return;}
   this.sealed=this.seen;this.manualProtected=false;this.manualSequence=0;this.manualCutSequence=0;
   this.consumedSequence=Math.max(this.consumedSequence,this.ownedThrough||0);
   this.requestCut('send');
   if(Number.isSafeInteger(this.meta.sequence))this.consumedSequence=Math.max(this.consumedSequence,this.meta.sequence);
   this.replaceWriter(this.pointTarget(element,{start:0}));
   this.lastDraft=value;this.sentSegments=(this.sentSegments||0)+1;return;
  }
  if(element!==previous){
   const checkpoint=this.writer.textControl?this.writer.expected:this.writer.rangeCheckpoint?.value;
   if(this.writer.hasOwned?value!==checkpoint:value!==this.lastDraft){
    // Mesmo editor lógico, rascunho diferente: protege tudo e retoma só a fala nova.
    this.replaceWriter(this.pointTarget(element));this.protectManual({caret:false});this.lastDraft=value;return;
   }
   const old=this.writer,ownedThrough=this.ownedThrough;
   const start=old.textControl?old.start:old.rangeCheckpoint?.offset??this.target.selectionStart;
   const end=old.hasOwned?start+old.applied.length:this.target.selectionEnd;
   const target=this.pointTarget(element,{start,end});
   this.replaceWriter(target);
   this.ownedThrough=ownedThrough;
   if(old.hasOwned){
    Object.assign(this.writer,{hasOwned:true,applied:old.applied,currentText:old.currentText,expected:old.expected,start,end});
    if(!old.textControl)this.writer.rangeCheckpoint={offset:start,value};
   }
   this.lastDraft=value;
  }
 }
 invalidate(reason='TARGET_DOCUMENT_LOST'){this.invalidReason=reason;this.writer.invalidate(reason);this.clearPending();}
 dispose(){this.disposed=true;this.epoch++;this.writer.invalidate('CANCELLED');this.clearPending();this.observer?.disconnect();this.unbindManual?.();for(const remove of this.removers)remove();this.writer.dispose();}
 editorSnapshot(){return this.writer.editorSnapshot();}
 atAppendPoint(){
  const baseline=this.target.rangeBaseline;
  const start=baseline?.start??this.target.selectionStart,end=baseline?.end??this.target.selectionEnd;
  return start===end&&end===(baseline?.value??this.target.original)?.length;
 }
 followCompleted(previous){
  this.waitingFor=null;
  const element=this.target.element,writer=previous.writer;
  if(!editable(element)||previous.target.element!==element)return false;
  const value=this.read();
  if(value===(this.target.rangeBaseline?.value??this.target.original))return true;
  const expected=writer.textControl?writer.expected:writer.rangeCheckpoint?.value;
  if(!writer.finalized||!writer.hasOwned||value!==expected||previous.manualProtected)return false;
  this.replaceWriter(this.pointTarget(element));
  this.lastDraft=value;
  return true;
 }
 validProjection(text,boundaries){
  if(!Array.isArray(boundaries)||!boundaries.length||boundaries.length>10000)return false;
  let sequence=0,end=0;
  for(const pair of boundaries){
   if(!Array.isArray(pair)||pair.length!==2||!Number.isSafeInteger(pair[0])||pair[0]<=sequence||
    !Number.isSafeInteger(pair[1])||pair[1]<end||pair[1]>text.length)return false;
   [sequence,end]=pair;
  }
  return end===text.length;
 }
 apply(rawText,options={}){
  const run=this.serial.then(()=>this.perform(String(rawText||''),options));
  this.serial=run.catch(()=>{});return run;
 }
 async perform(text,options,retry=true){
  const original={text,options};
  const {final=false,isCurrent=()=>true}=options;
  if(!isCurrent())return{inserted:false,reason:'SUPERSEDED'};
  if(this.invalidReason||this.disposed)return{inserted:false,reason:this.invalidReason||'CANCELLED'};
  this.refresh();
  if(!editable(this.target.element)&&!this.invalidReason){
   // Give a real DOM render gap a small budget. A newer revision supersedes
   // the wait, and the normal path never enters this loop.
   const waitMs=final?800:this.editorTree?240:0,until=Date.now()+waitMs;
   while(Date.now()<until&&!this.disposed&&!this.invalidReason&&isCurrent()&&!editable(this.target.element)){
    await new Promise(resolve=>setTimeout(resolve,40));
    this.refresh();
   }
  }
  if(this.boundaryError&&!final&&isCurrent())this.requestCut(this.boundaryError);
  while(this.cutPending&&isCurrent()&&!this.disposed&&!this.invalidReason){
   const pending=this.cutPending;
   await pending;
   if(this.cutPending===pending)this.cutPending=null;
   if(isCurrent())this.refresh();
  }
  if(!isCurrent()||this.disposed||this.invalidReason)return{inserted:false,reason:this.invalidReason||'SUPERSEDED'};
  if(options.editorTrace)options.editorTrace.editorReanchors=this.reanchors||0;
  if(this.boundaryError)return{inserted:false,reason:'AUDIO_BOUNDARY_UNCONFIRMED'};
  if(!editable(this.target.element))return{inserted:false,reason:'TARGET_REMOVED'};
  if(!this.sameForm(this.target.element)||this.editorTree&&this.target.element.getRootNode()!==this.editorTree)
   return{inserted:false,reason:'EDITOR_REANCHOR_UNSAFE'};
  const protectedSequence=Math.max(this.manualCutSequence||0,this.consumedSequence||0);
  if(options.editorTrace)options.editorTrace.editorProtectedSequence=protectedSequence;
  const projectedBoundaries=options.editorProjectionBoundaries;
  let mappedProjection=false;
  if((options.editorProjection||this.projected)&&(this.manualProtected||this.consumedSequence)){
   if(options.editorProjection&&protectedSequence>0&&this.validProjection(text,projectedBoundaries)){
    mappedProjection=true;
    const hasNew=projectedBoundaries.at(-1)[0]>protectedSequence;
    if(!hasNew)return{inserted:false,reason:this.manualProtected?'MANUAL_EDIT_PRESERVED':'SEGMENT_SENT'};
    options={...options,textBoundaries:projectedBoundaries,joinOffsets:options.editorProjectionJoinOffsets};
   }else{
    // Older senders without ownership metadata may use only the confirmed prefix.
    const boundaries=options.textBoundaries;
    const hasCut=protectedSequence>0&&Array.isArray(boundaries)&&boundaries.some(([sequence])=>sequence===protectedSequence);
    if(!hasCut)return{inserted:false,reason:this.manualProtected?'MANUAL_EDIT_PRESERVED':'EDITOR_REANCHOR_UNSAFE'};
    if(options.editorProjection){
     if(typeof options.confirmedText!=='string')return{inserted:false,reason:'EDITOR_REANCHOR_UNSAFE'};
     text=options.confirmedText;
     if(boundaries.some(([,end])=>!Number.isSafeInteger(end)||end<0||end>text.length))
      return{inserted:false,reason:'EDITOR_REANCHOR_UNSAFE'};
     options={...options,editorProjection:false,partialText:''};
    }
   }
  }
  const through=options.textBoundaries?.at(-1)?.[0]||0;
  if(!final&&this.ownedThrough>through)
   return{inserted:false,reason:'EDITOR_BOUNDARY_PENDING'};
  if(options.editorTrace)options.editorTrace.editorMappedProjection=mappedProjection;
  if(options.editorProjection)this.projected=true;
  let offset=0;
  if(this.consumedSequence){
   const boundaries=options.textBoundaries;
   if(Array.isArray(boundaries)&&boundaries.length){
    const consumed=boundaries.filter(([sequence])=>sequence<=this.consumedSequence).at(-1);
    if(boundaries.at(-1)[0]<this.consumedSequence){this.seen=text;this.meta=options;return{inserted:true,reason:'SEGMENT_SENT',characters:0};}
    offset=consumed?.[1]||0;
   }else if(this.sealed&&text.startsWith(this.sealed))offset=this.sealed.length;
   else{this.seen=text;this.meta=options;return{inserted:true,reason:'SEGMENT_SENT',characters:0};}
  }
  if(this.manualProtected){
   if(this.manualCutSequence){
    const boundaries=options.textBoundaries;
    if(!boundaries?.length||boundaries.at(-1)[0]<this.manualCutSequence){this.seen=text;this.meta=options;return{inserted:false,reason:'MANUAL_EDIT_PRESERVED'};}
    offset=Math.max(offset,boundaries.filter(([sequence])=>sequence<=this.manualCutSequence).at(-1)?.[1]||0);
   }else if(text.startsWith(this.sealed))offset=Math.max(offset,this.sealed.length);
   else{
    const boundary=options.textBoundaries?.find(([sequence])=>sequence===this.manualSequence);
    if(!boundary){this.seen=text;this.meta=options;return{inserted:false,reason:'MANUAL_EDIT_PRESERVED'};}
    offset=Math.max(offset,boundary[1]);this.sealed=text.slice(0,offset);
   }
  }
  // O espaço acrescentado ao compor o cartão pertence à fronteira entre mensagens.
  // Whitespace que veio do próprio segmento continua no editor.
  const anchor=this.writer.textControl?this.writer.start:this.writer.rangeCheckpoint?.offset??this.target.selectionStart;
  const field=this.writer.textControl?this.writer.expected:this.writer.rangeCheckpoint?.value??this.writer.rangeBaseline?.value??this.writer.expected;
  const prefix=field.slice(0,anchor);
  if((!prefix||/\s$/u.test(prefix))&&offset>0&&text[offset]===' '&&
     (options.joinOffsets?.includes(offset)||(offset===options.confirmedText?.length&&options.partialText&&
       text===options.confirmedText+' '+options.partialText&&!/^\s/u.test(options.partialText))))offset++;
  const epoch=this.epoch;
  let fragment=text.slice(offset);
  const tail=this.writer.textControl?this.writer.end:this.writer.rangeCheckpoint?anchor+this.writer.applied.length:this.writer.rangeBaseline?.end;
  if(this.options.separateAtEnd&&fragment&&prefix&&tail===field.length&&!/\s$/u.test(prefix)&&!/^\s/u.test(fragment))fragment=' '+fragment;
  this.seen=text;this.meta=options;
  if(!fragment&&!this.writer.hasOwned)return{inserted:!!this.consumedSequence&&!this.manualProtected,reason:this.manualProtected?'MANUAL_EDIT_PRESERVED':this.consumedSequence?'SEGMENT_SENT':'EMPTY_TEXT',characters:0};
  const result=await this.writer.apply(fragment,{...options,isCurrent:()=>epoch===this.epoch&&isCurrent()});
  if(this.disposed||this.invalidReason)return{inserted:false,reason:this.invalidReason||'CANCELLED'};
  if(!isCurrent())return{inserted:false,reason:'SUPERSEDED'};
  if(retry&&(epoch!==this.epoch||result.reason==='TARGET_REMOVED')){
   const previous=this.target.element;
   this.refresh();
   if(epoch!==this.epoch||previous!==this.target.element)return this.perform(original.text,original.options,false);
  }
  if(epoch!==this.epoch)return{inserted:false,reason:'EDITOR_BOUNDARY_PENDING',characters:0};
  if(result.inserted){
   this.ownedThrough=mappedProjection||options.editorProjection&&this.validProjection(text,projectedBoundaries)?
    projectedBoundaries.at(-1)[0]:0;
   if(!options.editorProjection&&!this.manualProtected&&!this.consumedSequence)this.projected=false;
  }
  this.lastDraft=this.read();
  if(result.reason==='TARGET_CHANGED'&&!this.writer.invalidReason){
   // Uma edição programática sem input é preservada, nunca confundida com rollback/envio.
   this.protectManual();return{inserted:false,reason:'MANUAL_EDIT_PRESERVED'};
  }
  return result;
 }
}

return{pauseCapture,AudioQueue,CaptureRecovery,reserveCapturePacket,retryCaptureRecovery,hasPendingCaptureRecovery,haltCapture,captureRecoveryMessage,ACK_TIMEOUT_MS,timeout,watchCapture,captureFrame,Pcm16Resampler,resampleCapture,finishCaptureAudio,captureTarget,fromDictationHud,reusableTarget,eligibleTarget,controlCanInsert,Insertion,SessionInsertion,textOf};
});
