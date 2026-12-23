(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.LiveSttDiagnostics=api;})(globalThis,function(root){
'use strict';
const STORAGE_KEY='liveSttDiagnosticsV1',TTL=86400000,MAX_JOBS=8,MAX_EVENTS=40;
const MAX_SEGMENTS=32,MAX_SESSIONS=64;
const stages=new Set(['starting','microphone-open','worklet-ready','capture-running','capture-progress','capture-stopping','capture-released','setup-complete','audio-sent','input-transcription','input-interim','server-event','server-message','message-parse-error','socket-close','turn-complete','activity-end','final','error','cancelled','inserted','insertion-failed','queue-draining','awaiting-gemini','flush-timeout','ack-timeout','inserting','transform-start','transform-complete','event-delivery-error']);
for(const stage of ['chunk-created','chunk-queued','chunk-send','chunk-response','chunk-merge','chunk-error','vad-silence'])stages.add(stage);
stages.add('wire-closed');
for(const stage of ['connecting','first-pcm','consolidated'])stages.add(stage);
for(const stage of ['capture-ending','capture-state','session-ending'])stages.add(stage);
for(const stage of ['chunk-unresolved','chunk-no-speech','chunk-degraded','session-resuming','session-resumed','session-remote-wait'])stages.add(stage);
for(const stage of ['editor-dispatch','editor-apply','editor-ack','editor-delivery-missed','editor-delivery-exhausted'])stages.add(stage);
const enums={scope:['capture','transport','result'],contextState:['running','suspended','closed','interrupted'],trackState:['live','ended'],vad:['manual','automatic'],voiceActivity:['ACTIVITY_START','ACTIVITY_END','TYPE_UNSPECIFIED'],interactionStatus:['IDLE','IN_PROGRESS'],outcome:['NO_CAPTURE','CAPTURE_NOT_SENT','NO_TRANSCRIPTION','INTERIM_ONLY','TIMEOUT','CONNECTION','CANCELLED','INVALIDATED_CONTEXT','FINAL','INSERTED','INSERTION_FAILED'],modelId:['gemini-3.5-transcribe-live','gemini-3.8-live','gemini-3.8-live-extended-thinking','gemini-3.1-flash-live-preview','gemini-2.5-flash-native-audio-preview-12-2025']};
for(const stage of ['vad-selected','vad-ready','vad-fallback','vad-decision','vad-recovered'])stages.add(stage);
enums.verification=['OBSERVED','CONFIRMED','REVERTED','UNVERIFIED'];
enums.detector=['hybrid','rms','dual'];
enums.vadFallbackReason=['prepare','not-ready','backpressure','deadline','analysis','manual','recovered','recovery-failed','buffer-limit','preserving'];
enums.vadFailureCode=['VAD_CAPTURE_MISSING','VAD_ORIGIN','VAD_SEQUENCE','VAD_PCM','VAD_OPERATION','VAD_HOST_ERROR','VAD_WORKER_DISPOSED','VAD_WORKER_ERROR','VAD_CANCELLED'];
const numbers=['sourceRate','sampleRate','trackSampleRate','trackChannels','capturedFrames','captureChunks','capturedBytes','ackChunks','ackBytes','peak','maxRms','signalSamples','pcmSamples','pcmPeak','pcmMaxRms','pcmSignalSamples','nonFiniteSamples','receivedChunks','receivedBytes','sentChunks','sentBytes','bufferedAmount','activityStarts','activityEnds','streamEnds','closeCode','serverMessages','messagesAfterEnd','setupMessages','resumptionMessages','usageMessages','goAwayMessages','toolMessages','serverContentMessages','errorMessages','unknownMessages','parseErrors','voiceActivityEvents','voiceStarts','voiceEnds','modelTurnEvents','outputEvents','inputEvents','interimEvents','characters','sequence','elapsedMs','firstAudioMs','lastAudioMs','audioEndMs','firstServerAfterEndMs','sendIntervalMinMs','sendIntervalMaxMs','pcmDurationMs'];
numbers.push('vadSequence','vadElapsedMs','tenFrames','tenMaxProbability','sileroProbability','tenProbability','dualConfirmations','dualRejections','deadlines','recoveries');
numbers.push('vadSequenceStart','vadSequenceEnd','voicedPacketMs','basePacketMs','rescuePacketMs','rmsPacketMs','analyzedFrames','hybridFrames','rescueFrames','sileroMaxProbability','inputLineBreaks','interimLineBreaks','textLineBreaks');
numbers.push('queuedChunks','queuedBytes','pendingChunks','pendingBytes','forwardedChunks','forwardedBytes','ackTimeouts','flushTimeouts','queueWaitMs','maxQueueWaitMs','insertionAttempts','transformDurationMs');
numbers.push('startMs','endMs','durationMs','overlapMs','latencyMs','meanChunkLatencyMs','skippedSilenceMs');
numbers.push('retainedBytes','websocketEnqueuedBytes','wireCopyBytes','wsDrainWaits','wsDrainWaitMs','wsMaxDrainWaitMs','wsBufferedPeak','peakWirePackets','peakWirePcmBytes','pendingWirePackets','pendingWireBytes','maxWireQueueWaitMs','httpStatus');
enums.transportErrorCode=['WS_NOT_OPEN','WS_SEND_FAILED','WS_NETWORK_ERROR','WS_CLOSED','WS_REMOTE_ERROR','WS_DRAIN_TIMEOUT','BACKPRESSURE','CHUNK_TIMEOUT','STT_TPM_LIMIT','STT_ACCOUNT_UNAVAILABLE','CANCELLED','RECOVERY_STORAGE','RECOVERY_LIMIT'];
numbers.push('socketOpenMs','setupCompleteMs','admissionMs','firstPcmMs','firstResponseMs','firstInsertionMs','insertionDurationMs','confirmationWaitMs','stopToFinalMs','revision','editorReceivedMs','publicationToEditorMs','dispatchToEditorMs');
enums.cutReason=['silence','maximum','manual','finalization'];enums.status=['streaming','closed','final'];enums.insertionMode=['final','realtime'];
enums.outcome.push('ACK_TIMEOUT','FLUSH_TIMEOUT','TARGET_CHANGED','TARGET_REMOVED','TARGET_DOCUMENT_LOST','EDITOR_REVERTED','EVENT_DELIVERY_FAILED','TRANSFORM_TIMEOUT');
enums.outcome.push('BACKPRESSURE','CHUNK_TIMEOUT','NO_SPEECH');
enums.outcome.push('RECOVERY_STORAGE','REMOTE_EMPTY','UNCERTAIN','TRANSPORT_ERROR');numbers.push('unresolved','copy');
enums.stopReason=['user-stop','user-cancel','origin-lost','context-invalidated','startup-error','queue-error','ack-timeout','flush-error','chunk-timeout','backpressure','socket-error','transport-error','microphone-ended','worklet-error','context-closed','final-result','remote-cancel'];
enums.stopReason.push('recovery-storage','recovery-limit','capture-stalled');
numbers.push('physicalFrames','missingInputFrames','captureGapMs','candidateBytes','discardedCandidateBytes');
enums.errorKind=['CANCELLED','INVALIDATED_CONTEXT','QUOTA','AUTH','REQUEST','MODEL','TRANSIENT','NETWORK','POLICY','UNKNOWN','TIMEOUT','BACKPRESSURE'];
enums.scope.push('editor');
enums.editorReason=['INSERTED','UNCHANGED','ALREADY_INSERTED','EMPTY_TEXT','WAITING_FINAL','WAITING_PREVIOUS','SUPERSEDED','CANCELLED',
 'TARGET_CHANGED','TARGET_REMOVED','TARGET_DOCUMENT_LOST','TARGET_SELECTION_LOST','EDITOR_REJECTED','EDITOR_REVERTED',
 'EDITOR_UNSUPPORTED_TEXT','EDITOR_BOUNDARY_PENDING','EDITOR_REANCHOR_UNSAFE','EDITOR_MAX_LENGTH','AUDIO_BOUNDARY_UNCONFIRMED','SEGMENT_SENT','MANUAL_EDIT_PRESERVED','EDITOR_ERROR','FINAL_ALREADY_APPLIED','ORIGIN_LOST','EDITOR_ACK_MISSING','EDITOR_ACK_MISMATCH','EDITOR_ACK_TIMEOUT','EDITOR_MESSAGE_FAILED'];
numbers.push('appliedRevision','ackRevision','publishedRevision','deliveryAttempt','editorReanchors','editorProtectedSequence');
const booleans=['chunked','transform','finalInsertion','whileRecording','trackMuted','trackEnabled','microphoneOpened','workletReady','nodesConnected','released','setupComplete','inputTranscriptionConfigured','turnComplete','inputFinished','generationComplete','interrupted','waitingForInput','afterAudioEnd','localClose','inserted','flushAcknowledged','socketOpen','insertionVerified','provisional'];
booleans.push('editorMappedProjection','editorResumed','echoCancellation','noiseSuppression','autoGainControl','ackAccepted','projection','incomplete','afterNewSpeech','hasFinal','hasInterim','hasStartOffset','hasEndOffset');
const serverTypes=['setupComplete','sessionResumptionUpdate','usageMetadata','goAway','toolCall','toolCallCancellation','serverContent','voiceActivity','error'],contentTypes=['inputTranscription','interimInputTranscription','outputTranscription','modelTurn','turnComplete','generationComplete','interrupted','waitingForInput','interactionStatus'];
function sanitizeEditorSnapshot(snapshot){
 if(!snapshot||typeof snapshot!=='object')return undefined;
 const safe={};
 if(['input','textarea','contenteditable'].includes(snapshot.kind))safe.kind=snapshot.kind;
 if(enums.editorReason.includes(snapshot.invalidReason))safe.invalidReason=snapshot.invalidReason;
 for(const key of ['fieldCharacters','fieldLineBreaks','ownedCharacters','ownedStart','ownedEnd','selectionStart','selectionEnd','writes','rebinds','externalInputs']){
  if(Number.isSafeInteger(snapshot[key])&&snapshot[key]>=0&&snapshot[key]<=1e9)safe[key]=snapshot[key];
 }
 for(const key of ['connected','editable','focused','hasOwned','ownedMatches','valueMatches','rangeAttached','singleTextNode','selectionInside','selectionCollapsed','lastInputTrusted']){
  if(typeof snapshot[key]==='boolean')safe[key]=snapshot[key];
 }
 return safe;
}
function sanitize(packet){
 if(!packet||!/^((options-stt-)?[0-9a-f-]{36})$/i.test(packet.jobId||'')||!stages.has(packet.stage)||!enums.scope.includes(packet.scope))return null;
 const out={jobId:packet.jobId,stage:packet.stage,scope:packet.scope};
 if(/^key#[1-9]$/.test(packet.keyLabel||''))out.keyLabel=packet.keyLabel;
 if(/^live-\d{13}-[a-z0-9]{1,20}$/.test(packet.sessionId||''))out.sessionId=packet.sessionId;
 if(typeof packet.chunkId==='string'&&Number.isInteger(packet.sequence)&&packet.sequence>0&&packet.chunkId===packet.jobId+':'+packet.sequence)out.chunkId=packet.chunkId;
 for(const [key,values]of Object.entries(enums))if(values.includes(packet[key]))out[key]=packet[key];
 for(const key of numbers)if(typeof packet[key]==='number'&&Number.isFinite(packet[key])&&packet[key]>=0&&packet[key]<=1e12)out[key]=packet[key];
 for(const key of booleans)if(typeof packet[key]==='boolean')out[key]=packet[key];
 if(out.scope==='editor')for(const key of ['before','after']){
  const snapshot=sanitizeEditorSnapshot(packet[key]);if(snapshot)out[key]=snapshot;
 }
 for(const [key,allowed]of [['serverEventTypes',serverTypes],['serverContentTypes',contentTypes]])if(Array.isArray(packet[key]))out[key]=[...new Set(packet[key].filter(value=>allowed.includes(value)))].slice(0,allowed.length);
 return out;
}
function mark(jobId,stage,details={}){
 root.FalaDiagnostics?.event({component:'stt',category:'lifecycle',stage,jobId,details:{timelineAt:Date.now(),...details}});
}
function observe(capture,input,bytes){const m=capture.metrics||={capturedFrames:0,captureChunks:0,capturedBytes:0,ackChunks:0,ackBytes:0,signalSamples:0,peak:0,maxRms:0};if(bytes.byteLength&&m.firstPcmMs===undefined){
 const timelineAt=Date.now();
 m.firstPcmMs=timelineAt-(capture.startedAt??timelineAt);
 mark(capture.jobId,'stt-first-capture',{timelineAt,captureStartedAt:capture.startedAt});
 }let sum=0;for(const sample of input){const finite=Number.isFinite(sample),value=finite?sample:0;if(!finite)m.nonFiniteSamples=(m.nonFiniteSamples||0)+1;sum+=value*value;m.peak=Math.max(m.peak,Math.abs(value));if(Math.abs(value)>.005)m.signalSamples++;}m.capturedFrames+=input.length;m.captureChunks++;m.capturedBytes+=bytes.byteLength;m.maxRms=Math.max(m.maxRms,input.length?Math.sqrt(sum/input.length):0);
 const pcm=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),samples=Math.floor(bytes.byteLength/2);let pcmSum=0;m.pcmSignalSamples||=0;for(let i=0;i<samples;i++){const value=pcm.getInt16(i*2,true)/32768;pcmSum+=value*value;m.pcmPeak=Math.max(m.pcmPeak||0,Math.abs(value));if(Math.abs(value)>.005)m.pcmSignalSamples++;}m.pcmSamples=(m.pcmSamples||0)+samples;m.pcmMaxRms=Math.max(m.pcmMaxRms||0,samples?Math.sqrt(pcmSum/samples):0);
 const trace=root.DiagnosticsTraceHooks;
 if(trace?.active(capture.jobId)){
  if(!capture.traceMicSnapshot){capture.traceMicSnapshot=true;trace.microphone(capture,'effective-at-first-observation',1);}
  trace.pcm(capture.jobId,bytes,{frames:m.captureChunks,start:m.pcmSamples-samples,sourceSamples:input.length,
   sourceStart:m.capturedFrames-input.length,sourceEnd:m.capturedFrames,sequence:capture.traceFrame?.sequence,renderFrame:capture.traceFrame?.frame,
   final:capture.traceFrame?.final});
  trace.pcm(capture.jobId,input,{kind:'origin-pcm',frames:m.captureChunks,start:m.capturedFrames-input.length,
   rateHz:capture.context?.sampleRate,sequence:capture.traceFrame?.sequence,final:capture.traceFrame?.final});
  capture.traceFrame=null;
 }
 return m;}
function captureSnapshot(capture,stage,extra={}){const track=capture.stream?.getAudioTracks?.()[0]||capture.stream?.getTracks?.()[0],settings=track?.getSettings?.()||{},ctx=capture.context;return sanitize({jobId:capture.jobId,scope:'capture',stage,...capture.metrics,stopReason:capture.stopReason,elapsedMs:Date.now()-(capture.startedAt??Date.now()),microphoneOpened:Boolean(capture.stream),workletReady:Boolean(capture.node),nodesConnected:Boolean(capture.source&&capture.node&&capture.mute),sourceRate:ctx?.sampleRate,sampleRate:16000,trackSampleRate:settings.sampleRate,trackChannels:settings.channelCount,echoCancellation:settings.echoCancellation,noiseSuppression:settings.noiseSuppression,autoGainControl:settings.autoGainControl,physicalFrames:capture.physicalFrames,missingInputFrames:capture.missingInputFrames,captureGapMs:capture.captureGapMs,candidateBytes:capture.vad?.metrics.candidateBytes,discardedCandidateBytes:capture.vad?.metrics.discardedCandidateBytes,contextState:ctx?.state,trackState:track?.readyState,trackMuted:track?.muted,trackEnabled:track?.enabled,released:Boolean(capture.released),...extra});}
async function emit(packet){const safe=sanitize(packet);if(!safe)return;if(root.FalaDiagnostics){root.FalaDiagnostics.legacy('stt',safe);return;}try{await root.chrome.runtime.sendMessage({type:'LIVE_STT_DIAGNOSTIC',payload:safe});}catch{/* Instrumentação não impede captura/cleanup; contexto inválido é tratado pelo controlador. */}}
// Keep packet-level acoustic evidence in the pipeline/forensic tap. Operational telemetry
// aggregates VAD decisions, avoiding a storage.session read/write round trip per packet.
function flushVadDiagnostics(target){
 const sample=target.vadDiagnostics;
 if(!sample?.pending)return;
 const packet=captureSnapshot(target,'vad-decision',sample.pending);
 sample.pending=null;sample.at=Date.now();
 if(packet)void emit(packet);
}
function capture(capture,stage,extra={}){
 capture.startedAt??=Date.now();capture.metrics||={capturedFrames:0,captureChunks:0,capturedBytes:0,ackChunks:0,ackBytes:0,signalSamples:0,peak:0,maxRms:0};
 if(root.DiagnosticsTraceHooks?.active(capture.jobId)&&stage!=='vad-decision'){
  root.DiagnosticsTraceHooks.microphone(capture,stage,1);
 }
 if(stage==='vad-decision'){
  const sample=capture.vadDiagnostics??={at:-Infinity,pending:null},previous=sample.pending||{},merged={...previous,...extra};
  for(const key of ['analyzedFrames','hybridFrames','rescueFrames','tenFrames','dualConfirmations','dualRejections'])if(Number.isFinite(extra[key]))merged[key]=(previous[key]||0)+extra[key];
  for(const key of ['sileroMaxProbability','tenMaxProbability'])if(Number.isFinite(extra[key]))merged[key]=Math.max(previous[key]||0,extra[key]);
  sample.pending=merged;
  if(Date.now()-sample.at>=1000)flushVadDiagnostics(capture);
  return;
 }
 if(['capture-stopping','capture-ending','capture-released'].includes(stage))flushVadDiagnostics(capture);
 const packet=captureSnapshot(capture,stage,extra);if(packet)void emit(packet);
}

function ending(target,reason){if(!target||target.stopReason)return;target.stopReason=enums.stopReason.includes(reason)?reason:'transport-error';capture(target,'capture-ending');if(reason==='context-invalidated')root.console?.warn('[STT capture-ending]',target.jobId,target.stopReason);}
let queue=Promise.resolve();
function enqueue(fn){const result=queue.catch(()=>{}).then(fn);queue=result;return result;}
function isEditorDivergence(event){
 if(event?.scope!=='editor'||!(event.characters>0))return false;
 if(event.stage==='editor-delivery-exhausted')return true;
 return event.stage==='editor-apply'&&event.inserted===false&&
  !['EMPTY_TEXT','WAITING_FINAL','WAITING_PREVIOUS','EDITOR_BOUNDARY_PENDING','SUPERSEDED','CANCELLED','MANUAL_EDIT_PRESERVED'].includes(event.editorReason);
}
function clean(raw,now=Date.now()){
 const jobs=[];
 for(const old of raw?.jobs||[]){
  if(!Number.isFinite(old.updatedAt)||old.updatedAt<now-TTL||old.updatedAt>now)continue;
  const events=(old.events||[]).map(e=>{const safe=sanitize(e);return safe?{...safe,at:Number.isFinite(e.at)?e.at:now}:null;}).filter(Boolean).slice(-MAX_EVENTS);
  if(!events.length)continue;
  const job={jobId:events[0].jobId,updatedAt:old.updatedAt,events};
  for(const [key,limit] of [['segments',MAX_SEGMENTS],['sessions',MAX_SESSIONS]]){
   const entries=(old[key]||[]).map(sanitize).filter(e=>e?.jobId===job.jobId&&
    (key==='segments'?e.stage==='chunk-created'&&e.scope==='capture'&&e.chunkId:e.scope==='transport'&&e.sessionId));
   if(entries.length)job[key]=entries.slice(-limit);
  }
  for(const scope of enums.scope){const snapshot=sanitize({...old[scope],jobId:job.jobId,scope});if(snapshot)job[scope]=snapshot;}
  const first=sanitize(old.firstEditorDivergence);
  if(first?.jobId===job.jobId&&isEditorDivergence(first))job.firstEditorDivergence={...first,at:Number.isFinite(old.firstEditorDivergence.at)?old.firstEditorDivergence.at:now};
  jobs.push(job);
 }
 return{version:1,jobs:jobs.sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,MAX_JOBS)};
}
function record(packet){
 const safe=sanitize(packet);if(!safe)return Promise.resolve({success:false});
 if(root.DiagnosticsHub){root.FalaDiagnostics.legacy('stt',safe);return Promise.resolve({success:true});}
 return enqueue(async()=>{
  const now=Date.now(),storage=root.chrome.storage.session,state=clean((await storage.get(STORAGE_KEY))[STORAGE_KEY],now);
  let job=state.jobs.find(j=>j.jobId===safe.jobId);
  if(!job){job={jobId:safe.jobId,updatedAt:now,events:[]};state.jobs.unshift(job);}
  // Um snapshot não pode herdar contadores/flags de outra réplica ou do agregado do job.
  const changedSession=safe.scope==='transport'&&job.transport?.sessionId!==safe.sessionId;
  job.updatedAt=now;job[safe.scope]=safe.scope==='editor'||changedSession?safe:{...job[safe.scope],...safe};
  const event={...safe,at:now};
  if(safe.stage==='chunk-created'&&safe.scope==='capture'&&safe.chunkId){
   job.segments=(job.segments||[]).filter(e=>e.sequence!==safe.sequence);
   job.segments.push(safe);job.segments=job.segments.slice(-MAX_SEGMENTS);
  }
  if(safe.scope==='transport'&&safe.sessionId){
   job.sessions||=[];
   const previous=job.sessions.find(e=>e.sessionId===safe.sessionId);
   job.sessions=job.sessions.filter(e=>e.sessionId!==safe.sessionId);
   job.sessions.push({...previous,...safe});job.sessions=job.sessions.slice(-MAX_SESSIONS);
  }
  if(!job.firstEditorDivergence&&isEditorDivergence(event))job.firstEditorDivergence=event;
  job.events.push(event);job.events=job.events.slice(-MAX_EVENTS);
  await storage.set({[STORAGE_KEY]:clean(state,now)});return{success:true};
 });
}
function read(){if(root.DiagnosticsHub)return Promise.resolve(root.DiagnosticsHub.project('stt'));return enqueue(async()=>{const storage=root.chrome.storage.session,state=clean((await storage.get(STORAGE_KEY))[STORAGE_KEY]);await storage.set({[STORAGE_KEY]:state});return state;});}
async function get(){const res=await root.chrome.runtime.sendMessage({type:'LIVE_STT_DIAGNOSTICS_GET'});if(!res?.success)throw Error('Diagnóstico STT indisponível.');return res.diagnostics;}
return{mark,sanitize,observe,captureSnapshot,capture,ending,emit,record,read,get,clean,STORAGE_KEY,MAX_JOBS,MAX_EVENTS};
});
