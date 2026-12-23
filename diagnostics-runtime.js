/* Shared, bounded extension of the Live STT/TTS diagnostics. No audio/text payloads. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DiagnosticsCore=api;
 if(!root.FalaDiagnostics&&root.chrome?.runtime?.getManifest&&typeof root.setInterval==='function'){
  const page=root.location?.pathname?.split('/').pop();
  const context=typeof root.document==='undefined'?'background':root.location?.protocol!=='chrome-extension:'?'content':({ 'offscreen.html':'offscreen','options.html':'options','diagnostics.html':'central','popup.html':'popup','task.html':'task','lens-permission.html':'lens' }[page]||'extension');
  root.FalaDiagnostics=api.create({context,now:()=>Date.now(),mono:()=>root.performance.now()});
  if(context!=='background')root.FalaDiagnostics.install(root);
 }
})(globalThis,function(){
 'use strict';
 const CONFIG_KEY='diagnosticsConfigV1',CHECKPOINT_KEY='diagnosticsCheckpointV1';
 const DEFAULTS=Object.freeze({mode:'normal',capacity:4000,maxBytes:4*1024*1024});
 const components=new Set(['stt','tts','chrome','system','lens','diagnostics']);
 const contexts=new Set(['background','offscreen','content','options','central','popup','task','lens','extension']);
 const severities=new Set(['debug','info','warn','error']);
 const categories=new Set(['capture','transport','result','editor','vad','queue','persistence','websocket','generation','playback','message','task','lifecycle','operation','exception','telemetry']);
 const stages=new Set(["global-tasks", "offscreen-events", "stt-admission", "capture-message","block-complete", "telemetry-overflow","ack-timeout", "activity-end", "audio-sent", "awaiting-gemini", "background-message", "block-admission", "cancelled", "capture-ending", "capture-progress", "capture-released", "capture-running", "capture-send", "capture-state", "capture-stopping", "chunk-created", "chunk-degraded", "chunk-error", "chunk-merge", "chunk-no-speech", "chunk-queued", "chunk-response", "chunk-send", "chunk-unresolved", "collector-resumed", "collector-started", "connecting", "consolidated", "context-ending", "context-interrupted", "context-reconnected", "context-running", "context-started", "control-error", "destination-connected", "editor-ack", "editor-apply", "editor-delivery-exhausted", "editor-delivery-missed", "editor-dispatch", "error", "event-delivery-error", "final", "first-frame-consumed", "first-pcm", "first-playback", "flush-timeout", "gemini-send", "generation-complete", "input-interim", "input-transcription", "inserted", "inserting", "insertion-failed", "interaction-status", "lane-error", "lane-open", "message-parse-error", "microphone-open", "offscreen-command-received", "offscreen-message", "packet-created", "pcm-received", "persist-packet", "persist-send", "player-enqueue", "protocol-diagnostic", "queue-draining", "queue-failure", "server-error", "server-event", "server-message", "session-admitted", "session-ending", "session-remote-wait", "session-resumed", "session-resuming", "settings-applied", "setup-complete", "setup-sent", "socket-close", "socket-created", "socket-error", "socket-open", "starting", "state-transition", "task-recovered", "technical-log", "telemetry-failure", "transform-complete", "transform-start", "tts-player", "turn-complete", "turn-error", "turn-sent", "unhandled-error", "unhandled-rejection", "vad-analysis", "vad-decision", "vad-fallback", "vad-ready", "vad-recovered", "vad-request", "vad-selected", "vad-silence", "worker-timing", "worklet-ready"]);
 const codes=new Set(['BACKPRESSURE','ACK_TIMEOUT','CHUNK_TIMEOUT','FLUSH_TIMEOUT','RECOVERY_STORAGE','RECOVERY_LIMIT','STT_PIPELINE','VAD_RECOVERY_FAILED','VAD_WORKER_ERROR','VAD_HOST_ERROR','VAD_WORKER_DISPOSED','VAD_CANCELLED','VAD_SEQUENCE','VAD_PCM','VAD_CAPTURE_MISSING','VAD_ORIGIN','VAD_OPERATION','CANCELLED','NETWORK','CONNECTION','TIMEOUT','AUTH','QUOTA','REQUEST','MODEL','TRANSIENT','UNKNOWN','INVALIDATED_CONTEXT','NO_TRANSCRIPTION','NO_SPEECH','MESSAGE_FAILED','OPERATION_FAILED','INSERTION_FAILED','UNHANDLED_ERROR','UNHANDLED_REJECTION','CONTEXT_INTERRUPTED','TELEMETRY_FAILED']);
 const detailKeys=new Set(["toBackgroundMs", "toHostMs", "hostFinishedAt", "route","failed", "cancelled","messageType", "operation", "tenAndAgreementMs", "tabId", "context","taskType", "previousStatus", "relatedSourceId", "stateMs", "acousticMs", "rescueMs", "workerFinishedAt", "clientToBackgroundMs", "backgroundToHostMs", "hostToWorkerMs", "hostMs", "workerToClientMs","ack-timeout", "ackBytes", "ackChunks", "activeJobs", "activity-end", "activityEnds", "activityStarts", "after", "afterAudioEnd", "audio-sent", "audioEndMs", "availableEnd", "availableStart", "averageWaitMs", "awaiting-gemini", "before", "bitDepth", "blockId", "blocks", "bufferedAmount", "bufferedBytes", "bytes", "cancelled", "capture-progress", "capture-released", "capture-running", "capture-stopping", "captureChunks", "capturedBytes", "capturedFrames", "channels", "characters", "chunked", "closeCode", "code", "completed", "connected", "context-running", "contextSampleRate", "contextState", "control-error", "controlSeq", "copy", "count", "currentTime", "cutReason", "destination-connected", "detector", "dropped", "editable", "editorReason", "elapsedMs", "encoding", "ended", "endianness", "errorKind", "errorMessages", "event-delivery-error", "eventCount", "externalInputs", "failures", "family", "fieldCharacters", "fieldLineBreaks", "final", "finalInsertion", "first-frame-consumed", "first-pcm", "first-playback", "firstAudioMs", "firstServerAfterEndMs", "flush-timeout", "flushAcknowledged", "focused", "frames", "generation-complete", "generationComplete", "generationFields", "goAwayMessages", "hasOwned", "httpStatus", "inFlight", "input-interim", "input-transcription", "inputEvents", "inputFinished", "inputTranscriptionConfigured", "inserted", "inserting", "insertion-failed", "insertionVerified", "interaction-status", "interactionStatus", "interimEvents", "interrupted", "intervalEnd", "intervalMs", "intervalStart", "invalidReason", "keyId", "keyLabel", "kind", "lastAudioMs", "lastInputTrusted", "local", "localClose", "localMs", "mainThreadDelayMs", "maxDurationMs", "maxRms", "meanDurationMs", "message-parse-error", "messagesAfterEnd", "microphone-open", "microphoneOpened", "milestones", "mimeType", "model", "modelId", "modelTurnEvents", "muted", "nodesConnected", "nonFiniteSamples", "offscreen-command-received", "oldestMs", "oldestWaitingMs", "onnxMs", "operationCount", "outcome", "outputEvents", "outputMuted", "ownedCharacters", "ownedEnd", "ownedMatches", "ownedStart", "packetSequence", "parseErrors", "paused", "pcm-received", "pcmDurationMs", "pcmMaxRms", "pcmPeak", "pcmSamples", "pcmSignalSamples", "peak", "pendingBlocks", "phase", "playbackRate", "player-enqueue", "positionFrame", "preparationMs", "protocol", "protocol-diagnostic", "provisional", "queue-draining", "queuedBlocks", "rangeAttached", "readyState", "rebinds", "receivedBytes", "receivedChunks", "recoveryFailures", "released", "resumed", "resumptionMessages", "sampleRate", "schema", "scope", "seeked", "selectionCollapsed", "selectionEnd", "selectionInside", "selectionStart", "sendIntervalMaxMs", "sendIntervalMinMs", "sentBytes", "sentChunks", "sequence", "server-error", "server-event", "server-message", "serverContentMessages", "serverMessages", "settings-applied", "setup-complete", "setup-sent", "setupComplete", "setupCompleteMs", "setupCompleteReceived", "setupFields", "setupMessages", "signalSamples", "sileroMs", "singleTextNode", "size", "socket-close", "socket-created", "socket-error", "socket-open", "socketOpen", "socketOpenMs", "sourceBytes", "sourceRate", "starting", "status", "stopReason", "stopped", "streamEnds", "success", "systemInstructionCharacters", "systemInstructionPresent", "tenMs", "textCharacters", "throughput", "toolMessages", "total", "trackChannels", "trackEnabled", "trackMuted", "trackSampleRate", "trackState", "transform", "transform-complete", "transform-start", "turn-complete", "turn-error", "turn-sent", "turnComplete", "unknownMessages", "usageMessages", "vadFailureCode", "vadFallbackReason", "valueMatches", "voiceActivityEvents", "voiceEnds", "voiceName", "voiceStarts", "volume", "waitMs", "waiting", "waitingForInput", "whileRecording", "wireTextCharacters", "workerMs", "workerQueueMs", "worklet-ready", "workletPaused", "workletReady", "writes"]);
 for(const key of ['revision','appliedRevision','ackRevision','ackAccepted','publishedRevision','deliveryAttempt','finalInsertion','insertionMode','firstPcmMs','firstInsertionMs','insertionDurationMs','editorReceivedMs','publicationToEditorMs','dispatchToEditorMs','confirmationWaitMs','stopToFinalMs','vadSequence','vadElapsedMs','vadSequenceStart','vadSequenceEnd','voicedPacketMs','basePacketMs','rescuePacketMs','rmsPacketMs','analyzedFrames','hybridFrames','rescueFrames','tenFrames','sileroProbability','tenProbability','sileroMaxProbability','tenMaxProbability','dualConfirmations','dualRejections','deadlines','recoveries','pendingChunks','pendingBytes','forwardedChunks','forwardedBytes','textLineBreaks','exceptionOrigin','exceptionName','fingerprint','stack'])detailKeys.add(key);
 for(const stage of ['stt-first-capture','stt-first-voice','stt-first-send','stt-first-setup','stt-first-received','stt-first-published','stt-first-card','stt-first-editor'])stages.add(stage);
 for(const key of ['timelineAt','captureStartedAt','socketStartedAt','socketOpenedAt','hasInterim','hasFinal','afterNewSpeech','copy'])detailKeys.add(key);
 const safeStrings=new Set(["direct-offscreen","content", "offscreen", "background", "options", "task", "popup", "central", "lens","CANCEL", "DISCOVER_MODELS", "GLOBAL_JOBS_SNAPSHOT", "HUD_CAPTURE_STATE", "HUD_GLOBAL_COMMAND", "HUD_GLOBAL_CREATE", "HUD_GLOBAL_GET", "HUD_GLOBAL_PANIC", "HUD_GLOBAL_PIN", "HUD_GLOBAL_REOPEN", "HUD_GLOBAL_SET", "HUD_GLOBAL_TOGGLE", "HUD_GLOBAL_UI_SET", "HUD_HISTORY_CLEAR", "HUD_INSERTION_RESULT", "HUD_OPEN_OPTIONS", "LENS_ANALYZE_REQUEST", "LIVE_OFFSCREEN_EVENT", "LIVE_OFFSCREEN_IDLE", "LIVE_STT_DIAGNOSTIC", "LIVE_STT_DIAGNOSTICS_GET", "LIVE_TTS_DIAGNOSTIC", "LIVE_TTS_DIAGNOSTICS_GET", "PAUSE", "PLAY", "RESUME", "STOP", "STT_CAPTURE_RESERVE", "STT_LIVE_AUDIO", "STT_LIVE_CANCEL", "STT_LIVE_START", "STT_LIVE_STOP", "STT_LOCAL_VAD", "STT_RECOGNITION_SAVE", "STT_RECOVERY_ARCHIVED", "STT_SCHEDULER_GET", "STT_SCHEDULER_LOAD", "STT_SCHEDULER_SAVE", "STT_TRANSCRIBE_REQUEST", "STT_VAD_OFFSCREEN", "TEST_API_KEY", "TOGGLE_HUD", "TTS_ADAPTIVE_LOG", "TTS_DEBUG_STORE", "TTS_DIAGNOSTIC_REQUEST", "TTS_DIAGNOSTIC_STOP", "TTS_LIVE_START", "TTS_PLAYBACK_COMMAND", "TTS_PLAYBACK_EVENT", "TTS_RANKING_GET", "TTS_RANKING_RECORD", "TTS_RANKING_RESET", "TTS_REQUEST", "TTS_STOP", "analyze", "close", "open", "prepare", "preserve","STT", "TTS", "LENS", "cancelling", "context","ACK_TIMEOUT", "ACTIVITY_END", "ACTIVITY_START", "ALREADY_INSERTED", "AUDIO_BOUNDARY_UNCONFIRMED", "AUTH", "BACKPRESSURE", "BidiGenerateContentSetup", "CANCELLED", "CAPTURE_NOT_SENT", "CHUNK_TIMEOUT", "CONNECTION", "EDITOR_ACK_MISMATCH", "EDITOR_ACK_MISSING", "EDITOR_ACK_TIMEOUT", "EDITOR_ERROR", "EDITOR_MESSAGE_FAILED", "EDITOR_REJECTED", "EDITOR_REVERTED", "EMPTY_TEXT", "EVENT_DELIVERY_FAILED", "FINAL", "FINAL_ALREADY_APPLIED", "FLUSH_TIMEOUT", "IDLE", "INSERTED", "INSERTION_FAILED", "INTERIM_ONLY", "INVALIDATED_CONTEXT", "IN_PROGRESS", "Int16", "LIVE_STT_DIAGNOSTIC", "LIVE_STT_DIAGNOSTICS_GET", "LIVE_TTS_DIAGNOSTIC", "LIVE_TTS_DIAGNOSTICS_GET", "MANUAL_EDIT_PRESERVED", "MODEL", "NETWORK", "NO_CAPTURE", "NO_SPEECH", "NO_TRANSCRIPTION", "ORIGIN_LOST", "PCM", "PCM signed Int16", "QUOTA", "RECOVERY_STORAGE", "REQUEST", "SEGMENT_SENT", "SUPERSEDED", "TARGET_CHANGED", "TARGET_DOCUMENT_LOST", "TARGET_REMOVED", "TARGET_SELECTION_LOST", "TIMEOUT", "TRANSFORM_TIMEOUT", "TRANSIENT", "TTS_LIVE_START", "TYPE_UNSPECIFIED", "UNCHANGED", "UNKNOWN", "VAD_CANCELLED", "VAD_CAPTURE_MISSING", "VAD_HOST_ERROR", "VAD_OPERATION", "VAD_ORIGIN", "VAD_PCM", "VAD_SEQUENCE", "VAD_WORKER_DISPOSED", "VAD_WORKER_ERROR", "WAITING_FINAL", "ack-timeout", "ackAccepted", "ackBytes", "ackChunks", "ackRevision", "ackTimeouts", "activity-end", "activityEnds", "activityStarts", "admissionMs", "after", "afterAudioEnd", "afterNewSpeech", "analysis", "analyzedFrames", "analyzing", "appliedRevision", "audio-sent", "audioEndMs", "automatic", "availableEnd", "availableStart", "awaiting-first-pcm", "awaiting-gemini", "awaiting-setup-complete", "backpressure", "basePacketMs", "before", "bitDepth", "blockId", "blocks", "boolean", "budget", "buffer-limit", "bufferedAmount", "bytes", "cancelled", "candidateCount", "capture", "capture-ending", "capture-progress", "capture-released", "capture-running", "capture-state", "capture-stopping", "captureChunks", "capturedBytes", "capturedFrames", "channels", "characters", "chunk-created", "chunk-degraded", "chunk-error", "chunk-merge", "chunk-no-speech", "chunk-queued", "chunk-response", "chunk-send", "chunk-timeout", "chunk-unresolved", "chunked", "closeCode", "closed", "code", "completed", "confirmationWaitMs", "connected", "connecting", "consolidated", "contenteditable", "context-closed", "context-invalidated", "context-running", "contextSampleRate", "control-error", "controlSeq", "copy", "created", "currentTime", "deadline", "deadlines", "deliveryAttempt", "destination-connected", "dispatchToEditorMs", "dual", "dualConfirmations", "dualRejections", "durationMs", "editable", "editor", "editor-ack", "editor-apply", "editor-delivery-exhausted", "editor-delivery-missed", "editor-dispatch", "editorReceivedMs", "elapsedMs", "endMs", "ended", "error", "errorMessages", "event-delivery-error", "externalInputs", "failed", "fieldCharacters", "fieldLineBreaks", "final", "final-result", "finalInsertion", "finalization", "first-frame-consumed", "first-pcm", "first-playback", "firstAudioMs", "firstInsertionMs", "firstPcmMs", "firstResponseMs", "firstServerAfterEndMs", "flush-error", "flush-timeout", "flushAcknowledged", "flushTimeouts", "flushing", "focused", "forwardedBytes", "forwardedChunks", "frames", "frequencyPenalty", "gemini-2.5-flash-native-audio-preview-12-2025", "gemini-3.1-flash-live-preview", "gemini-3.5-transcribe-live", "gemini-3.8-live", "gemini-3.8-live-extended-thinking", "generation-complete", "generationComplete", "generationConfig", "generationFields", "goAway", "goAwayMessages", "hasOwned", "hybrid", "hybridFrames", "incomplete", "input", "input-interim", "input-transcription", "inputAudioTranscription", "inputEvents", "inputFinished", "inputLineBreaks", "inputTranscription", "inputTranscriptionConfigured", "inserted", "inserting", "insertion-failed", "insertionAttempts", "insertionDurationMs", "insertionVerified", "interaction-status", "interactionStatus", "interimEvents", "interimInputTranscription", "interimLineBreaks", "interrupted", "lastAudioMs", "lastInputTrusted", "latencyMs", "level", "little", "live", "liveSttDiagnosticsV1", "liveTtsDiagnosticsV1", "local", "localClose", "manual", "maxOutputTokens", "maxQueueWaitMs", "maxRms", "maximum", "meanChunkLatencyMs", "message-parse-error", "messagesAfterEnd", "microphone-ended", "microphone-open", "microphoneOpened", "model", "modelTurn", "modelTurnEvents", "muted", "native-audio", "nodesConnected", "nonFiniteSamples", "not-ready", "number", "object", "offscreen-command-received", "origin-lost", "outputAudioTranscription", "outputEvents", "outputMuted", "outputTranscription", "overlapMs", "ownedCharacters", "ownedEnd", "ownedMatches", "ownedStart", "parseErrors", "paused", "pcm-received", "pcmDurationMs", "pcmMaxRms", "pcmPeak", "pcmSamples", "pcmSignalSamples", "peak", "pending", "pendingBytes", "pendingChunks", "playbackRate", "player-enqueue", "playing", "positionFrame", "prepare", "presencePenalty", "preserving", "protocol-diagnostic", "provisional", "publicationToEditorMs", "publishedRevision", "queue-draining", "queue-error", "queueWaitMs", "queued", "queuedBytes", "queuedChunks", "rangeAttached", "ready", "readyState", "realtime", "realtimeInputConfig", "rebinds", "receivedBytes", "receivedChunks", "recording", "recovered", "recoveries", "recovering", "recovery-failed", "recovery-limit", "recovery-storage", "released", "remote-cancel", "rescueFrames", "rescuePacketMs", "responseModalities", "result", "resumed", "resumptionMessages", "revision", "rms", "rmsPacketMs", "running", "sampleRate", "seeked", "segments", "selectionCollapsed", "selectionEnd", "selectionInside", "selectionStart", "sendIntervalMaxMs", "sendIntervalMinMs", "sentBytes", "sentChunks", "sequence", "server-error", "server-event", "server-message", "serverContent", "serverContentMessages", "serverContentTypes", "serverEventTypes", "serverMessages", "session-ending", "session-remote-wait", "session-resumed", "session-resuming", "sessionResumption", "sessionResumptionUpdate", "sessions", "settings-applied", "setup-complete", "setup-sent", "setupComplete", "setupCompleteMs", "setupCompleteReceived", "setupFields", "setupMessages", "signalSamples", "signed", "silence", "sileroMaxProbability", "sileroProbability", "singleTextNode", "skippedSilenceMs", "socket-close", "socket-created", "socket-error", "socket-open", "socketOpen", "socketOpenMs", "sourceBytes", "sourceRate", "speechConfig", "startMs", "starting", "startup-error", "stopToFinalMs", "stopped", "streamEnds", "streaming", "string", "stt", "suspended", "systemInstruction", "systemInstructionCharacters", "systemInstructionPresent", "temperature", "tenFrames", "tenMaxProbability", "tenProbability", "textCharacters", "textLineBreaks", "textarea", "thinkingConfig", "toolCall", "toolCallCancellation", "toolMessages", "topK", "topP", "trackChannels", "trackEnabled", "trackMuted", "trackSampleRate", "transform", "transform-complete", "transform-start", "transformDurationMs", "transforming", "translationConfig", "transport", "transport-error", "tts", "turn-complete", "turn-error", "turn-sent", "turnComplete", "unknownMessages", "unresolved", "usageMessages", "usageMetadata", "use strict", "user-cancel", "user-stop", "vad-decision", "vad-fallback", "vad-ready", "vad-recovered", "vad-selected", "vad-silence", "vadElapsedMs", "vadSequence", "vadSequenceEnd", "vadSequenceStart", "valueMatches", "voiceActivity", "voiceActivityEvents", "voiceEnds", "voiceStarts", "voicedPacketMs", "volume", "waiting", "waitingForInput", "whileRecording", "wireTextCharacters", "worklet-error", "worklet-ready", "workletPaused", "workletReady", "writes"]);
 for(const value of ['extension','page','unknown','resource','Error','TypeError','ReferenceError','RangeError','SyntaxError','DOMException','script-error','promise-rejection'])safeStrings.add(value);
 stages.add('replica-arbitration');
 detailKeys.add('verification');
 for(const value of ['OBSERVED','CONFIRMED','REVERTED','UNVERIFIED'])safeStrings.add(value);
 for(const key of ['agreement','selectedCopy','requested','admitted','fed','conclusive','divergent','failed','degraded','waitMs','decisionMs'])detailKeys.add(key);
 for(const value of ['EQUIVALENT','COMPATIBLE_EXTENSION','DIVERGENT','NO_ALTERNATIVE'])safeStrings.add(value);
 const messages={CANCELLED:'Operação cancelada.',BACKPRESSURE:'Fila sem capacidade disponível.',ACK_TIMEOUT:'Prazo de confirmação do pacote esgotado.',CHUNK_TIMEOUT:'Prazo de resposta do bloco esgotado.',TIMEOUT:'Prazo da operação esgotado.',RECOVERY_STORAGE:'Falha ao preservar áudio local.',VAD_RECOVERY_FAILED:'Recuperação do detector falhou; consulte o estado do áudio retido.',MESSAGE_FAILED:'Falha de comunicação entre contextos.',UNHANDLED_ERROR:'Exceção não tratada; conteúdo da exceção omitido.',UNHANDLED_REJECTION:'Promise rejeitada sem tratamento; conteúdo omitido.',CONTEXT_INTERRUPTED:'Interrupção de contexto detectada.'};
 for(const key of ['hasStartOffset','hasEndOffset','transportErrorCode'])detailKeys.add(key);
 detailKeys.add('projection'); codes.add('REMOTE_EMPTY');
 for(const value of ['REMOTE_EMPTY','EDITOR_REANCHOR_UNSAFE','WAITING_PREVIOUS','WS_NOT_OPEN','WS_SEND_FAILED','WS_NETWORK_ERROR','WS_CLOSED','WS_REMOTE_ERROR','WS_DRAIN_TIMEOUT','CHUNK_TIMEOUT','STT_TPM_LIMIT','STT_ACCOUNT_UNAVAILABLE'])safeStrings.add(value);
 for(const name of ['InvalidStateError','QuotaExceededError','AbortError','VersionError','UnknownError','TransactionInactiveError']){
  safeStrings.add(name);codes.add(name);
 }
 for(const key of ['causeName','causeCode'])detailKeys.add(key);
 const hot=new Set(['worker-timing','vad-analysis','audio-sent','server-message','server-event','input-interim','capture-progress','vad-decision','pcm-received','player-enqueue','packet-created','message-complete']);
 const validId=value=>typeof value==='string'&&/^(?:(?:options-stt-)?[0-9a-f]{8}-[0-9a-f-]{27}|(?:job|manual|lens|live|request)-\d{13}-[a-z0-9]{1,20})(?::\d{1,8})?$/i.test(value);
 const numeric=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e15;
 const safeExceptionFiles=new Set(['page-script','unknown-script','background.js','content.js','offscreen.js','dictation-runtime.js','diagnostics-runtime.js','diagnostics-background.js','diagnostics.js','global-jobs.js','global-hud.js','stt-realtime.js','stt-scheduler.js','stt-vad-client.js','stt-vad-host.js','stt-vad-worker.js','live-session-manager.js','live-stt-diagnostics.js','live-tts-diagnostics.js','live-config.js','task-archive.js','options.js','popup.js','task.js','mic-capture-worklet.js','pcm-player-worklet.js','tts-config.js','tts-adaptive.js']);
 function details(input,depth=0){
  const out={};if(!input||typeof input!=='object'||depth>2)return out;
  try{for(const key of Object.keys(input).slice(0,100)){
   if(!detailKeys.has(key))continue;
   const value=input[key];
   if(key==='stack'&&Array.isArray(value)){out.stack=value.slice(0,8).filter(frame=>frame&&safeExceptionFiles.has(frame.file)).map(frame=>({file:frame.file,...(Number.isSafeInteger(frame.line)&&frame.line>0&&frame.line<1e8?{line:frame.line}:{}),...(Number.isSafeInteger(frame.column)&&frame.column>0&&frame.column<1e8?{column:frame.column}:{})}));}
   else if(key==='causeCode'&&codes.has(value))out[key]=value;
   else if(key==='fingerprint'&&typeof value==='string'&&/^[a-f0-9]{8}$/.test(value))out[key]=value;
   else if(numeric(value)||typeof value==='boolean')out[key]=value;
   else if(typeof value==='string'&&(safeStrings.has(value)||/^(?:key#[1-9])$/.test(value)))out[key]=value;
   else if(value&&typeof value==='object'&&!Array.isArray(value)&&['before','after','protocol','milestones'].includes(key))out[key]=details(value,depth+1);
  }
  }catch{return{};}return out;
 }
 function sanitize(input){
  try{
   if(!input||!components.has(input.component)||!categories.has(input.category)||!stages.has(input.stage))return null;
   const out={component:input.component,category:input.category,stage:input.stage,severity:severities.has(input.severity)?input.severity:'info',details:details(input.details)};
   for(const key of ['jobId','sessionId','chunkId','requestId'])if(validId(input[key]))out[key]=input[key];
   if(codes.has(input.code)){out.code=input.code;out.message=messages[input.code]||'Falha registrada; conteúdo externo omitido.';}
   if(numeric(input.durationMs)&&input.durationMs>=0)out.durationMs=input.durationMs;
   if(numeric(input.at)&&input.at>0)out.at=input.at;
   if(numeric(input.monotonicMs)&&input.monotonicMs>=0)out.monotonicMs=input.monotonicMs;
   if(contexts.has(input.context))out.context=input.context;
   if(typeof input.sourceId==='string'&&/^[a-z]+-\d{13}-[a-z0-9]{1,12}$/.test(input.sourceId))out.sourceId=input.sourceId;
   if(Number.isSafeInteger(input.sourceSeq)&&input.sourceSeq>0)out.sourceSeq=input.sourceSeq;
   if(['stt','tts'].includes(input.legacyType))out.legacyType=input.legacyType;
   return out;
  }catch{return null;}
 }
 function config(value={}){return{mode:['off','normal','forensic'].includes(value.mode)?value.mode:DEFAULTS.mode,capacity:Number.isInteger(value.capacity)?Math.max(256,Math.min(20000,value.capacity)):DEFAULTS.capacity,maxBytes:Number.isInteger(value.maxBytes)?Math.max(65536,Math.min(8*1024*1024,value.maxBytes)):DEFAULTS.maxBytes};}
 class Ring{
  constructor(capacity,maxBytes){this.capacity=capacity;this.maxBytes=maxBytes;this.items=new Array(capacity);this.head=0;this.length=0;this.bytes=0;this.dropped=0;}
  push(value){const bytes=JSON.stringify(value).length*2+64;if(bytes>this.maxBytes){this.dropped++;return false;}while(this.length&&(this.length>=this.capacity||this.bytes+bytes>this.maxBytes)){
   // Preserve a short critical window without growing the ring or reordering events.
   let offset=0;
   while(offset<Math.min(this.length-1,16)&&this.items[(this.head+offset)%this.capacity].value.severity==='error')offset++;
   if(offset){
    const index=(this.head+offset)%this.capacity;
    if(this.items[index].value.severity!=='error'){
     const removed=this.items[index];
     for(let i=offset;i>0;i--)this.items[(this.head+i)%this.capacity]=this.items[(this.head+i-1)%this.capacity];
     this.items[this.head]=removed;
    }
   }
   this.shift();
  }this.items[(this.head+this.length)%this.capacity]={value,bytes};this.length++;this.bytes+=bytes;return true;}
  shift(){const item=this.items[this.head];this.items[this.head]=undefined;this.head=(this.head+1)%this.capacity;this.length--;this.bytes-=item.bytes;this.dropped++;return item.value;}
  values(){return Array.from({length:this.length},(_,i)=>this.items[(this.head+i)%this.capacity].value);}
  drain(limit=128){const values=[];while(this.length&&values.length<limit){const n=this.dropped;values.push(this.shift());this.dropped=n;}return values;}
 }
 function create({context='background',now=Date.now,mono=()=>performance.now(),settings={},onEvent=()=>{}}={}){
  let cfg=config(settings),ring=new Ring(cfg.capacity,cfg.maxBytes),sourceSeq=0,sequence=0,aggregateLost=0,failures=0;
  let pendingTotal=0;
  const sourceId=context+'-'+now()+'-'+Math.random().toString(36).slice(2,10),aggregates=new Map(),queues=new Map();
  function append(raw){try{const safe=sanitize(raw);if(!safe)return false;safe.sequence=++sequence;safe.receivedAt=now();const accepted=ring.push(safe);if(accepted)onEvent(safe);return accepted;}catch{failures++;return false;}}
  function stamp(raw){return{...raw,at:now(),monotonicMs:mono(),context,sourceId,sourceSeq:++sourceSeq};}
  function event(raw){if(cfg.mode==='off')return;try{append(stamp(raw));}catch{failures++;}}
  function aggregate(raw){
   if(cfg.mode==='off')return;
   try{
    raw=sanitize(raw);if(!raw)return;
    if(cfg.mode==='forensic'){event(raw);return;}
    const shape=raw.stage==='server-message'?[
     raw.details?.hasFinal,raw.details?.hasInterim,raw.details?.hasStartOffset,raw.details?.hasEndOffset,
     raw.details?.inputFinished,raw.details?.generationComplete,raw.details?.turnComplete,raw.details?.afterAudioEnd
    ].join(':'):'';
    const key=[raw.component,raw.category,raw.stage,raw.jobId,raw.sessionId,raw.details?.messageType,raw.details?.operation,raw.details?.fingerprint,raw.code,shape].join('|');
    if(!aggregates.has(key)&&aggregates.size>=128){aggregateLost++;return;}
    const previous=aggregates.get(key),duration=raw.durationMs;
    aggregates.set(key,{...raw,firstAt:previous?.firstAt??now(),at:now(),count:(previous?.count||0)+1,timedCount:(previous?.timedCount||0)+(numeric(duration)?1:0),totalMs:(previous?.totalMs||0)+(numeric(duration)?duration:0),maxMs:Math.max(previous?.maxMs||0,duration||0)});
   }catch{failures++;}
  }
  function legacy(type,safe){
   if(cfg.mode==='off')return;
   const expected=['EMPTY_TEXT','WAITING_FINAL','SUPERSEDED','CANCELLED','MANUAL_EDIT_PRESERVED'].includes(safe.editorReason);
   const error=/error|failed|timeout|exhausted|unresolved/.test(safe.stage)&&!expected,warning=/fallback/.test(safe.stage)||safe.editorReason==='MANUAL_EDIT_PRESERVED'&&safe.finalInsertion||/ending/.test(safe.stage)&&['startup-error','queue-error','ack-timeout','flush-error','chunk-timeout','backpressure','socket-error','transport-error','microphone-ended','worklet-error','context-closed','recovery-storage','recovery-limit'].includes(safe.stopReason);
   const raw={code:error?(codes.has(safe.outcome)?safe.outcome:codes.has(safe.errorKind)?safe.errorKind:codes.has(safe.vadFailureCode)?safe.vadFailureCode:'OPERATION_FAILED'):undefined,component:type,category:type==='stt'?safe.scope: /play|pcm|frame|ended|paused|seek|context|destination|worklet/.test(safe.stage)?'playback':'transport',stage:safe.stage,severity:error?'error':warning?'warn':'info',jobId:safe.jobId,sessionId:safe.sessionId,chunkId:safe.chunkId,legacyType:type,details:safe,durationMs:safe.latencyMs};
   if(hot.has(safe.stage))aggregate(raw);else event(raw);
  }
  function start(component,stage,jobId,extra={}){
   if(cfg.mode==='off')return null;
   try{if(!components.has(component)||!stages.has(stage))return null;return{component,stage,jobId:validId(jobId)?jobId:undefined,extra:details(extra),at:mono()};}catch{failures++;return null;}
  }
  function finish(token,extra={},code){if(!token)return;try{const raw={component:token.component,category:token.stage==='persist-packet'?'persistence':token.component==='chrome'?'message':'transport',stage:token.stage,jobId:token.jobId,durationMs:Math.max(0,mono()-token.at),details:{...token.extra,...extra},code,severity:code==='CANCELLED'?'info':code?'error':'info'};if(code)event(raw);else aggregate(raw);}catch{failures++;}}
  function queue(name,jobId){
   jobId=validId(jobId)?jobId:undefined;
   if(!['capture-send','vad-analysis','persist-send','block-admission','gemini-send','tts-player','global-tasks','offscreen-events','stt-admission'].includes(name))return null;
   const key=name+'|'+jobId;
   if(queues.has(key))return queues.get(key);
   if(queues.size>=128){const idle=[...queues].find(([,q])=>q.size===0);if(idle)queues.delete(idle[0]);else{aggregateLost++;return null;}}
   const pending=new Map();let seq=0,peak=0,completed=0,failed=0,cancelled=0,waitSum=0,waitCount=0,durationSum=0,last=mono(),total=0,inFlight=0;
   const tracker={get size(){return pending.size;},enter(extra={}){if(cfg.mode==='off')return null;if(queues.get(key)!==tracker){const existing=queues.get(key);if(existing?.size){aggregateLost++;return null;}if(existing)queues.delete(key);if(queues.size>=128){const idle=[...queues].find(([,q])=>q.size===0);if(!idle){aggregateLost++;return null;}queues.delete(idle[0]);}queues.set(key,tracker);last=mono();}if(pending.size>=2048||pendingTotal>=8192){aggregateLost++;return null;}const token={id:++seq,at:mono(),extra:details(extra)};pending.set(token.id,token);pendingTotal++;peak=Math.max(peak,pending.size);return token;},begin(token){if(!token||!pending.has(token.id)||token.started!==undefined)return;token.started=mono();waitSum+=Math.max(0,token.started-token.at);waitCount++;inFlight++;},leave(token,code){if(!token||!pending.delete(token.id))return;pendingTotal--;if(token.started!==undefined)inFlight--;const duration=Math.max(0,mono()-token.at);if(code==='CANCELLED')cancelled++;else if(code)failed++;else{completed++;total++;durationSum+=duration;}if(cfg.mode==='forensic'||code)(cfg.mode==='forensic'?event:aggregate)({component:name==='tts-player'?'tts':name==='global-tasks'?'system':name==='offscreen-events'?'chrome':'stt',category:'queue',stage:name,jobId,durationMs:duration,details:{...token.extra,waitMs:Math.max(0,(token.started??mono())-token.at)},code,severity:code==='CANCELLED'?'info':code?'error':'info'});},snapshot(){const at=mono(),span=at-last,waiting=[...pending.values()].filter(t=>t.started===undefined),data={size:pending.size,waiting:waiting.length,inFlight,peak,completed,failed,cancelled,total,throughput:span>0?completed*1000/span:0,averageWaitMs:waitCount?waitSum/waitCount:0,meanDurationMs:completed?durationSum/completed:0,oldestMs:pending.size?Math.max(0,at-pending.values().next().value.at):0,oldestWaitingMs:waiting.length?Math.max(0,at-waiting[0].at):0,intervalMs:span};completed=failed=cancelled=waitSum=waitCount=durationSum=0;last=at;return data;},abandon(code='CANCELLED'){for(const token of pending.values())tracker.leave(token,code);}};
   queues.set(key,tracker);tracker.name=name;tracker.jobId=jobId;return tracker;
  }
  function flush(){
   try{
    if(cfg.mode==='off')return;
    for(const raw of aggregates.values())append(stamp({...raw,details:{...raw.details,eventCount:raw.count,...(raw.timedCount?{meanDurationMs:raw.totalMs/raw.timedCount,maxDurationMs:raw.maxMs}:{}),intervalStart:raw.firstAt,intervalEnd:raw.at}}));
    aggregates.clear();
    for(const q of queues.values()){
     const data=q.snapshot();if(data.size||data.completed||data.failed||data.cancelled)event({component:q.name==='tts-player'?'tts':q.name==='global-tasks'?'system':q.name==='offscreen-events'?'chrome':'stt',category:'queue',stage:q.name,jobId:q.jobId,details:data});
    }
   }catch{failures++;}
  }
  function configure(value){cfg=config({...cfg,...value});const old=ring;ring=new Ring(cfg.capacity,cfg.maxBytes);ring.dropped=old.dropped;for(const event of old.values())ring.push(event);if(cfg.mode==='off'){aggregates.clear();for(const q of queues.values()){q.abandon();q.snapshot();}}return cfg;}
  function snapshot(after=0,limit=500){return{version:1,config:{...cfg},sourceId,cursor:sequence,dropped:ring.dropped,aggregateLost,failures,bytes:ring.bytes,retained:ring.length,events:ring.values().filter(e=>e.sequence>after).slice(0,Math.max(1,Math.min(20000,limit)))};}
  function exception(errorEvent,{extensionUrl='',operation='script-error'}={}){
   if(cfg.mode==='off')return;
   try{
    const error=errorEvent?.error||errorEvent?.reason,filename=typeof errorEvent?.filename==='string'?errorEvent.filename:'';
    const stack=typeof error?.stack==='string'?error.stack.slice(0,16384):'',frames=[];
    for(const line of stack.split('\n').slice(1,25)){
     const match=/(\S+?):(\d+):(\d+)\)?$/.exec(line.trim());if(!match)continue;
     const url=match[1].replace(/^.*\(/,'');let file='page-script';
     if(extensionUrl&&url.startsWith(extensionUrl)){const basename=url.slice(extensionUrl.length);file=safeExceptionFiles.has(basename)?basename:'unknown-script';}
     frames.push({file,line:Number(match[2]),column:Number(match[3])});if(frames.length===8)break;
    }
    const local=!!extensionUrl&&(filename.startsWith(extensionUrl)||!filename&&frames.some(frame=>!['page-script','unknown-script'].includes(frame.file)));
    if(!frames.length&&filename){const basename=extensionUrl&&filename.startsWith(extensionUrl)?filename.slice(extensionUrl.length):'page-script';frames.push({file:safeExceptionFiles.has(basename)?basename:'unknown-script',line:errorEvent.lineno,column:errorEvent.colno});}
    const origin=local?'extension':filename||frames.length?'page':'unknown';
    const name=['InvalidStateError','QuotaExceededError','AbortError','VersionError','UnknownError','TransactionInactiveError','Error','TypeError','ReferenceError','RangeError','SyntaxError','DOMException'].includes(error?.name)?error.name:'Error';
    const interrupted=local&&/extension context invalidated/i.test(error?.message||errorEvent?.message||'');
    const safe={exceptionOrigin:origin,exceptionName:name,operation,
     ...(safeStrings.has(error?.cause?.name)?{causeName:error.cause.name}:{}),
     ...(codes.has(error?.cause?.code)?{causeCode:error.cause.code}:{}),...(frames.length?{stack:frames}:{})};
    let hash=2166136261;for(const char of JSON.stringify(safe))hash=Math.imul(hash^char.charCodeAt(0),16777619);safe.fingerprint=(hash>>>0).toString(16).padStart(8,'0');
    const raw={component:local?'chrome':'system',category:'exception',stage:operation==='promise-rejection'?'unhandled-rejection':'unhandled-error',severity:interrupted?'info':'error',code:interrupted?'INVALIDATED_CONTEXT':codes.has(error?.code)?error.code:codes.has(name)?name:operation==='promise-rejection'?'UNHANDLED_REJECTION':'UNHANDLED_ERROR',details:safe};
    // Repeated exceptions retain their occurrence count without flooding the ring.
    if(cfg.mode==='forensic')event(raw);else aggregate(raw);
   }catch{failures++;}
  }
  const api={exception,event,aggregate,legacy,start,finish,queue,flush,append,configure,snapshot,get mode(){return cfg.mode;},get settings(){return{...cfg};},drain(limit){return ring.drain(limit);}};
  function install(root){
   let sending=false,heartbeat=0,configuration=null,retry=null;
   const runtime=root.chrome.runtime;let extensionUrl='';try{extensionUrl=runtime.getURL('');}catch{}
   let stopped=false,detached=false;
   const apply=value=>{if(value)configure(value);};const storageChanged=(changes,area)=>{if(area==='local')apply(changes[CONFIG_KEY]?.newValue);};
   const preferencesChanged=message=>{if(message?.type==='STT_VIEW_PREFS_CHANGED')storageChanged(message.changes,'local');};
   try{configuration=root.chrome.storage.local.get(CONFIG_KEY).catch(async()=>{const reply=await runtime.sendMessage({type:'STT_VIEW_PREFS',keys:[CONFIG_KEY]});return reply?.values||{};}).then(v=>apply(v[CONFIG_KEY])).catch(()=>{});root.chrome.storage.onChanged.addListener(storageChanged);if(context==='content')runtime.onMessage?.addListener(preferencesChanged);}catch{}
   async function send(){
    if(stopped||sending||cfg.mode==='off')return;
    flush();const events=retry||api.drain(128);if(!events.length&&mono()-heartbeat<5000)return;
    sending=true;heartbeat=mono();
    try{const reply=await runtime.sendMessage({type:'DIAGNOSTICS_BATCH',payload:{sourceId,context,events,dropped:ring.dropped,failures}});if(reply?.success===false)throw Error();retry=null;if(reply?.config)apply(reply.config);}catch(error){if(/extension context invalidated/i.test(error?.message||'')){stopped=true;retry=null;detach();}else{retry=events;failures++;}}finally{sending=false;}
   }
   // One IPC batch per context/interval, regardless of packet rate. No caller awaits it.
   const timer=root.setInterval(()=>{void send();},500);timer?.unref?.();
   const onError=e=>exception(e,{extensionUrl,operation:'script-error'}),onRejection=e=>exception(e,{extensionUrl,operation:'promise-rejection'}),onEnding=()=>{event({component:'system',category:'lifecycle',stage:'context-ending'});void send();};
   function detach(){
    if(detached)return;detached=true;stopped=true;retry=null;
    // Invalidated Chrome API objects can throw even while their properties exist.
    for(const release of [()=>root.clearInterval?.(timer),()=>root.chrome?.storage?.onChanged?.removeListener?.(storageChanged),()=>runtime.onMessage?.removeListener?.(preferencesChanged),
     ()=>root.removeEventListener?.('error',onError),()=>root.removeEventListener?.('unhandledrejection',onRejection),()=>root.removeEventListener?.('pagehide',onEnding)])try{release();}catch{}
   }
   root.addEventListener?.('error',onError);root.addEventListener?.('unhandledrejection',onRejection);root.addEventListener?.('pagehide',onEnding);
   if(context!=='central')event({component:'system',category:'lifecycle',stage:'context-started'});
   api.ready=configuration;api.send=send;api.detach=detach;
  }
  api.install=install;
  return api;
 }
 function filter(events,{component='',severity='',jobId='',after=0}={}){return events.filter(e=>e.sequence>after&&(!component||e.component===component)&&(!severity||e.severity===severity)&&(!jobId||e.jobId===jobId));}
 class View{
  constructor(){this.paused=false;this.after=0;this.events=[];this.cursor=0;}
  update(snapshot){if(this.paused)return false;this.events=snapshot.events;this.cursor=snapshot.cursor;return true;}
  clear(){this.after=this.cursor;this.events=[];}
  visible(filters){return filter(this.events,{...filters,after:this.after});}
 }
 return{create,sanitize,config,Ring,View,filter,CONFIG_KEY,CHECKPOINT_KEY,DEFAULTS,validId};
});
