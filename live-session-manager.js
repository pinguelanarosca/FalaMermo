(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./live-config.js'):root.LiveConfig);if(typeof module==='object'&&module.exports)module.exports=api;else root.LiveSessions=api;})(globalThis,function(config){
'use strict';
const WS='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const STT_WIRE_LIMITS=Object.freeze({highBytes:128*1024,lowBytes:64*1024,pollMs:20,waitMs:2000,closeDrainMs:3000,burstPackets:8});
const PROGRESS_TIMEOUT_MS=10_000;
const wireError=(code,message,details={})=>Object.assign(new Error(message),{code,...details});
const ttsDiagnostics=[];
function rememberDiagnostic(session){if(session.options.mode==='dictation'||!config.caps(session.options.modelId).supportsNarration)return;const snapshot=session.diagnosticSnapshot(),index=ttsDiagnostics.findIndex(item=>item.sessionId===session.id);if(index>=0)ttsDiagnostics.splice(index,1);ttsDiagnostics.push(snapshot);if(ttsDiagnostics.length>12)ttsDiagnostics.shift();}
function getTtsDiagnostics(){return structuredClone(ttsDiagnostics);}
function websocketEndpoint(apiVersion='v1beta'){if(!['v1beta','v1alpha'].includes(apiVersion))throw new Error('Versão Live inválida.');return WS.replace('.v1beta.', '.'+apiVersion+'.');}
async function readMessageData(data){if(typeof data==='string')return data;if(typeof Blob!=='undefined'&&data instanceof Blob)return data.text();if(data instanceof ArrayBuffer||ArrayBuffer.isView(data))return new TextDecoder().decode(data);throw new Error('Formato de mensagem WebSocket Live não suportado.');}
function decodeBase64(value){const raw=atob(value),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;}
function encodeBase64(bytes){let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);}
function classifyLiveError(error){
 const message=String(error?.message||error||''),reason=String(error?.closeReason||'');
 const status=error?.httpStatus||Number(message.match(/\b(400|401|403|404|422|429|500|502|503|529)\b/)?.[1]);
 const detail=[error?.apiStatus,message,reason].join(' ');
 if(error?.cancelled||error?.code==='CANCELLED'||error?.name==='AbortError')return 'CANCELLED';
 if(/invalidated/i.test(detail))return 'INVALIDATED_CONTEXT';
 if(status===429||/quota|resource.exhausted|rate limit/i.test(detail))return 'QUOTA';
 if([401,403].includes(status)||/unauthenticated|permission.denied|api[_ ]key[_ ]invalid|invalid api.?key|api.?key (?:is )?not valid|credentials? (?:missing|invalid)/i.test(detail))return 'AUTH';
 if(status===404||/\bmodels?\b.*(?:not found|not supported|incompatible|unavailable for)/i.test(detail))return 'MODEL';
 if([400,422].includes(status)||[1007,1008].includes(error?.closeCode)||/invalid.argument|invalid setup|payload/i.test(detail))return 'REQUEST';
 if(status>=500||/timeout|goaway/i.test(message)||[1001,1006,1011,1012,1013].includes(error?.closeCode))return 'TRANSIENT';
 return 'NETWORK';
}
function classifySttError(error){
 if(['WS_DRAIN_TIMEOUT','CHUNK_TIMEOUT'].includes(error?.code))return 'TIMEOUT';
 if(error?.code==='BACKPRESSURE')return 'BACKPRESSURE';
 const reason=String(error?.closeReason||'');
 if(error?.closeCode===1008&&!/argument|setup|payload|quota|auth/i.test(reason))return 'POLICY';
 const kind=classifyLiveError(error);
 if(kind!=='NETWORK')return kind;
 return /^WS_(CLOSED|NOT_OPEN|NETWORK_ERROR|SEND_FAILED)$/.test(error?.code||'')||
  /network|websocket|socket|connection/i.test(error?.message||'')?'NETWORK':'UNKNOWN';
}
class LiveSession{
 constructor(manager,options){this.manager=manager;this.options=options.mode==='dictation'?{...options,vad:config.dictationVad(options.modelId,options.vad)}:options;this.id='live-'+Date.now()+'-'+Math.random().toString(36).slice(2);this.ready=false;this.closed=false;this.busy=true;this.lastUsedAt=Date.now();this.resumeHandle=options.resumeHandle||null;this.handler=null;}
 trace(event,extra={}){if(this.options.mode==='dictation'||!config.caps(this.options.modelId).supportsNarration)return;this.protocolLog ||= [];const safeExtra={};for(const key of ['code','readyState'])if(Number.isFinite(extra[key]))safeExtra[key]=extra[key];if(typeof extra.local==='boolean')safeExtra.local=extra.local;if(['IDLE','IN_PROGRESS'].includes(extra.interactionStatus))safeExtra.interactionStatus=extra.interactionStatus;if(typeof extra.mimeType==='string'&&/^audio\/pcm(?:;rate=\d+)?$/.test(extra.mimeType))safeExtra.mimeType=extra.mimeType;const entry={event,at:new Date().toISOString(),elapsedMs:performance.now()-(this.connectStartedAt||performance.now()),phase:this.protocolPhase||'created',readyState:this.socket?.readyState??null,...safeExtra};this.protocolLog.push(entry);if(this.protocolLog.length>40)this.protocolLog.shift();if(globalThis.LiveTtsDiagnostics){try{rememberDiagnostic(this);globalThis.LiveTtsDiagnostics.captureProtocol(getTtsDiagnostics().find(s=>s.sessionId===this.id));}catch{/* Diagnóstico não interfere no protocolo. */}}}
 diagnosticSnapshot(){const safe=value=>JSON.parse(config.redactSecrets(JSON.stringify(value),[this.options.apiKey,...(this.options.apiKeys||[])]));return safe({model:this.options.modelId,keyId:'key#'+(this.options.keyIndex||1),jobId:this.options.jobId||null,blockId:this.options.blockId??null,sessionId:this.id,url:websocketEndpoint(this.options.apiVersion),phase:this.protocolPhase||'created',socketOpen:this.socketOpenMs!==undefined,setupCompleteReceived:this.setupCompleteMs!==undefined,setup:this.sentSetup?config.describeSetup(this.sentSetup,this.options):null,turn:this.sentTurn?config.describeTurn(this.sentTurn,this.options):null,lastSentType:this.lastSentType||null,lastReceivedEvent:this.lastReceivedEvent||null,close:this.closeDetails?{code:this.closeDetails.code,readyState:this.closeDetails.readyState,at:this.closeDetails.at,phase:this.closeDetails.phase,local:this.closeDetails.local}:null,events:this.protocolLog||[]});}
 sttDiagnostic(stage,extra={}){if(this.options.mode!=='dictation')return;try{void globalThis.LiveSttDiagnostics?.emit({jobId:this.options.jobId,scope:'transport',stage,modelId:this.options.modelId,sessionId:this.id,keyLabel:'key#'+(this.options.keyIndex||1),sequence:this.options.blockId,chunkId:this.options.blockId?this.options.jobId+':'+this.options.blockId:undefined,...this.sttSnapshot(),elapsedMs:performance.now()-(this.connectStartedAt||performance.now()),...extra});}catch{/* Somente métricas sanitizadas; nunca interfere na sessão. */}}
 deep(kind,data={},phase='observed',directionSeq){
  const trace=globalThis.DiagnosticsTraceHooks,options=this.options,job=options.jobId;
  if(!trace?.active(job))return;
  const session=trace.alias(job,'session',this.id);
  const replica=Number.isInteger(options.replicaCopy)&&Number.isInteger(options.blockId)?options.blockId*16+options.replicaCopy:undefined;
  const ordinal=directionSeq??data.attemptSeq;
  trace.emit(job,kind,{model:options.modelId,block:options.blockId,copy:options.replicaCopy,...data},
   {phase,directionSeq,refs:{session,block:options.blockId,replica,packet:data.packet,
    request:ordinal?trace.alias(job,'request',(data.direction==='out'||phase==='sent'?'out':'in')+':'+this.id+':'+ordinal):undefined},
    availability:data.policy==='unavailable'?'unavailable':undefined});
 }
 openSocket(){
  const socket=this.socket;
  if(this.closed||socket?.readyState!==1)throw wireError('WS_NOT_OPEN','WebSocket Live indisponível para envio.',{readyState:socket?.readyState});
  return socket;
 }
 sendWire(wire,observation){
  const socket=this.openSocket();
  const deep=globalThis.DiagnosticsTraceHooks?.active(this.options.jobId)===true;
  const ordinal=deep?(this.deepSent=(this.deepSent||0)+1):undefined;
  try{socket.send(wire);}catch(error){
   if(deep)this.deep('wire.frame',{...observation,kind:observation?.kind||'message',direction:'out',wireBytes:wire.length,sizeUnit:'utf16',
    bufferedBytes:socket.bufferedAmount,status:'local-error',code:error?.code,attemptSeq:ordinal});
   if(typeof error?.code==='string')throw error;
   throw wireError('WS_SEND_FAILED','Falha na chamada WebSocket.send(). A entrega é desconhecida.',{cause:error});
  }
  if(deep)this.deep('wire.frame',{...observation,kind:observation?.kind||'message',direction:'out',wireBytes:wire.length,
   sizeUnit:'utf16',bufferedBytes:socket.bufferedAmount,status:'local-send-returned'},'sent',ordinal);
 }
 sendProtocol(type,message){const wire=JSON.stringify(message),deep=globalThis.DiagnosticsTraceHooks?.active(this.options.jobId);
  const turn=deep&&type!=='setup'?message.clientContent?.turns?.[0]?.parts?.[0]?.text:undefined;
  this.sendWire(wire,deep?{kind:type,policy:type==='setup'?'setup-projection':'text-projection',
   text:typeof turn==='string'?config.redactSecrets(turn.slice(0,5621),[this.options.apiKey,...(this.options.apiKeys||[])]):undefined}:undefined);
  if(deep&&type==='setup')this.deep('session.setup',{kind:'effective-setup',...config.traceSetup(message,this.options)},'sent',this.deepSent);
  this.lastSentType=type;if(type==='setup')this.sentSetup=JSON.parse(wire);else this.sentTurn=JSON.parse(wire);this.protocolPhase=type==='setup'?'awaiting-setup-complete':'awaiting-first-pcm';this.trace(type+'-sent');}
 sttSocket(){
  if(!this.ready)throw wireError('WS_NOT_OPEN','Sessão STT Live não está pronta.',{readyState:this.socket?.readyState});
  return this.openSocket();
 }
 // A espera só existe sob pressão. No caminho normal o chamador continua no mesmo turno.
 waitForSttWritable(pcmBytes,signal,stopDeadline=Infinity){
  const {highBytes,lowBytes,pollMs,waitMs}=STT_WIRE_LIMITS;
  const cancelled=()=>signal?.reason??wireError('CANCELLED','Envio STT cancelado.');
  const deadlineError=()=>wireError('WS_DRAIN_TIMEOUT','Prazo local de drenagem do WebSocket STT esgotado; PCM retido para recuperação.');
  const started=performance.now();
  if(signal?.aborted)throw cancelled();
  const socket=this.sttSocket();
  if(started>=stopDeadline)throw deadlineError();
  // Base64 e envelopes ASCII de PCM e activityStart/End.
  const projected=4*Math.ceil(pcmBytes/3)+256;
  if(projected>highBytes)throw wireError('BACKPRESSURE','Pacote excede o limite local do WebSocket STT.');
  this.wsBufferedPeak=Math.max(this.wsBufferedPeak||0,socket.bufferedAmount||0);
  if((socket.bufferedAmount||0)+projected<=highBytes)return;
  const deadline=Math.min(started+waitMs,stopDeadline);
  this.wsDrainWaits=(this.wsDrainWaits||0)+1;
  return new Promise((resolve,reject)=>{
   let timer;
   const finish=error=>{
    clearTimeout(timer);signal?.removeEventListener('abort',abort);
    const elapsed=performance.now()-started;
    this.wsDrainWaitMs=(this.wsDrainWaitMs||0)+elapsed;
    this.wsMaxDrainWaitMs=Math.max(this.wsMaxDrainWaitMs||0,elapsed);
    if(error)reject(error);else resolve();
   };
   const abort=()=>finish(cancelled());
   const poll=()=>{
    try{
     if(signal?.aborted)return abort();
     if(this.sttSocket()!==socket)throw wireError('WS_NOT_OPEN','WebSocket STT substituído durante a drenagem.');
     const remaining=deadline-performance.now();
     this.wsBufferedPeak=Math.max(this.wsBufferedPeak||0,socket.bufferedAmount||0);
     if(remaining<=0)return finish(deadlineError());
     const buffered=socket.bufferedAmount||0;
     if(buffered<=lowBytes&&buffered+projected<=highBytes)return finish();
     timer=setTimeout(poll,Math.min(pollMs,remaining));
    }catch(error){finish(error);}
   };
   signal?.addEventListener('abort',abort,{once:true});
   poll();
  });
 }
 async open(){
  if(this.ready&&!this.closed)return this;
  if(this.opening)return this.opening;
  this.opening=this.connect().finally(()=>{this.opening=null;});
  return this.opening;
 }
 async connect(){
  const route=this.options.mode==='dictation'?'stt':'tts';
   config.assertRouteModel(this.options.modelId,route);
  const builder=route==='stt'?config.buildLiveSttSessionConfig:config.buildLiveSessionConfig;
  // Payload estrutural é validado antes de abrir socket ou consumir outra chave.
  const setup=builder({...this.options,resumeHandle:this.resumeHandle});this.lastSetup=setup;
  const started=performance.now();this.connectStartedAt=started;this.protocolPhase='connecting';this.sentNewSpeech=false;this.closed=false;this.closingSocket=false;this.localClose=false;
  const socket=new WebSocket(websocketEndpoint(this.options.apiVersion)+'?key='+encodeURIComponent(this.options.apiKey));this.socket=socket;this.trace('socket-created');
  if(globalThis.DiagnosticsTraceHooks?.active(this.options.jobId))this.deep('session.state',{kind:'socket-created',
   mode:this.options.mode,slot:globalThis.DiagnosticsTraceHooks.alias(this.options.jobId,'attempt',this.options.keyIndex||1)});
  let openResolve,openReject,setupResolve,setupReject;
  const opened=new Promise((resolve,reject)=>{openResolve=resolve;openReject=reject;});
  const setupDone=new Promise((resolve,reject)=>{setupResolve=resolve;setupReject=reject;});
  // Observa a rejeição mesmo se o socket falhar antes de opened resolver.
  void setupDone.catch(()=>{});
  let openedTimer=setTimeout(()=>openReject(wireError('WS_CONNECT_TIMEOUT','Timeout ao abrir WebSocket Live.')),PROGRESS_TIMEOUT_MS);
  let setupTimer;
  socket.onopen=()=>{clearTimeout(openedTimer);this.socketOpenMs=performance.now()-started;this.protocolPhase='socket-open';this.trace('socket-open');this.deep('session.state',{kind:'socket-open',elapsedMs:this.socketOpenMs});openResolve();};
  let incoming=Promise.resolve(),receivedFrames=0,decodedFrames=0;
  const dictation=this.options.mode==='dictation';
  if(dictation)this.pendingSttResponses=()=>receivedFrames>decodedFrames
   ? {through:receivedFrames,done:incoming}:null;
  const receive=async(event,receivedMs,afterAudioEnd,afterNewSpeech,activitySequence,ordinal,frameSequence,audioBytes)=>{
   if(this.closed)return;
   let msg,wireLength;try{const data=await readMessageData(event.data);if(this.closed)return;wireLength=data.length;msg=JSON.parse(data);}catch(error){
    if(ordinal)this.deep('wire.frame',{kind:'parse-error',wireBytes:wireLength,sizeUnit:'utf16',direction:'in',elapsedMs:receivedMs,policy:'unavailable'},'remote-observed',ordinal);if(this.options.mode==='dictation'){this.sttCounters||={sentChunks:0,sentBytes:0,activityStarts:0,activityEnds:0,streamEnds:0,inputEvents:0,interimEvents:0};this.sttCounters.parseErrors=(this.sttCounters.parseErrors||0)+1;this.sttDiagnostic('message-parse-error');}this.trace('message-parse-error',{error:config.redactSecrets(error.message,[this.options.apiKey])});return;}
   if(ordinal){
    const sc=msg.serverContent, safe=value=>typeof value==='string'?config.redactSecrets(value.slice(0,5621),
     [this.options.apiKey,...(this.options.apiKeys||[])]):undefined;
    this.deep('wire.frame',{kind:msg.setupComplete?'setup-ack':msg.error?'server-error':'message',direction:'in',
     wireBytes:wireLength,sizeUnit:'utf16',policy:'protocol-projection',elapsedMs:receivedMs,
     eventTypes:['setupComplete','serverContent','voiceActivity','usageMetadata','error','goAway','sessionResumptionUpdate','toolCall','toolCallCancellation'].filter(key=>Object.hasOwn(msg,key)),
     hasInput:!!sc?.inputTranscription,hasInterim:!!sc?.interimInputTranscription,hasOutput:!!sc?.outputTranscription,
     text:safe(sc?.inputTranscription?.text??sc?.outputTranscription?.text),text2:safe(sc?.interimInputTranscription?.text),
     turnComplete:sc?.turnComplete,generationComplete:sc?.generationComplete,interrupted:sc?.interrupted,waiting:sc?.waitingForInput,
     tokens:msg.usageMetadata?.totalTokenCount,code:msg.error?.code},'remote-observed',ordinal);
   }
   this.lastReceivedEvent={fields:Object.keys(msg),serverContentFields:Object.keys(msg.serverContent||{})};this.trace('message-received',{fields:this.lastReceivedEvent.fields});
   if(this.options.mode==='dictation'){const m=this.sttCounters||={sentChunks:0,sentBytes:0,activityStarts:0,activityEnds:0,streamEnds:0,inputEvents:0,interimEvents:0};m.serverMessages=(m.serverMessages||0)+1;if(afterAudioEnd){m.messagesAfterEnd=(m.messagesAfterEnd||0)+1;m.firstServerAfterEndMs??=receivedMs;}if(msg.voiceActivity){m.voiceActivityEvents=(m.voiceActivityEvents||0)+1;if(msg.voiceActivity.type==='ACTIVITY_START')m.voiceStarts=(m.voiceStarts||0)+1;if(msg.voiceActivity.type==='ACTIVITY_END')m.voiceEnds=(m.voiceEnds||0)+1;}const sc=msg.serverContent;for(const [field,counter]of [['setupComplete','setupMessages'],['sessionResumptionUpdate','resumptionMessages'],['usageMetadata','usageMessages'],['goAway','goAwayMessages'],['toolCall','toolMessages'],['toolCallCancellation','toolMessages'],['serverContent','serverContentMessages'],['error','errorMessages']])if(msg[field])m[counter]=(m[counter]||0)+1;if(!['setupComplete','sessionResumptionUpdate','usageMetadata','goAway','toolCall','toolCallCancellation','serverContent','voiceActivity','error'].some(field=>msg[field]))m.unknownMessages=(m.unknownMessages||0)+1;if(sc?.modelTurn)m.modelTurnEvents=(m.modelTurnEvents||0)+1;if(sc?.outputTranscription)m.outputEvents=(m.outputEvents||0)+1;if(sc?.inputTranscription){m.inputLineBreaks=(m.inputLineBreaks||0)+(typeof sc.inputTranscription.text==='string'?(sc.inputTranscription.text.match(/\n/g)||[]).length:0);m.inputEvents=(m.inputEvents||0)+1;m.characters=(m.characters||0)+(sc.inputTranscription.text?.length||0);if(sc.inputTranscription.finished)m.inputFinished=true;}if(sc?.interimInputTranscription){m.interimEvents=(m.interimEvents||0)+1;m.interimLineBreaks=(m.interimLineBreaks||0)+(typeof sc.interimInputTranscription.text==='string'?(sc.interimInputTranscription.text.match(/\n/g)||[]).length:0);}
    const now=performance.now(),control=!sc||sc.turnComplete||sc.generationComplete||sc.interrupted||sc.waitingForInput||sc.interactionStatus||sc.inputTranscription||sc.interimInputTranscription;if(control||!this.lastSttDiagnosticAt||now-this.lastSttDiagnosticAt>=1000){this.lastSttDiagnosticAt=now;this.sttDiagnostic('server-message',{serverEventTypes:Object.keys(msg),serverContentTypes:Object.keys(sc||{}),elapsedMs:receivedMs,afterAudioEnd,afterNewSpeech,hasFinal:Boolean(sc?.inputTranscription),hasInterim:Boolean(sc?.interimInputTranscription),
     hasStartOffset:sc?.inputTranscription?Object.hasOwn(sc.inputTranscription,'startOffset'):undefined,
     hasEndOffset:sc?.inputTranscription?Object.hasOwn(sc.inputTranscription,'endOffset'):undefined,
     inputFinished:sc?.inputTranscription?.finished,setupComplete:this.setupCompleteMs!==undefined||!!msg.setupComplete,voiceActivity:msg.voiceActivity?.type,interactionStatus:sc?.interactionStatus,turnComplete:sc?.turnComplete,generationComplete:sc?.generationComplete,interrupted:sc?.interrupted,waitingForInput:sc?.waitingForInput});}
   }
   if(msg.serverContent?.interactionStatus)this.trace('interaction-status',{interactionStatus:msg.serverContent.interactionStatus});
   if(msg.sessionResumptionUpdate)this.resumeHandle=msg.sessionResumptionUpdate.resumable?msg.sessionResumptionUpdate.newHandle||null:null;
   if(msg.setupComplete){clearTimeout(setupTimer);this.setupCompleteMs=performance.now()-started;this.ready=true;this.protocolPhase='ready';this.trace('setup-complete');setupResolve();}
   if(msg.goAway){this.retiring=true;this.manager.onGoAway?.(this,msg.goAway.timeLeft);}
   if(this.options.mode==='dictation'){
    if(msg.serverContent||msg.voiceActivity||msg.usageMetadata)this.handler?.(msg,{afterAudioEnd,afterNewSpeech,activitySequence,frameSequence,audioBytes,receivedAt:performance.timeOrigin+started+receivedMs});
   }else if(msg.serverContent)this.handler?.(msg);
   if(msg.error){const error=wireError('WS_REMOTE_ERROR',String(msg.error.message||msg.error.status||'Erro Live.'));error.httpStatus=Number(msg.error.code)>=100?Number(msg.error.code):undefined;error.apiStatus=msg.error.status;if(this.options.mode==='dictation'){for(const detail of msg.error.details||[]){if(typeof detail.retryDelay==='string'&&/^\d+(?:\.\d+)?s$/.test(detail.retryDelay))error.retryAfterMs=Math.min(86400000,parseFloat(detail.retryDelay)*1000);}}this.trace('server-error',{code:error.httpStatus||null,error:config.redactSecrets(error.message,[this.options.apiKey])});setupReject(error);this.fail(error);}
  };
  socket.onmessage=event=>{
   const receivedMs=performance.now()-started,afterAudioEnd=!this.audioActivity&&this.sttCounters?.audioEndMs!==undefined;
   const afterNewSpeech=this.sentNewSpeech,activitySequence=this.audioActivitySequence;
   const audioBytes=this.sttCounters?.sentBytes||0,frameSequence=dictation?++receivedFrames:undefined;
   const ordinal=globalThis.DiagnosticsTraceHooks?.active(this.options.jobId)?(this.deepReceived=(this.deepReceived||0)+1):undefined;
   incoming=incoming.then(()=>receive(event,receivedMs,afterAudioEnd,afterNewSpeech,activitySequence,ordinal,frameSequence,audioBytes))
    .catch(error=>this.fail(error)).finally(()=>{if(dictation)decodedFrames=frameSequence;});
  };
  socket.onerror=()=>{const error=wireError('WS_NETWORK_ERROR','Falha de rede no WebSocket Live.');this.trace('socket-error');this.deep('session.state',{kind:'socket-error',reason:'network'});openReject(error);setupReject(error);this.fail(error);};
  const finishClose=event=>{
   const phase=this.protocolPhase,reason=config.redactSecrets(String(event.reason||''),[this.options.apiKey]);
   this.closeDetails={code:event.code,reason,readyState:socket.readyState,at:new Date().toISOString(),phase,local:this.localClose===true};
   this.trace('socket-close',this.closeDetails);
   this.deep('session.state',{kind:'socket-close',code:event.code,reason:this.localClose?'local':'remote',status:phase});
   this.sttDiagnostic('socket-close',{closeCode:event.code,localClose:this.localClose===true});
   rememberDiagnostic(this);
   const error=wireError('WS_CLOSED','WebSocket Live fechado ('+event.code+')'+(reason?': '+reason:'.'),
    {closeCode:event.code,closeReason:reason,protocolPhase:phase,lastSentType:this.lastSentType,protocol:this.diagnosticSnapshot()});
   openReject(error);setupReject(error);this.fail(error);
  };
  socket.onclose=event=>{
   if(!this.localClose){
    // The last turnComplete can still be queued behind an asynchronous Blob read.
    this.retiring=true;
    void incoming.then(()=>finishClose(event));
   }else finishClose(event);
  };
  try{
   await opened;
   setupTimer=setTimeout(()=>setupReject(wireError('WS_SETUP_TIMEOUT','Timeout Live aguardando setupComplete.')),PROGRESS_TIMEOUT_MS);
   this.sendProtocol('setup',setup);
   await setupDone;
   return this;
  }catch(error){this.deep('session.state',{kind:'open-failure',reason:classifyLiveError(error),status:this.protocolPhase});
   error.protocol ||= this.diagnosticSnapshot();rememberDiagnostic(this);this.close();throw error;}
  finally{clearTimeout(openedTimer);clearTimeout(setupTimer);}
 }
 fail(error){this.ready=false;this.closed=true;this.handler?.({error:{message:error.message,cause:error}});this.manager.retire(this);}
 async sendTurn(text,onMessage,signal,{collectPcm=true}={}){
  if(this.closed)throw Error('WebSocket Live fechado antes do turno.');
  await this.open();if(signal?.aborted)throw signal.reason;
  if(this.closed||this.socket.readyState!==1)throw Error('WebSocket Live fechado antes do turno.');
  this.busy=true;this.lastUsedAt=Date.now();
  const chunks=[],transcript=[],audioTranscript=[],started=performance.now();let firstAudio=null,firstText=null,settled=false,timer;
  const result=new Promise((resolve,reject)=>{
   const finish=error=>{
    if(settled)return;
    settled=true;
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
    this.handler=null;
    this.lastUsedAt=Date.now();
    this.trace(error?'turn-error':'turn-complete');
    rememberDiagnostic(this);
    if(error){reject(error);this.manager.retire(this);return;}
    // The caller still owns the session until manager.release().
    resolve({
     chunks,text:(audioTranscript.length?audioTranscript:transcript).join('').trim(),
     ...(this.options.verbatimSelection&&audioTranscript.length?{audioTranscription:audioTranscript.join('')}:{}),
     metrics:{socketOpen:this.socketOpenMs,setupComplete:this.setupCompleteMs,
      firstAudio:firstAudio===null?null:firstAudio-started,firstText:firstText===null?null:firstText-started,
      turnComplete:performance.now()-started}
    });
   };
   const abort=()=>finish(Object.assign(new Error('Turno Live cancelado.'),{cancelled:true}));
   signal?.addEventListener('abort',abort,{once:true});
   const watchProgress=(started=false)=>{
    clearTimeout(timer);
    timer=setTimeout(()=>finish(wireError(started?'WS_PROGRESS_TIMEOUT':'WS_FIRST_RESULT_TIMEOUT',
     started?'Timeout sem progresso do turno Live.':'Timeout aguardando o primeiro resultado Live.')),PROGRESS_TIMEOUT_MS);
   };
   watchProgress();
   this.handler=msg=>{
    if(msg.error){finish(msg.error.cause||new Error(msg.error.message||'Erro Live.'));return;}
    const sc=msg.serverContent;if(!sc)return;
    if(sc.interrupted){finish(wireError('WS_STREAM_INTERRUPTED','Fluxo Live interrompido pelo servidor.'));return;}
    const expectsAudio=this.options.mode==='narration';
    for(const part of sc.modelTurn?.parts||[]){
     if(settled)return;
     const inline=part.inlineData||part.inline_data;
     if(inline?.data){
      if(firstAudio===null){
       firstAudio=performance.now();
       this.protocolPhase='streaming';
       this.trace('first-pcm',{mimeType:inline.mimeType||inline.mime_type});
      }
      const bytes=decodeBase64(inline.data);
      if(expectsAudio&&bytes.byteLength)watchProgress(true);
      if(collectPcm)chunks.push(bytes);
      onMessage?.({type:'pcm',bytes,mimeType:inline.mimeType||inline.mime_type||'audio/pcm;rate=24000'});
     }
     if(settled)return;
     if(part.text&&!part.thought){
      if(firstText===null)firstText=performance.now();
      if(!expectsAudio)watchProgress(true);
      transcript.push(part.text);
      onMessage?.({type:'text',text:part.text});
     }
    }
    if(sc.outputTranscription?.text){if(!expectsAudio)watchProgress(true);if(firstText===null)firstText=performance.now();audioTranscript.push(sc.outputTranscription.text);onMessage?.({type:'text',text:sc.outputTranscription.text});}
    const requiresIdle=config.caps(this.options.modelId).requiresInteractionIdle;
    if(requiresIdle?sc.interactionStatus==='IDLE':sc.turnComplete||sc.interactionStatus==='IDLE')finish();
   };
   try{this.sendProtocol('turn',config.buildLiveTurnMessage(text,this.options));}catch(error){finish(error);}
  });
  return result;
 }
 sttSnapshot(){
  return {...this.sttCounters,websocketEnqueuedBytes:this.sttCounters?.sentBytes||0,
   wsDrainWaits:this.wsDrainWaits||0,wsDrainWaitMs:this.wsDrainWaitMs||0,wsMaxDrainWaitMs:this.wsMaxDrainWaitMs||0,wsBufferedPeak:this.wsBufferedPeak||0,
   setupComplete:this.setupCompleteMs!==undefined,inputTranscriptionConfigured:!!this.lastSetup?.setup?.inputAudioTranscription,
   socketOpen:this.ready&&!this.closed&&this.socket?.readyState===1,bufferedAmount:this.socket?.bufferedAmount||0,
   vad:this.options.vad?.disabled===true?'manual':'automatic',closeCode:this.closeDetails?.code};
 }
 sttWriteRoom(wireBytes){
  const socket=this.sttSocket();
  if((socket.bufferedAmount||0)+wireBytes>STT_WIRE_LIMITS.highBytes)throw wireError('BACKPRESSURE','Limite local do WebSocket STT atingido.');
 }
 sttAcceptedWire(wire,observation){
  this.sendWire(wire,observation);
  this.wsBufferedPeak=Math.max(this.wsBufferedPeak||0,this.socket?.bufferedAmount||0);
 }
 sendAudio(bytes,sampleRate=16000,hasNewSpeech=false,packetSequence){
  this.sttSocket();
  if(sampleRate!==16000||!bytes.byteLength||bytes.byteLength%2)throw Object.assign(new Error('STT exige PCM Int16 LE mono não vazio a 16000 Hz.'),{httpStatus:400});
  const audio=JSON.stringify(config.buildLiveAudioMessage(encodeBase64(bytes),sampleRate));
  const start=this.options.vad?.disabled===true&&!this.audioActivity?JSON.stringify({realtimeInput:{activityStart:{}}}):'';
  this.sttWriteRoom(audio.length+start.length);
  const m=this.sttCounters||={sentChunks:0,sentBytes:0,activityStarts:0,activityEnds:0,streamEnds:0,inputEvents:0,interimEvents:0};
  const deep=globalThis.DiagnosticsTraceHooks?.active(this.options.jobId);
  if(start){this.sttAcceptedWire(start,deep?{kind:'activity-start',policy:'known-envelope'}:undefined);this.audioActivity=true;m.activityStarts++;this.audioActivitySequence=m.activityStarts;}
  this.sttAcceptedWire(audio,deep?{kind:'pcm',packet:packetSequence,pcmBytes:bytes.byteLength,rateHz:sampleRate,
   encoding:'base64',policy:Number.isSafeInteger(packetSequence)?'pcm-reference':'unavailable'}:undefined);
  if(hasNewSpeech)this.sentNewSpeech=true;
  m.sentChunks++;m.sentBytes+=bytes.byteLength;
  const now=performance.now()-this.connectStartedAt;
  if(m.lastAudioMs!==undefined){
   const interval=Math.max(0,now-m.lastAudioMs);
   m.sendIntervalMinMs=Math.min(m.sendIntervalMinMs??interval,interval);m.sendIntervalMaxMs=Math.max(m.sendIntervalMaxMs||0,interval);
  }
  m.firstAudioMs??=now;m.lastAudioMs=now;m.pcmDurationMs=m.sentBytes/32;
 }
 endAudio(){
  this.sttSocket();
  const manual=this.options.vad?.disabled===true;
  if(manual&&!this.audioActivity)return;
  const wire=JSON.stringify({realtimeInput:manual?{activityEnd:{}}:{audioStreamEnd:true}});
  this.sttWriteRoom(wire.length);
  this.sttAcceptedWire(wire,globalThis.DiagnosticsTraceHooks?.active(this.options.jobId)
   ?{kind:manual?'activity-end':'stream-end',policy:'known-envelope'}:undefined);
  const m=this.sttCounters||={sentChunks:0,sentBytes:0,activityStarts:0,activityEnds:0,streamEnds:0,inputEvents:0,interimEvents:0};
  if(manual)m.activityEnds++;else m.streamEnds++;
  m.audioEndMs=performance.now()-this.connectStartedAt;m.messagesAfterEnd=0;this.audioActivity=false;this.sttDiagnostic('activity-end');
 }
 close(){this.closed=true;this.ready=false;try{if(this.socket&&this.socket.readyState<2&&!this.closingSocket){this.closingSocket=true;this.localClose=true;this.socket.close(1000,'idle');}}catch{}}
}
async function openWithSignal(session,signal){if(!signal)return session.open();let abort;try{return await Promise.race([session.open(),new Promise((_,reject)=>{abort=()=>{session.manager.retire(session);reject(signal.reason||Object.assign(Error('Ditado cancelado.'),{cancelled:true}));};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();})]);}finally{signal.removeEventListener('abort',abort);}}
class LiveSessionManager{
 constructor(){this.pool=new Map();this.resumeHandles=new Map();this.credentials=new Map();this.credentialSequence=0;this.ttl=config.DEFAULTS.liveSessionIdleTtl;this.timer=setInterval(()=>this.sweep(),10000);}
 key(o){const slot=o.keyIndex||1;let identity=this.credentials.get(slot);if(!identity||identity.value!==o.apiKey){identity={value:o.apiKey,id:++this.credentialSequence};this.credentials.set(slot,identity);}return [o.reservationId||'',o.modelId,o.keyIndex,identity.id,o.voiceName||'',o.verbatimSelection===true?'verbatim-selection':o.mode==='narration'&&o.literalSelection===true?'literal-selection':o.mode||'',o.thinkingLevel||'',o.thinkingBudget??'',Boolean(o.outputTranscription),o.systemInstruction||'',JSON.stringify(o.vad||{}),JSON.stringify(o.customVocabulary||[]),o.jsonMode||'panel',JSON.stringify(o.advancedJson||null),o.smartTranscription!==false,JSON.stringify(o.languageCodes||[])].join('|');}
 async acquire(options){config.assertRouteModel(options.modelId,options.mode==='dictation'?'stt':'tts');this.ttl=options.liveSessionIdleTtl||this.ttl;const key=this.key(options),list=this.pool.get(key)||[];let session=options.mode==='dictation'?null:list.find(s=>!s.busy&&!s.closed&&!s.retiring);if(!session){session=new LiveSession(this,{...options,resumeHandle:options.mode==='dictation'?options.resumeHandle||null:options.reservationId?null:this.resumeHandles.get(key)||null});list.push(session);this.pool.set(key,list);}session.options.jobId=options.jobId;session.options.blockId=options.blockId;session.options.agentId=options.agentId;session.busy=true;try{await openWithSignal(session,options.signal);return session;}catch(error){this.retire(session);this.resumeHandles.delete(key);throw error;}}
 release(session){session.busy=false;session.lastUsedAt=Date.now();if(session.retiring)this.retire(session);}
 retire(session){session.close();for(const [key,list] of this.pool){if(list.includes(session)&&session.resumeHandle&&session.options.mode!=='dictation'&&!session.options.reservationId)this.resumeHandles.set(key,session.resumeHandle);const next=list.filter(s=>s!==session);if(next.length)this.pool.set(key,next);else this.pool.delete(key);}}
 releaseReservation(id){
  for(const list of this.pool.values())for(const session of [...list]){
   if(session.options.reservationId===id)this.retire(session);
  }
 }
 onGoAway(session){if(!session.busy)this.retire(session);}
 sweep(){const now=Date.now();for(const list of this.pool.values())for(const s of [...list])if(!s.busy&&now-s.lastUsedAt>this.ttl)this.retire(s);}
 closeAll(){for(const list of this.pool.values())for(const s of list)s.close();this.pool.clear();this.resumeHandles.clear();this.credentials.clear();clearInterval(this.timer);}
}
return{LiveSession,LiveSessionManager,STT_WIRE_LIMITS,classifyLiveError,classifySttError,decodeBase64,encodeBase64,websocketEndpoint,readMessageData,getTtsDiagnostics};
});
