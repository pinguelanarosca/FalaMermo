(()=>{
'use strict';
const manager=new LiveSessions.LiveSessionManager(),jobs=new Map(),dictations=new Map(),legacyPlayers=new Map();
// Live jobs own their identity. A visual player/route must never replace another job.
const routeKey=p=>p.jobId||p.tabId+':'+(p.frameId||0)+':'+(p.playerId||'');
const jobViews=new Map(),eventQueues=new Map(),unacknowledged=new Map(),recoveryMaintenance=new Set();
// Only this queue grants audible output. Synthesis may continue while another task plays.
let playbackQueue=Promise.resolve(),latestIntent=0,globalVolume=1,globalVolumeInitialized=false;
const tabIntents=new Map(),playbackScope=player=>player.payload?.jobId??player.jobId??player.tabId??0,latestFor=player=>tabIntents.get(playbackScope(player))||0;
const playbackPlayers=new Set(),MIB=1024*1024,DEFAULT_TTS_CACHE_MIB=64;
let playbackCacheLimit=DEFAULT_TTS_CACHE_MIB*MIB;
function applyPlaybackCacheLimit(value){
 playbackCacheLimit=(Number.isInteger(value)&&value>=1&&value<=256?value:DEFAULT_TTS_CACHE_MIB)*MIB;
}
// Opportunistic replay only. Active buffers always have priority over a replay copy.
const replays=new Map();
let replayBytes=0;
function forgetReplay(id){
 const entry=replays.get(id);
 if(entry){
  const player=jobs.get(id)?.player;
  if(player?.replay===entry)player.replay=null;
  replayBytes-=entry.bytes;replays.delete(id);
 }
}
function makeRoom(bytes){
 while(replays.size&&playbackBytes()+bytes>playbackCacheLimit)forgetReplay(replays.keys().next().value);
}
function replayKey(p){
 return JSON.stringify([p.text,p.voiceName,p.modelId,p.systemInstruction,p.selectionReadingInstruction,p.verbatimSelection]);
}
function playbackBytes(){
 let bytes=replayBytes;
 for(const player of playbackPlayers){
  if(!player.blocks)continue;
  bytes+=player.stagedBytes||0;
  bytes+=Math.max(0,player.enqueuedFrames-player.availableStart)*Float32Array.BYTES_PER_ELEMENT;
  for(const block of player.blocks.values()){
   for(const chunk of block.chunks)bytes+=chunk.cacheBytes;
  }
 }
 return bytes;
}
function playbackIntent(player,intent){player.intent=Number.isSafeInteger(intent)?intent:latestIntent+1;latestIntent=Math.max(latestIntent,player.intent);tabIntents.set(playbackScope(player),Math.max(latestFor(player),player.intent));player.desired='play';player.globalPauseOwned=false;playbackPlayers.add(player);}
function coordinate(work){const task=playbackQueue.catch(()=>{}).then(work);playbackQueue=task.catch(()=>{});return task;}
function activatePlayback(player){
 return coordinate(async()=>{
  if(player.stopped||player.desired!=='play')return;
  if(player.intent!==latestFor(player)){
   player.desired='pause';
   await player.pause(true);
   return;
  }
  // A resume without PCM arms this request without taking output away from another job.
  if(player.managed&&!player.authorized&&!player.hasPlayablePcm()){
   await player.pause(false);
   if(!player.stopped&&!player.paused){
    player.flush();
    await player.publishPlaybackState();
   }
   return;
  }
  for(const other of playbackPlayers){
   if(other===player||other.stopped||!other.authorized||playbackScope(other)!==playbackScope(player))continue;
   other.desired='pause';
   other.authorized=false;
   await other.pause(true);
  }
  if(player.stopped||player.desired!=='play'||player.intent!==latestFor(player)){
   if(!player.stopped){player.desired='pause';await player.pause(true);}
   return;
  }
  player.authorized=true;
  try{
   if(player.managed){
    await player.pause(false);
    if(player.stopped)return;
    if(player.desired!=='play'||player.intent!==latestFor(player)){
     player.authorized=false;
     player.desired='pause';
     await player.pause(true);
     return;
    }
    player.gain.gain.value=effectiveVolume(player);
    player.flush();
    await player.publishPlaybackState();
   }else await player.pause(false);
  }catch(error){
   player.authorized=false;
   throw error;
  }
 });
}
function effectiveVolume(player){return player.volume*globalVolume;}
function outputPlaying(player){
 return !player.stopped&&player.authorized&&(player.audio
  ? !player.audio.paused&&!player.audio.ended
  : !player.paused&&player.rendering===true);
}
function globalPlaybackState(){return {
 playing:[...playbackPlayers].some(outputPlaying),
 resumeJobs:[...playbackPlayers].filter(player=>!player.stopped&&player.globalPauseOwned)
  .map(player=>({jobId:player.payload?.jobId??player.jobId,requestId:player.payload?.requestId??player.requestId}))
};}
async function togglePlaybackGroup(action){
 const players=[...playbackPlayers];
 const playing=players.filter(outputPlaying);
 const pause=action==='pause'||(action!=='resume'&&playing.length>0);
 const participants=pause?playing:players.filter(player=>!player.stopped&&player.globalPauseOwned);
 const errors=[];
 if(pause){
  for(const player of participants){
   player.globalPauseOwned=true;player.desired='pause';player.authorized=false;
   if(player.gain)player.gain.gain.value=0;
   if(player.audio)player.audio.pause();
  }
  await coordinate(async()=>{
   for(const player of participants)try{
    if(!player.stopped&&player.globalPauseOwned&&player.desired==='pause')await player.pause(true);
   }catch(error){errors.push(error.message);}
  });
 }else{
  for(const player of participants.sort((a,b)=>a.intent-b.intent)){
   if(player.stopped||!player.globalPauseOwned)continue;
   player.desired='play';
   try{
    await activatePlayback(player);
    if(!player.stopped&&(player.audio?player.audio.paused:player.paused))throw Error('Player não confirmou retomada.');
    player.globalPauseOwned=false;
   }catch(error){
    player.desired='pause';player.authorized=false;
    if(player.gain)player.gain.gain.value=0;
    errors.push(error.message);
   }
  }
 }
 return {success:errors.length===0,handled:participants.length>0,playback:globalPlaybackState(),...(errors.length?{error:errors.join(' ')}:{})};
}

function viewFor(p){let v=jobViews.get(p.jobId);if(!v||v.requestId!==p.requestId){v={jobId:p.jobId,type:p.operation==='STT_LIVE_START'?'STT':'TTS',origin:{tabId:p.tabId||0,frameId:p.frameId||0,documentId:p.documentId||null},playerId:p.playerId,requestId:p.requestId,status:'connecting',...(p.narration?{narration:true}:{}),text:p.operation==='STT_LIVE_START'?'':p.text||'',partialText:'',createdAt:Date.now(),updatedAt:Date.now(),eventSeq:0,progress:{}};jobViews.set(p.jobId,v);}return v;}
function applyView(p,event,extra){if(!p.jobId)return;const v=viewFor(p);v.eventSeq++;v.updatedAt=Date.now();if(extra.modelId)v.modelId=extra.modelId;
 if(['stt-partial','stt-segment','stt-final'].includes(event)){
  if(typeof extra.previewText==='string')v.previewText=extra.previewText;
  else delete v.previewText;
 }
 if(p.editorDelivery&&!extra.previewOnly&&['stt-partial','stt-segment','stt-final'].includes(event)){
  v.textRevision=v.eventSeq;v.textSequence=extra.sequence;v.publishedAt=extra.publishedAt;v.transcriptFinal=event==='stt-final';
  v.editorProjection=event==='stt-final'?null:extra.editorProjection??null;
  v.editorProjectionBoundaries=v.editorProjection?extra.editorProjectionBoundaries:undefined;
  v.editorProjectionJoinOffsets=v.editorProjection?extra.editorProjectionJoinOffsets:undefined;
 }
 if(Array.isArray(extra.textBoundaries))v.textBoundaries=extra.textBoundaries.map(pair=>[...pair]);
 if(Array.isArray(extra.joinOffsets))v.joinOffsets=[...extra.joinOffsets];
 else if(event==='stt-final')delete v.joinOffsets;
 else if(event==='stt-final')delete v.textBoundaries;
 if(event==='play'||event==='first-playback')v.status='playing';if(event==='buffering')v.status='connecting';if(event==='pause'){v.status='paused';v.pausedAt=Date.now();}if(event==='ended')v.status='completed';if(event==='error'||event==='stt-error'){v.status='error';v.incomplete=true;v.error=extra.error;}
 if(event==='playback-warning'){v.warning=extra.warning;v.capacityWarning=true;}
 if(event==='cancelled'||event==='stt-cancelled'){v.status='cancelled';v.incomplete=true;}
 if(event==='setup-complete'&&v.type==='STT')v.status='recording';
 if(event==='stt-origin-lost'){v.incomplete=true;v.status='waiting';v.originLost=true;}
 if(event==='stt-warning'){v.incomplete=v.incomplete||extra.incomplete!==false;v.error=extra.warning;}
 if(event==='stt-status')v.status=/Transformando/i.test(extra.status)?'transforming':/Finalizando/i.test(extra.status)?'flushing':/Inserindo/i.test(extra.status)?'inserting':/Gravando/i.test(extra.status)?'recording':'waiting';
 if(event==='stt-partial'){if(typeof extra.confirmedText==='string')v.text=extra.confirmedText;v.partialText=typeof extra.partialText==='string'?extra.partialText:extra.confirmed?'':extra.text||'';}
 if(event==='stt-segment'){v.text=typeof extra.confirmedText==='string'?extra.confirmedText:[v.text,extra.text].filter(Boolean).join(' ');v.partialText='';}
 if(event==='stt-final'&&extra.contextualDiscards?.length)v.contextualDiscards=extra.contextualDiscards;
 if(event==='stt-final'){v.text=extra.text||'';v.partialText='';v.status='inserting';v.incomplete=extra.incomplete===true||v.incomplete===true;}
 if(event==='block-complete')v.progress={...v.progress,completedBlocks:extra.completed,totalBlocks:extra.blocks};
 if(extra.status&&typeof extra.status==='object'){v.paused=extra.status.paused;const {currentTime,duration,availableStart,availableEnd,volume,playbackRate,contextState,workletPaused,outputMuted,outputActive,signalActive,positionFrame,controlSeq}=extra.status;v.progress={...v.progress,currentTime,duration,availableStart,availableEnd,volume,playbackRate,contextState,workletPaused,outputMuted,outputActive,signalActive,positionFrame,controlSeq};}
 return v;
}
function eventTimeout(promise){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Confirmação de evento indisponível.')),5000);})]).finally(()=>clearTimeout(timer));}
function acknowledgeEvent(jobId,requestId,eventSeq){
 const pending=unacknowledged.get(jobId);
 if(pending&&pending.requestId===requestId&&pending.eventSeq<=eventSeq)unacknowledged.delete(jobId);
}
function validEventAck(reply,jobId,eventSeq){
 return reply?.success===true&&reply.jobId===(jobId??null)&&reply.eventSeq===(eventSeq??null)&&
  ['applied','duplicate','discarded'].includes(reply.result);
}
let eventRecoveryTimer;
function retryEventRecovery(delay=250){
 if(eventRecoveryTimer||panicCleanup)return;
 eventRecoveryTimer=setTimeout(async()=>{
  let retry=false;
  for(const [jobId,pending] of unacknowledged){
   if(!pending.failed)continue;
   const view=jobViews.get(jobId);
   if(!view||panicCleanup)continue;
   const job=structuredClone(view);
   try{
    const reply=await eventTimeout(chrome.runtime.sendMessage({type:'LIVE_OFFSCREEN_RECONCILE',target:'background',payload:job}));
    if(!validEventAck(reply,jobId,job.eventSeq))throw Error('Reconciliação não confirmada.');
    acknowledgeEvent(jobId,job.requestId,reply.eventSeq);
   }catch{retry=true;}
  }
  eventRecoveryTimer=null;
  if(retry||[...unacknowledged.values()].some(item=>item.failed))retryEventRecovery(Math.min(delay*2,15000));
  notifyIdle();
 },delay);
}
const nextHypothesis=new Map();
function publicEvent(payload,event,extra={}){const current=jobs.get(routeKey(payload));if(current&&current.payload.requestId!==payload.requestId)return Promise.resolve();globalThis.LiveTtsDiagnostics?.captureEvent(payload,event,extra);if(event==='block-complete')globalThis.FalaDiagnostics?.event({component:'tts',category:'generation',stage:'block-complete',jobId:payload.jobId,details:{blockId:extra.blockId,blocks:extra.blocks,completed:extra.completed}});const v=applyView(payload,event,extra);
 const trace=globalThis.DiagnosticsTraceHooks;
 if(trace?.active(payload.jobId)&&['stt-partial','stt-final','stt-segment'].includes(event)){
  const safe=value=>typeof value==='string'?LiveConfig.redactSecrets(value,payload.apiKeys):undefined;
  trace.emit(payload.jobId,'revision.state',{kind:event,revision:v?.eventSeq,sequence:extra.sequence,
   text:safe(extra.confirmedText??extra.text),text2:safe(extra.partialText??extra.previewText),final:event==='stt-final',provisional:extra.previewOnly===true},
   {refs:{revision:v?.eventSeq,block:extra.sequence},follow:extra.sequence?'merge:'+extra.sequence:undefined,phase:'enqueued'});
 }
 const {apiKeys,apiKey,schedulerPolicy,text,systemInstruction,advancedJson,customVocabulary,transformInstruction,previewAgent,sttRecognition,...safe}=payload;let packet={...safe,event,...extra,eventSeq:v?.eventSeq};
 const id=payload.jobId||'legacy',previous=eventQueues.get(id)||Promise.resolve();
 const hypothesis=event==='stt-partial';
 const queued=nextHypothesis.get(id);
 const pending={requestId:packet.requestId,eventSeq:packet.eventSeq};
 if(v)unacknowledged.set(id,pending);
 if(panicCleanup)return Promise.resolve();
 if(hypothesis&&queued&&queued.packet.requestId===packet.requestId){
  queued.packet=packet;queued.pending=pending;queued.at=performance.now();
  return queued.delivered;
 }
 nextHypothesis.delete(id);
 const slot={packet,pending,at:performance.now()};
 if(hypothesis)nextHypothesis.set(id,slot);
 const diagnosticQueue=globalThis.FalaDiagnostics?.queue('offscreen-events',payload.jobId),diagnostic=diagnosticQueue?.enter();
 const delivered=previous.catch(()=>{}).then(async()=>{
  if(nextHypothesis.get(id)===slot)nextHypothesis.delete(id);
  packet=slot.packet;
  diagnosticQueue?.begin(diagnostic);
  if(hypothesis&&performance.now()-slot.at>3000){
   slot.pending.failed=true;
   if(v)retryEventRecovery();
   return;
  }
  for(let attempt=0;attempt<(hypothesis?1:3);attempt++){
   try{
    const ack=await eventTimeout(chrome.runtime.sendMessage({type:'LIVE_OFFSCREEN_EVENT',target:'background',payload:packet}));
    if(!validEventAck(ack,packet.jobId,packet.eventSeq))throw Error('Evento não confirmado.');
    acknowledgeEvent(id,packet.requestId,packet.eventSeq);
    return;
   }catch{/* A mesma revisão pode ser reenviada com segurança. */}
  }
  slot.pending.failed=true;
  if(v)retryEventRecovery();
  void globalThis.LiveSttDiagnostics?.emit({jobId:id,scope:'transport',stage:'event-delivery-error',outcome:'EVENT_DELIVERY_FAILED'});
 });
 slot.delivered=delivered;eventQueues.set(id,delivered);void delivered.finally(()=>{diagnosticQueue?.leave(diagnostic);if(eventQueues.get(id)===delivered)eventQueues.delete(id);});return delivered;
}
function activeJobIds(){return[...jobs.values()].map(j=>j.payload.jobId).concat([...dictations.keys()]);}
let idleReplayTimer;
function notifyIdle(){
 if(jobs.size||dictations.size||legacyPlayers.size||recoveryMaintenance.size)return;
 if(replayBytes){
  // Brief replay window, without keeping an AudioContext or a socket alive for it.
  if(!idleReplayTimer)idleReplayTimer=setTimeout(()=>{
   idleReplayTimer=null;
   if(jobs.size||dictations.size||legacyPlayers.size)return;
   for(const id of replays.keys())forgetReplay(id);
   notifyIdle();
  },20000);
  return;
 }
 clearTimeout(idleReplayTimer);idleReplayTimer=null;
 void Promise.all([...eventQueues.values(),...(sttScheduler?[sttScheduler.flush()]:[])]).then(async()=>{
  if(jobs.size||dictations.size||legacyPlayers.size||recoveryMaintenance.size||unacknowledged.size||replayBytes)return;
  // The engine is already idle. Give the diagnostic writer a bounded chance to acknowledge its tail.
  await globalThis.DiagnosticsTraceHooks?.finishOffscreen()?.catch(()=>{});
  if(jobs.size||dictations.size||legacyPlayers.size||recoveryMaintenance.size||unacknowledged.size||replayBytes)return;
  chrome.runtime.sendMessage({type:'LIVE_OFFSCREEN_IDLE',target:'background',payload:{}}).catch(()=>{});
 });}
function globalSnapshot(){const active=new Set(activeJobIds());const recent=[...jobViews.values()].filter(v=>active.has(v.jobId)||unacknowledged.has(v.jobId)||Date.now()-v.updatedAt<86400000);const terminal=recent.filter(v=>!active.has(v.jobId)).sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,50);for(const [id]of jobViews)if(!active.has(id)&&!unacknowledged.has(id)&&!terminal.some(v=>v.jobId===id))jobViews.delete(id);return{success:true,playback:{volume:globalVolume,...globalPlaybackState()},activeJobIds:[...active],pendingEvents:unacknowledged.size,pendingRecoveryMaintenance:recoveryMaintenance.size,jobs:structuredClone([...recent.filter(v=>active.has(v.jobId)||unacknowledged.has(v.jobId)&&!terminal.includes(v)),...terminal])};}
function legacyEvent(payload,event,status){chrome.runtime.sendMessage({type:'TTS_PLAYBACK_EVENT',target:'background',payload:{tabId:payload.tabId,frameId:payload.frameId||0,playerId:payload.playerId,event,status}}).catch(()=>{});}
const playbackDiagnostics=[];
globalThis.LivePlaybackDiagnostics={snapshot:()=>structuredClone(playbackDiagnostics)};
function pcmFormat(bytes,mimeType='audio/pcm;rate=24000'){
 if(!/^audio\/pcm(?:;|$)/i.test(mimeType))throw new Error('Formato de áudio Live não é PCM.');
 if(bytes.byteLength%2)throw new Error('PCM Int16 desalinhado: quantidade ímpar de bytes.');
 const rate=Number(mimeType.match(/(?:^|;)\s*rate=(\d+)/i)?.[1]||24000),channels=Number(mimeType.match(/(?:^|;)\s*channels=(\d+)/i)?.[1]||1);
 if(!Number.isFinite(rate)||rate<=0||channels!==1)throw new Error('PCM Live exige taxa válida e um canal.');
 if(bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WAVE')throw new Error('Header WAV inesperado no PCM Live bruto.');
 return{mimeType,encoding:'PCM signed Int16',bitDepth:16,endianness:'little',sampleRate:rate,channels,bytes:bytes.byteLength,frames:bytes.byteLength/2};
}
function resampledFrames(frames,rate){return Math.max(1,Math.round(frames/rate));}
function toFloat(bytes,rate){if(!bytes.byteLength)return new Float32Array(0);pcmFormat(bytes);const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),n=bytes.byteLength/2,output=new Float32Array(resampledFrames(n,rate));for(let i=0;i<output.length;i++){const p=i*rate,a=Math.min(n-1,Math.floor(p)),b=Math.min(n-1,a+1),t=p-a;output[i]=(view.getInt16(a*2,true)*(1-t)+view.getInt16(b*2,true)*t)/32768;}return output;}
class OrderedPlaybackBuffer{
 constructor(payload){this.payload=payload;this.blocks=new Map();this.next=0;this.stopped=false;this.paused=false;this.volume=Math.max(0,Math.min(1,payload.volume??1));this.rate=Math.max(.5,Math.min(2,payload.playbackRate??1));this.pending=0;this.seq=0;this.firstPlayedAt=null;this.rendering=false;this.publishedPlaybackState=null;this.positionFrame=0;this.enqueuedFrames=0;this.availableStart=0;this.controlSeq=0;this.ackSeq=0;this.workletPaused=false;this.controlQueue=Promise.resolve();this.controlAcks=new Map();this.controlling=false;}
 hasPlayablePcm(){
  return this.enqueuedFrames>this.positionFrame||Boolean(this.blocks.get(this.next)?.chunks.length);
 }
 hasCachedPcm(){
  return this.enqueuedFrames>this.availableStart||[...this.blocks.values()].some(block=>block.chunks.length>0);
 }
 playbackState(){
  if(this.paused)return 'paused';
  if(this.rendering&&this.authorized&&this.ctx?.state==='running')return 'playing';
  return 'connecting';
 }
 publishPlaybackState(){
  const state=this.playbackState();
  if(state===this.publishedPlaybackState||this.stopped)return;
  this.publishedPlaybackState=state;
  if(state==='playing'&&!this.firstPlaybackPublished){
   this.firstPlaybackPublished=true;
   publicEvent(this.payload,'first-playback',{firstPcmPlayedAt:Date.now(),status:this.status()});
  }
  return publicEvent(this.payload,state==='playing'?'play':'buffering',{status:this.status()});
 }
 status(ended=false){return{playbackState:this.playbackState(),outputActive:this.authorized===true&&!this.paused,signalActive:this.signalActive===true,jobId:this.payload.jobId,playerId:this.payload.playerId,requestId:this.payload.requestId,seq:++this.seq,currentTime:this.positionFrame/(this.ctx?.sampleRate||24000),duration:this.enqueuedFrames/(this.ctx?.sampleRate||24000),availableStart:this.availableStart/(this.ctx?.sampleRate||24000),availableEnd:this.enqueuedFrames/(this.ctx?.sampleRate||24000),paused:ended?false:this.paused,ended,volume:this.volume,playbackRate:this.rate,contextState:this.ctx?.state,workletPaused:this.workletPaused,outputMuted:this.stopped||this.gain?.gain.value===0,positionFrame:this.positionFrame,controlSeq:this.ackSeq};}
 record(stage,extra={}){const trace=globalThis.DiagnosticsTraceHooks;
 if(trace?.active(this.payload.jobId))trace.emit(this.payload.jobId,'tts.state',{kind:stage,block:extra.blockId,
  sampleRate:this.ctx?.sampleRate,bytes:extra.bytes,durationMs:extra.durationMs,status:this.ctx?.state},{refs:{block:extra.blockId}});
 const event={jobId:this.payload.jobId,stage,at:Date.now(),contextState:this.ctx?.state||null,contextSampleRate:this.ctx?.sampleRate||null,...extra};let log=playbackDiagnostics.find(x=>x.jobId===event.jobId);if(!log){log={jobId:event.jobId,events:[]};playbackDiagnostics.push(log);if(playbackDiagnostics.length>12)playbackDiagnostics.shift();}log.events.push(event);if(log.events.length>60)log.events.shift();globalThis.LiveTtsDiagnostics?.capturePlayback(globalThis.LivePlaybackDiagnostics.snapshot().find(x=>x.jobId===event.jobId));publicEvent(this.payload,'pcm-diagnostic',event);}
 connectEffects(){const p=this.payload;let output=this.node;if([p.bass,p.mid,p.treble].some(value=>Number.isFinite(value)&&value!==0)){this.filters=[];for(const [type,frequency,value]of [['lowshelf',250,p.bass],['peaking',1200,p.mid],['highshelf',3500,p.treble]]){const filter=this.ctx.createBiquadFilter();filter.type=type;filter.frequency.value=frequency;filter.gain.value=value||0;if(type==='peaking')filter.Q.value=.8;output.connect(filter);output=filter;this.filters.push(filter);}}
  const intensity=(p.ambienceIntensity??30)/100;if(p.ambience&&p.ambience!=='none'&&intensity>0){const seconds={studio:.35,room:.75,warm:1.1,hall:1.8}[p.ambience]||.6,length=Math.floor(this.ctx.sampleRate*seconds),impulse=this.ctx.createBuffer(2,length,this.ctx.sampleRate);for(let channel=0;channel<2;channel++){const values=impulse.getChannelData(channel);for(let i=0;i<length;i++)values[i]=(Math.random()*2-1)*Math.pow(1-i/length,p.ambience==='hall'?2:3);}this.convolver=this.ctx.createConvolver();this.convolver.buffer=impulse;const dry=this.ctx.createGain(),wet=this.ctx.createGain();dry.gain.value=1-Math.min(.75,intensity*.7);wet.gain.value=Math.min(.75,intensity*.75);output.connect(dry);output.connect(this.convolver);this.convolver.connect(wet);dry.connect(this.gain);wet.connect(this.gain);}else output.connect(this.gain);this.gain.connect(this.ctx.destination);this.node.port.postMessage({type:'pitch',value:p.pitchMultiplier??1});
 }
 init(){return this.ready||=this.initialize();}
 async initialize(){try{this.ctx=new AudioContext({sampleRate:24000,latencyHint:'interactive'});await this.ctx.audioWorklet.addModule(chrome.runtime.getURL('pcm-player-worklet.js'));if(this.stopped)throw Object.assign(new Error('Reprodução cancelada.'),{cancelled:true});this.node=new AudioWorkletNode(this.ctx,'gemini-pcm-player');this.record('worklet-ready');this.node.port.onmessage=e=>{if(this.stopped)return;const data=e.data;if(data.type==='visual-level'){
 const now=performance.now();if(!this.visualBusy&&now-(this.visualAt||0)>=50&&Number.isFinite(data.level)&&!this.paused&&!this.controlling&&(!this.managed||this.authorized)&&this.ctx?.state==='running'&&this.gain?.gain.value>0){
  this.visualAt=now;this.visualBusy=true;try{Promise.resolve(chrome.runtime.sendMessage({type:'HUD_AUDIO_SAMPLE',kind:'tts',jobId:this.payload.jobId,requestId:this.payload.requestId,level:Math.max(0,Math.min(1,data.level))})).catch(()=>{}).finally(()=>{this.visualBusy=false;});}catch{this.visualBusy=false;}
 }return;}if(data.type==='signal-state'){this.signalActive=data.active===true;publicEvent(this.payload,'position',{status:this.status()});}if(data.type==='control-ack'){const pending=this.controlAcks.get(data.controlSeq);if(!pending||data.command!==pending.command||typeof data.paused!=='boolean'||!Number.isFinite(data.frame)||!Number.isFinite(data.availableStart))return;if(pending.command==='pause'&&data.paused!==pending.value)return;this.controlAcks.delete(data.controlSeq);clearTimeout(pending.timer);this.ackSeq=data.controlSeq;this.workletPaused=data.paused;this.positionFrame=data.frame;this.availableStart=data.availableStart;pending.resolve(data);return;}if(data.type==='position'){this.positionFrame=data.frame;this.availableStart=data.availableStart;if(!this.controlling)publicEvent(this.payload,'position',{status:this.status()});this.maybeEnd();}if(data.type==='drain'){const diagnosticIndex=++this.diagnosticDrained;this.diagnosticQueue?.leave(this.diagnosticPlaying?.get(diagnosticIndex));this.diagnosticPlaying?.delete(diagnosticIndex);this.pending=Math.max(0,this.pending-1);this.maybeEnd();}if(data.type==='first-played'&&this.firstPlayedAt===null){
 this.firstPlayedAt=performance.now();
 this.record('first-frame-consumed',data);
 if(!this.managed&&!this.paused&&!this.controlling){
  publicEvent(this.payload,'first-playback',{firstPcmPlayedAt:Date.now(),status:this.status()});
  publicEvent(this.payload,'play',{status:this.status()});
 }
}
if(data.type==='playback-state'&&this.managed&&data.controlSeq===this.ackSeq){
 this.rendering=data.rendering===true;
 if(!this.paused&&!this.controlling&&this.authorized)void this.publishPlaybackState();
}};this.gain=this.ctx.createGain();this.gain.gain.value=this.managed?0:effectiveVolume(this);this.connectEffects();this.record('destination-connected',{volume:this.volume,muted:this.volume===0,paused:this.paused,playbackRate:this.rate});await this.ctx.resume();if(this.ctx.state!=='running')throw new Error('AudioContext não iniciou: '+this.ctx.state);this.record('context-running');}catch(error){this.stop();throw error;}}
 add(index,bytes,done=false,mimeType){
  if(this.stopped)return;
  let chunk;
  if(bytes?.length){
   const format=pcmFormat(bytes,mimeType);
   const rate=format.sampleRate/(this.ctx.sampleRate||24000);
   // Reserve the larger representation before this chunk can wait in a paused or out-of-order block.
   const cacheBytes=Math.max(bytes.byteLength,resampledFrames(format.frames,rate)*Float32Array.BYTES_PER_ELEMENT);
   if(this.managed)makeRoom(cacheBytes);
   if(this.managed&&playbackBytes()+cacheBytes>playbackCacheLimit){
    throw Object.assign(Error('Limite de '+(playbackCacheLimit/MIB)+' MiB do cache de reprodução atingido. Geração interrompida; áudio já recebido preservado em pausa. Libere outras narrações com Stop antes de gerar novamente.'),{code:'PLAYBACK_CACHE_LIMIT'});
   }
   chunk={bytes,format,rate,cacheBytes};
   if(this.replay){
    const record=this.replay;
    if(!replays.has(this.payload.jobId)||playbackBytes()+cacheBytes+bytes.byteLength>playbackCacheLimit){
     forgetReplay(this.payload.jobId);this.replay=null;
    }else{
     record.parts.push({index,bytes,mimeType});
     record.required+=cacheBytes;record.bytes+=bytes.byteLength;replayBytes+=bytes.byteLength;
    }
   }
  }
  let block=this.blocks.get(index);
  if(!block){
   block={chunks:[],done:false};
   this.blocks.set(index,block);
  }
  if(chunk){
   if(!block.received){
    block.received=true;
    this.record('pcm-received',{blockId:index,...chunk.format});
   }
   this.diagnosticQueue??=globalThis.FalaDiagnostics?.queue('tts-player',this.payload.jobId);
   chunk.diagnostic=this.diagnosticQueue?.enter({blockId:index,bytes:chunk.bytes.length});
   block.chunks.push(chunk);
  }
  if(done)block.done=true;
  this.flush();
 }
 discard(index){
  if(this.replay?.parts.some(part=>part.index===index)){forgetReplay(this.payload.jobId);this.replay=null;}
  if(index>=this.next){for(const chunk of this.blocks.get(index)?.chunks||[])this.diagnosticQueue?.leave(chunk.diagnostic,'CANCELLED');this.blocks.delete(index);}}
 flush(){if(this.stopped||this.paused)return;if(this.managed&&!this.authorized){
  while(this.blocks.get(this.next)?.done&&!this.blocks.get(this.next).chunks.length){this.blocks.delete(this.next);this.next++;}this.maybeEnd();
  if(this.blocks.get(this.next)?.chunks.length&&!this.activation&&this.desired==='play'){
   this.activation=activatePlayback(this).catch(error=>publicEvent(this.payload,'playback-warning',{warning:error.message})).finally(()=>{this.activation=null;});
  }return;
 }
 while(true){
  const block=this.blocks.get(this.next);
  if(!block)return;
  while(block.chunks.length){
   const {bytes,format,rate,diagnostic}=block.chunks.shift(),pcm=toFloat(bytes,rate);
   this.diagnosticQueue?.begin(diagnostic);this.diagnosticEnqueued=(this.diagnosticEnqueued||0)+1;this.diagnosticDrained??=0;if(diagnostic)(this.diagnosticPlaying??=new Map()).set(this.diagnosticEnqueued,diagnostic);
   const frames=pcm.length;
   this.node.port.postMessage({type:'rate',value:this.rate});
   this.node.port.postMessage({type:'enqueue',buffer:pcm.buffer,blockId:this.next},[pcm.buffer]);
   this.pending++;
   this.enqueuedFrames+=frames;
   if(!block.enqueued){
    block.enqueued=true;
    this.record('player-enqueue',{blockId:this.next,frames,sourceBytes:format.bytes});
   }
  }
  if(!block.done)return;
  this.blocks.delete(this.next);
  this.next++;
 }}
 maybeEnd(){if(!this.stopped&&!this.paused&&!this.controlling&&this.generationDone&&this.pending===0&&this.positionFrame>=this.enqueuedFrames&&this.next>=this.totalBlocks){publicEvent(this.payload,'ended',{status:this.status(true)});jobs.delete(routeKey(this.payload));this.stop();notifyIdle();}}
 control(work){const task=this.controlQueue.catch(()=>{}).then(async()=>{await this.ready;if(this.stopped||!this.node)throw Error('Player PCM encerrado.');this.controlling=true;try{return await work();}catch(error){if(this.stopped)throw error;this.gain.gain.value=0;await this.contextAction('suspend','suspended').catch(()=>{});if(this.stopped)throw error;this.rendering=false;this.authorized=false;this.record('control-error',{...this.status()});if(this.managed&&!this.paused)void this.publishPlaybackState();throw error;}finally{this.controlling=false;this.maybeEnd();}});this.controlQueue=task.catch(()=>{});return task;}
 async contextAction(action,state){let timer;try{await Promise.race([this.ctx[action](),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout AudioContext '+action+'.')),3000);})]);if(this.stopped||this.ctx.state!==state)throw Error('AudioContext não confirmou '+action+': '+this.ctx.state);}finally{clearTimeout(timer);}}
 workletCommand(command,values){const controlSeq=++this.controlSeq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.controlAcks.delete(controlSeq);reject(Error('Worklet não confirmou '+command+'.'));},3000);this.controlAcks.set(controlSeq,{resolve,reject,timer,command,value:values.value});this.node.port.postMessage({type:command,...values,controlSeq});});}
 seek(deltaSeconds){return this.control(async()=>{if(![-5,5].includes(deltaSeconds)||!this.enqueuedFrames)throw Error('Buffer PCM navegável indisponível.');if(this.paused)await this.contextAction('resume','running');await this.workletCommand('seek',{deltaSeconds});if(this.paused)await this.contextAction('suspend','suspended');this.record('seeked',{...this.status()});await publicEvent(this.payload,'position',{status:this.status()});return this.status();});}
 pause(value){return this.control(async()=>{if(this.paused===value&&this.workletPaused===value&&this.ctx.state===(value?'suspended':'running'))return this.status();if(value){this.rendering=false;this.gain.gain.value=0;if(this.ctx.state==='suspended')await this.contextAction('resume','running');await this.workletCommand('pause',{value:true});await this.contextAction('suspend','suspended');}else{await this.contextAction('resume','running');if(this.managed&&this.authorized&&(this.desired!=='play'||this.intent!==latestFor(this)))return this.status();this.gain.gain.value=!this.managed||this.authorized?effectiveVolume(this):0;await this.workletCommand('pause',{value:false});}if(this.stopped)throw Error('Player PCM encerrado.');this.paused=value;if(!value&&!this.managed)this.flush();this.record(value?'paused':'resumed',{...this.status()});if(value)this.publishedPlaybackState='paused';if(value||!this.managed)await publicEvent(this.payload,value?'pause':'play',{status:this.status()});return this.status();});}
 set(volume,rate){if(Number.isFinite(volume)){this.volume=Math.max(0,Math.min(1,volume));if(this.gain&&!this.paused&&!this.controlling&&(!this.managed||this.authorized))this.gain.gain.value=effectiveVolume(this);}if(Number.isFinite(rate)){this.rate=Math.max(.5,Math.min(2,rate));this.node?.port.postMessage({type:'rate',value:this.rate});}this.record('settings-applied',{volume:this.volume,playbackRate:this.rate});publicEvent(this.payload,'settings',{status:this.status()});}
 stop(){
  this.diagnosticQueue?.abandon();this.diagnosticPlaying?.clear();
  if(this.stopped)return this.closed;
  this.stopped=true;
  if(this.replay&&!this.replay.complete&&replays.get(this.payload.jobId)===this.replay)forgetReplay(this.payload.jobId);
  this.replay=null;
  this.authorized=false;
  if(this.gain)this.gain.gain.value=0;
  for(const pending of this.controlAcks.values()){
   clearTimeout(pending.timer);
   pending.reject(Error('Player PCM encerrado.'));
  }
  this.controlAcks.clear();
  this.blocks.clear();
  this.pending=0;
  if(this.node){
   this.node.onprocessorerror=null;
   this.node.port.onmessage=null;
   try{this.node.port.postMessage({type:'flush'});}catch{/* The processor may already have failed. */}
   this.node.port.close?.();
   this.node.disconnect?.();
  }
  this.gain?.disconnect?.();
  for(const filter of this.filters||[])filter.disconnect?.();
  if(this.convolver){
   this.convolver.disconnect?.();
   this.convolver.buffer=null;
  }
  this.node=this.gain=this.filters=this.convolver=null;
  if(this.ctx)this.ctx.onstatechange=null;
  playbackPlayers.delete(this);
  if(this.payload?.jobId)tabIntents.delete(this.payload.jobId);
  let timer,closing;
  try{if(this.ctx&&this.ctx.state!=='closed')closing=this.ctx.close();}
  catch(error){closing=Promise.reject(error);}
  this.closed=Promise.race([Promise.resolve(closing),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Timeout encerrando AudioContext.')),3000);
  })]).then(()=>!this.ctx||this.ctx.state==='closed',()=>false).then(success=>{
   this.record(success?'stopped':'control-error',this.status());
   return success;
  }).finally(()=>clearTimeout(timer));
  return this.closed;
 }
}
function keyOrder(job,index,modelId){const saved=job.payload.keyOrderByModel?.[modelId],base=Array.isArray(saved)?saved:job.payload.apiKeys.map((_,k)=>k),rotated=base.slice(index%Math.max(1,base.length)).concat(base.slice(0,index%Math.max(1,base.length)));return [...new Set(rotated)].filter(k=>Number.isInteger(k)&&k>=0&&k<job.payload.apiKeys.length&&!job.cooldowns.has(modelId+':'+k)&&!job.cooldowns.has('key:'+k));}
function spokenWords(value){
 return value.normalize('NFC').toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')||'';
}
async function attemptBlock(job,index){
 const {payload,controller,blocks,player}=job,errors=[];
 const reserved=payload.apiKeys.length===1;
 const order=LiveConfig.modelChain('tts');
 const preferred=job.reservedModel||payload.modelId;
 if(order.includes(preferred)){order.splice(order.indexOf(preferred),1);order.unshift(preferred);}
 for(const modelId of order){
  if(job.cooldowns.has('model:'+modelId))continue;
  if(!LiveConfig.caps(modelId).supportsNarration)continue;
  for(const k of keyOrder(job,index,modelId)){
   if(controller.signal.aborted)throw controller.signal.reason;
   const started=performance.now();let session,receivedPcm=false,streamedPcm=false;
   const buffered=[];
   try{
    publicEvent(payload,'status',{status:'Gerando '+(index+1)+'/'+blocks.length,blockId:index,modelId,keyLabel:'key#'+(k+1)});
    const options={...payload,signal:controller.signal,modelId,blockId:index,apiKey:payload.apiKeys[k],keyIndex:k+1,
     reservationId:reserved?routeKey(payload):undefined};
    if(payload.jsonMode!=='panel'&&payload.advancedJson&&modelId!==payload.modelId){
     options.advancedJson=typeof payload.advancedJson==='string'?JSON.parse(payload.advancedJson):structuredClone(payload.advancedJson);
     if(options.advancedJson.setup?.model==='models/'+payload.modelId)options.advancedJson.setup.model='models/'+modelId;
     if(modelId==='gemini-3.8-live'&&options.advancedJson.setup?.generationConfig?.thinkingConfig?.thinkingLevel==='MINIMAL'){
      delete options.advancedJson.setup.generationConfig.thinkingConfig;
     }
    }
    session=await manager.acquire(options);
    controller.signal.throwIfAborted();
    if(globalThis.DiagnosticsTraceHooks?.active(payload.jobId))globalThis.DiagnosticsTraceHooks.emit(payload.jobId,'tts.state',
     {kind:'synthesis-setup',block:index,model:modelId,elapsedMs:performance.now()-started},
     {refs:{block:index,session:globalThis.DiagnosticsTraceHooks.alias(payload.jobId,'session',session.id)}});
    publicEvent(payload,'setup-complete',{blockId:index,modelId,keyLabel:'key#'+(k+1),socketOpenMs:session.socketOpenMs,setupCompleteMs:session.setupCompleteMs,...(payload.tabId===0?{actualSetup:session.lastSetup}:{})});
    const acceptPcm=part=>{
     if(part.type!=='pcm'||!part.bytes.byteLength||controller.signal.aborted)return;
     if(!job.firstPcmAt){
      job.firstPcmAt=Date.now();
      publicEvent(payload,'first-pcm',{blockId:index,modelId,keyLabel:'key#'+(k+1),firstPcmAt:job.firstPcmAt,...pcmFormat(part.bytes,part.mimeType)});
     }
     if(globalThis.DiagnosticsTraceHooks?.active(payload.jobId)){
      try{const format=pcmFormat(part.bytes,part.mimeType);
       globalThis.DiagnosticsTraceHooks.pcm(payload.jobId,part.bytes,{kind:'tts-pcm',block:index,rateHz:format.sampleRate,channels:format.channels});
      }catch{/* Format errors remain owned by playback. */}
     }
     if(player.next===index)streamedPcm=true;
     try{player.add(index,part.bytes,false,part.mimeType);}
     catch(error){
      if(error.code!=='PLAYBACK_CACHE_LIMIT')throw error;
      controller.abort(error);
      return;
     }
     receivedPcm=true;
    };
    const result=await session.sendTurn(blocks[index],part=>{
     if(!reserved){acceptPcm(part);return;}
     if(part.type!=='pcm'||!part.bytes.byteLength)return;
     const format=pcmFormat(part.bytes,part.mimeType);
     const bytes=Math.max(part.bytes.byteLength,resampledFrames(format.frames,format.sampleRate/(player.ctx.sampleRate||24000))*Float32Array.BYTES_PER_ELEMENT);
     makeRoom(bytes);
     if(playbackBytes()+bytes>playbackCacheLimit)throw Object.assign(Error('Bloco de narração excede o limite do cache.'),{code:'PLAYBACK_CACHE_LIMIT'});
     player.stagedBytes=(player.stagedBytes||0)+bytes;
     buffered.push(part);
    },controller.signal,{collectPcm:false});
    controller.signal.throwIfAborted();
    if(reserved){
     const bufferedBytes=player.stagedBytes||0;
     player.stagedBytes=0;
     makeRoom(bufferedBytes+buffered.reduce((size,part)=>size+part.bytes.byteLength,0));
     if(playbackBytes()+bufferedBytes>playbackCacheLimit){
      throw Object.assign(Error('Cache sem espaço para confirmar o bloco de narração.'),{code:'PLAYBACK_CACHE_LIMIT'});
     }
     for(const part of buffered)acceptPcm(part);
     job.reservedModel=modelId;
    }
    if(controller.signal.aborted)throw controller.signal.reason;
    if(!receivedPcm)throw new Error('Modelo Live não retornou áudio; resposta indisponível.');
    if(payload.verbatimSelection&&result.audioTranscription?.trim()){
     job.comparedBlocks=(job.comparedBlocks||0)+1;
     if(spokenWords(result.audioTranscription)!==spokenWords(blocks[index]))job.narrationDiffers=true;
    }
    player.add(index,null,true);manager.release(session);
    player.record('turn-complete',{blockId:index,modelId,keyId:'key#'+(k+1)});
    job.completedBlocks=(job.completedBlocks||0)+1;publicEvent(payload,'block-complete',{blockId:index,completed:job.completedBlocks,blocks:blocks.length});publicEvent(payload,'ranking',{result:'SUCCESS',blockId:index,modelId,keyIndex:k+1,durationMs:performance.now()-started,metrics:result.metrics});
    return;
   }catch(error){
    if(reserved)player.stagedBytes=0;
    if(session)manager.retire(session);
    if(controller.signal.aborted)throw controller.signal.reason;
    const kind=LiveSessions.classifyLiveError(error),message=LiveConfig.redactSecrets(error.message||String(error),payload.apiKeys);
    if(error.protocol)publicEvent(payload,'protocol-diagnostic',{blockId:index,modelId,keyLabel:'key#'+(k+1),phase:error.protocolPhase||error.protocol.phase,setupCompleteReceived:error.protocol.setupCompleteReceived,close:error.protocol.close,lastSentType:error.protocol.lastSentType,lastReceivedEvent:error.protocol.lastReceivedEvent});
    publicEvent(payload,'ranking',{result:kind,blockId:index,modelId,keyIndex:k+1,durationMs:performance.now()-started,httpStatus:error.httpStatus,transportErrorCode:error.code,error:message});
    if(kind==='QUOTA'||kind==='AUTH')job.cooldowns.add(modelId+':'+k);
    if(error.httpStatus===401||/api.key.*(?:invalid|revoked)/i.test(String(error.message)))job.cooldowns.add('key:'+k);
    if(controller.signal.aborted||['REQUEST','CANCELLED','INVALIDATED_CONTEXT'].includes(kind)||
      error.code==='PLAYBACK_CACHE_LIMIT'||streamedPcm||player.blocks.get(index)?.enqueued)throw error;
    player.discard(index);
    errors.push(modelId+' key#'+(k+1)+': '+message);
    if(kind==='MODEL')job.cooldowns.add(modelId+':'+k);
    if([503,529].includes(error.httpStatus)){job.cooldowns.add('model:'+modelId);break;}
   }
  }
 }
 throw new Error('Chaves elegíveis do TTS Live esgotadas no bloco '+(index+1)+': '+errors.join(' | '));
}
function failTts(job,error){
 const {payload,player,controller}=job,id=routeKey(payload);
 if(player.stopped||jobs.get(id)!==job)return;
 controller.abort(error);
 const closing=player.stop();
 jobs.delete(id);
 publicEvent(payload,'error',{error:LiveConfig.redactSecrets(error.message||String(error),payload.apiKeys)});
 void closing.then(notifyIdle);
}
async function runTts(job){
 const {payload,controller,blocks,player}=job;
 const workers=Math.min(blocks.length,payload.apiKeys.length,Math.max(1,payload.maxParallelLiveSessions||3));
 let cursor=0;
 try{
  await Promise.all(Array.from({length:workers},async()=>{
   while(cursor<blocks.length&&!controller.signal.aborted)await attemptBlock(job,cursor++);
  }));
  if(controller.signal.aborted)return;
  player.generationDone=true;
  if(player.replay)player.replay.complete=true;
  const narrationCheck=payload.verbatimSelection&&(
   job.narrationDiffers?'Possível divergência entre a narração e o texto.':
    job.comparedBlocks===blocks.length?'Palavras conferidas pela transcrição do áudio.':
     'Transcrição do áudio indisponível ou incompleta.');
  publicEvent(payload,'generation-complete',{blocks:blocks.length,...(narrationCheck?{narrationCheck}:{})});
  player.maybeEnd();
 }catch(error){
  if(player.stopped)return;
  const reason=controller.signal.reason||error;
  controller.abort(error);
  if(!player.hasCachedPcm()){failTts(job,reason);return;}
  player.desired='pause';
  player.authorized=false;
  if(player.gain)player.gain.gain.value=0;
  try{await coordinate(()=>player.pause(true));}
  catch(controlError){failTts(job,controlError);return;}
  if(player.stopped)return;
  // Close the buffered blocks so the retained audio can finish after a user resumes it.
  player.totalBlocks=Math.max(player.next,...[...player.blocks.keys()].map(index=>index+1));
  for(let index=player.next;index<player.totalBlocks;index++){
   const block=player.blocks.get(index)||{chunks:[]};
   block.done=true;
   player.blocks.set(index,block);
  }
  player.generationDone=true;
  await publicEvent(payload,'playback-warning',{warning:LiveConfig.redactSecrets(reason.message||String(reason),payload.apiKeys)});
 }finally{
  if(payload.apiKeys.length===1)manager.releaseReservation?.(routeKey(payload));
 }
}
async function startTts(payload){
 applyPlaybackCacheLimit(payload.storageTtsCacheMiB);
 payload={...payload,mode:'narration'};
 LiveConfig.assertRouteModel(payload.modelId,'tts');
 LiveConfig.buildLiveSessionConfig(payload);
 const id=routeKey(payload),prior=jobs.get(id);
 if(prior){
  if(prior.payload.requestId!==payload.requestId)throw Error('Já existe uma narração em geração ou em cache para esta tarefa.');
  return{success:true,jobId:payload.jobId,blocks:prior.blocks.length};
 }
 clearTimeout(idleReplayTimer);idleReplayTimer=null;
 const cached=replays.get(id);
 const replay=cached?.complete&&cached.key===replayKey(payload)&&
  playbackBytes()-replayBytes+cached.required<=playbackCacheLimit?cached:null;
 forgetReplay(id);makeRoom(1);
 if(playbackBytes()>=playbackCacheLimit)throw Error('Cache de reprodução cheio; narrações pausadas preservadas. Libere áudio com Stop antes de gerar outra tarefa.');
 const blocks=LiveConfig.splitLiveNarrationBlocks(payload.text,payload.chunkSize,payload.verbatimSelection);
 if(!blocks.length)throw new Error('Texto vazio.');
 const player=new OrderedPlaybackBuffer(payload);
 player.managed=true;
 player.authorized=false;
 playbackIntent(player,payload.playbackIntent);
 player.totalBlocks=blocks.length;
 const job={payload,blocks,player,controller:new AbortController(),cooldowns:new Set()};
 jobs.set(id,job);
 try{
  await player.init();
  if(job.controller.signal.aborted||jobs.get(id)!==job)throw Object.assign(new Error('Inicialização Live cancelada.'),{cancelled:true});
 }catch(error){
  player.stop();
  if(jobs.get(id)===job)jobs.delete(id);
  notifyIdle();
  throw error;
 }
 player.node.onprocessorerror=()=>failTts(job,Error('O processador de reprodução PCM falhou.'));
 player.ctx.onstatechange=()=>{
  if(player.ctx.state==='closed')failTts(job,Error('AudioContext da narração foi encerrado.'));
  else if(player.authorized&&!player.controlling&&!player.paused)void player.publishPlaybackState();
 };
 publicEvent(payload,'status',{status:'Conectando',blocks:blocks.length});
 if(replays.size>=256)forgetReplay(replays.keys().next().value);
 player.replay={key:replayKey(payload),required:0,bytes:0,parts:[],complete:false};
 replays.set(id,player.replay);
 if(replay){
  try{
   player.totalBlocks=1;
   for(const part of replay.parts.sort((a,b)=>a.index-b.index))player.add(0,part.bytes,false,part.mimeType);
   player.add(0,null,true);player.generationDone=true;
   if(player.replay)player.replay.complete=true;
   publicEvent(payload,'generation-complete',{blocks:1});player.maybeEnd();
  }catch(error){failTts(job,error);throw error;}
 }else void runTts(job);
 return{success:true,jobId:payload.jobId,blocks:blocks.length};
}
async function transformTranscript(d,transcript){const {payload}=d,models=['gemini-3.8-live'];let last;for(const modelId of models)for(let k=0;k<payload.apiKeys.length;k++){if(d.controller.signal.aborted)throw Object.assign(new Error('Transformação cancelada.'),{cancelled:true});let session;try{publicEvent(payload,'stt-transform-attempt',{modelId,keyLabel:'key#'+(k+1)});session=await manager.acquire({modelId,apiKey:payload.apiKeys[k],keyIndex:k+1,mode:'agent',signal:d.controller.signal,agentId:payload.agentId,jobId:payload.jobId,systemInstruction:payload.transformInstruction,outputTranscription:true,voiceName:payload.voiceName||'Kore'});if(d.controller.signal.aborted)throw Object.assign(new Error('Transformação cancelada.'),{cancelled:true});const output=await session.sendTurn(transcript,null,d.controller.signal);manager.release(session);if(output.text)return output.text;throw new Error('Agente Live não retornou texto de saída.');}catch(error){last=error;if(session)manager.retire(session);if(d.controller.signal.aborted)throw Object.assign(new Error('Transformação cancelada.'),{cancelled:true});const kind=LiveSessions.classifyLiveError(error);if(['REQUEST','MODEL','CANCELLED','INVALIDATED_CONTEXT'].includes(kind))throw error;}}throw last||new Error('Transformação Live indisponível.');}
async function preserveSttAudio(work){
 // IndexedDB resolves on commit or abort. A message deadline cannot decide its outcome.
 try{return await work;}catch(error){
  if(typeof error?.code==='string')throw error;
  throw Object.assign(new Error(error?.message||'Falha ao preservar áudio STT local.',{cause:error}),
   {code:error?.name==='QuotaExceededError'?'RECOVERY_LIMIT':'RECOVERY_STORAGE'});
 }
}
function finalizationAssessment(d){return{completionStatus:d.finalizationAssessment?.completionStatus||(d.incomplete?'INCOMPLETE':'OPERATIONAL_COMPLETE'),coverageStatus:d.finalizationAssessment?.coverageStatus||'UNKNOWN',pcmIntegrityStatus:d.receivedBytes>0&&d.retainedBytes===d.receivedBytes?'LOCAL_PERSISTED':d.receivedBytes?'UNKNOWN':'NO_PCM',audioLossStatus:'NOT_DEMONSTRATED'};}
function checkpointStt(d,result){
 if(!d.recoveryStarted||!d.recovery.checkpoint||typeof result.confirmedText!=='string')return Promise.resolve();
 const revision=(d.checkpointRevision||0)+1;
 d.checkpointRevision=revision;
 const snapshot={revision,confirmedText:result.confirmedText,sequence:result.sequence,textBoundaries:result.textBoundaries,joinOffsets:result.joinOffsets,
  packetSequence:d.chunkTransport?.packetSequence||0};
 const pending=preserveSttAudio(d.recovery.checkpoint(d.payload.jobId,snapshot)).then(saved=>{
  if(saved)d.checkpointCommittedText=snapshot.confirmedText;
  return saved;
 }).catch(error=>{
  realtimeFailure(d,error,'recovery-storage');
  return false;
 });
 d.checkpointPending=pending;
 return pending;
}
function publishConfirmedStt(d,result,details){
 const publish=()=>publicEvent(d.payload,'stt-segment',{...details,...(d.editorPreview||{editorProjection:null})});
 if(!d.recoveryStarted||!d.recovery.checkpoint)return publish();
 return checkpointStt(d,result).then(saved=>saved&&!d.controller.signal.aborted?publish():undefined);
}
function recoveryState(d,state){if(!d.recoveryStarted)return;const transcript=state&&state!=='recording'?d.chunkTransport?.recoveryText():undefined;return preserveSttAudio(d.recovery.update(d.payload.jobId,{state,...d.chunkTransport?.stats,...finalizationAssessment(d),...transcript,...(transcript?{transcriptionOutcome:d.transcriptionOutcome}:undefined)})).catch(error=>{sttDiagnostic(d,'error',{outcome:'RECOVERY_STORAGE',transportErrorCode:error.code||'RECOVERY_STORAGE'});});}
function sttWireErrorKind(error){
 if(error.code==='WS_DRAIN_TIMEOUT')return 'TIMEOUT';
 if(error.code==='BACKPRESSURE')return 'BACKPRESSURE';
 return (LiveSessions.classifySttError||LiveSessions.classifyLiveError)(error);
}
function realtimeFailure(d,error,stopReason=error.code==='BACKPRESSURE'?'backpressure':error.code==='RECOVERY_STORAGE'?'recovery-storage':error.code==='RECOVERY_LIMIT'?'recovery-limit':'transport-error'){
 if(d.controller.signal.aborted||d.finalized)return;
 if(d.replay){d.controller.abort(error);d.chunkTransport?.cancel(error);return;}
 d.transcriptionOutcome='TRANSPORT_ERROR';
 if(['RECOVERY_STORAGE','RECOVERY_LIMIT'].includes(error.code))getSttScheduler().release(d.lease);else getSttScheduler().fail(d.lease,error);d.controller.abort(error);d.chunkTransport?.cancel(error);clearTimeout(d.finalTimer);if(d.session)retireDictation(d);
 // Mantém o offscreen vivo até o estado do journal ser confirmado ou falhar explicitamente.
 d.recoveryEnding=Promise.resolve(d.distributed?d.chunkTransport?.work:undefined).then(()=>recoveryState(d,'interrupted')).finally(()=>{if(dictations.get(d.payload.jobId)===d)dictations.delete(d.payload.jobId);notifyIdle();});
 sttDiagnostic(d,'error',{stopReason,errorKind:sttWireErrorKind(error),outcome:error.code==='BACKPRESSURE'?'BACKPRESSURE':error.code==='WS_DRAIN_TIMEOUT'?'TIMEOUT':'CONNECTION',transportErrorCode:error.code,closeCode:error.closeCode});publicEvent(d.payload,'stt-error',{stopReason,incomplete:true,recoveryAvailable:!!d.retainedBytes,errorCode:error.code,error:LiveConfig.redactSecrets(error.message||String(error),d.payload.apiKeys)});
}
function publishSttPartial(d,result){
 d.editorPreview={editorProjection:result.editorProjection??null,
  editorProjectionBoundaries:result.editorProjectionBoundaries,editorProjectionJoinOffsets:result.editorProjectionJoinOffsets};
 const durable=d.checkpointCommittedText??'';
 if(d.recoveryStarted&&d.recovery.checkpoint&&typeof result.confirmedText==='string'&&result.confirmedText!==durable){
  const previewText=result.previewText??SttRealtime.joinTranscript(result.confirmedText,result.partialText||'');
  result={...result,text:durable,confirmedText:durable,partialText:'',previewText,previewOnly:!result.editorProjection};
 }
 const publishedAt=Date.now();
 let timing;
 if(d.timings.firstResponseMs===undefined&&(result.partialText||result.previewText||result.text)){
  d.timings.firstResponseMs=performance.now()-d.startedAt;
  sttDiagnostic(d,'input-transcription',{sequence:result.sequence});
  timing={received:d.firstReceived,published:{sequence:result.sequence,timelineAt:performance.timeOrigin+performance.now()}};
 }
 return publicEvent(d.payload,'stt-partial',{confirmed:false,...result,publishedAt,...(timing?{timing}:{})});
}
async function ensureDictationSession(d){if(!d.awaitingResume)return;if(!d.resuming)d.resuming=(async()=>{const old=d.session;if(!old.resumeHandle)throw Error('Sessão remota expirou sem token de retomada; áudio local preservado.');sttDiagnostic(d,'session-resuming');const next=await manager.acquire({...old.options,resumeHandle:old.resumeHandle,signal:d.controller.signal});if(d.controller.signal.aborted){manager.retire(next);throw Object.assign(Error('Ditado cancelado.'),{cancelled:true});}d.session=next;d.lease.session=next;d.chunkTransport.resumeEpoch();next.handler=d.handleSessionMessage;d.awaitingResume=false;sttDiagnostic(d,'session-resumed');publicEvent(d.payload,'stt-status',{status:'Gravando · sessão remota retomada'});})();try{await d.resuming;}finally{d.resuming=null;}}
function usesSmart(p){return LiveConfig.caps(p.modelId).sttProtocol==='transcribe'&&p.sttRecognition?.mode==='SMART';}
function realtimeTransport(d){return new globalThis.SttRealtime.DictationTransport({
 jobId:d.payload.jobId,verbatim:true,smart:usesSmart(d.payload),setTimer:setTimeout,clearTimer:clearTimeout,requiresIdle:LiveConfig.caps(d.payload.modelId).requiresInteractionIdle,timeoutMs:LiveConfig.caps(d.payload.modelId).requiresInteractionIdle?90000:15000,
 retain:async packet=>{await preserveSttAudio(d.recovery.append(d.payload.jobId,packet));d.retainedBytes=(d.retainedBytes||0)+packet.pcm.byteLength;},
 sendAudio:async bytes=>{
  await ensureDictationSession(d);
  const waiting=d.session.waitForSttWritable?.(bytes.byteLength,d.controller.signal,d.sendDeadline);
  if(waiting)await waiting;
  sendSttAudio(d,bytes);
  return d.session.audioActivitySequence;
 },
 endAudio:async ()=>{
  if(d.awaitingResume)return;
  const waiting=d.session.waitForSttWritable?.(0,d.controller.signal,d.sendDeadline);
  if(waiting)await waiting;
  endSttAudio(d);sttDiagnostic(d,'activity-end');
 },
 onPartial:result=>{if(result.text||result.partialText||result.explicitEmpty)publishSttPartial(d,usesSmart(d.payload)?{...result,previewText:result.partialText,partialText:'',previewOnly:true}:result);},
 onChunk:result=>{if(Number.isFinite(result.latencyMs))getSttScheduler().recordChunk(d.lease,result.latencyMs);d.finalParts=result.text?[result.text]:[];void publishConfirmedStt(d,result,{resultSequence:result.resultSequence,text:result.text,confirmedText:result.confirmedText,partialText:'',incomplete:result.incomplete});},
 onWarning:result=>{sttDiagnostic(d,'chunk-unresolved',{sequence:result.sequence,chunkId:d.payload.jobId+':'+result.sequence,outcome:'NO_TRANSCRIPTION'});publicEvent(d.payload,'stt-warning',{incomplete:false,outcome:'UNCERTAIN',recoveryAvailable:!!d.retainedBytes,warning:'Trecho sem transcrição conclusiva. O ditado continua; áudio preservado localmente para recuperação.'});void recoveryState(d,'recording');},
 onFailure:error=>realtimeFailure(d,error),onDiagnostic:packet=>sttDiagnostic(d,packet.stage,packet)
 });}
function sttDiagnostic(d,stage,extra={}){
 const trace=globalThis.DiagnosticsTraceHooks,job=d.payload.jobId;
 if(trace?.active(job))trace.emit(job,'session.state',{kind:stage,mode:'dictation',block:extra.sequence,copy:extra.copy,
  code:extra.transportErrorCode??extra.closeCode,status:extra.outcome,reason:extra.stopReason,elapsedMs:extra.latencyMs??performance.now()-d.startedAt},
  {refs:{block:extra.sequence,session:trace.alias(job,'session',extra.sessionId??d.session?.id)}});
 void globalThis.LiveSttDiagnostics?.emit({jobId:d.payload.jobId,scope:'transport',stage,modelId:d.payload.modelId,receivedChunks:d.receivedChunks||0,receivedBytes:d.receivedBytes||0,retainedBytes:d.retainedBytes||0,...d.chunkTransport?.wireSnapshot?.(),interactionStatus:d.interactionStatus,...d.session?.sttSnapshot?.(),...d.timings,elapsedMs:performance.now()-d.startedAt,sessionId:d.session?.id,keyLabel:d.lease?'key#'+d.lease.keyIndex:undefined,socketOpenMs:d.session?.socketOpenMs,setupCompleteMs:d.session?.setupCompleteMs,chunked:!!d.chunkTransport,...extra});}
let distributedPcmBytes=0,distributedPcmPackets=0;
const distributedPcmBudget={
 take(bytes){
  if(distributedPcmBytes+bytes>8*SttRealtime.CONFIG.maxQueuedBytes||distributedPcmPackets>=8*SttRealtime.CONFIG.maxPendingPackets)return false;
  distributedPcmBytes+=bytes;
  distributedPcmPackets++;
  return true;
 },
 release(bytes){distributedPcmBytes-=bytes;distributedPcmPackets--;}
};
const DECISION_MODELS=['gemini-decision-2','gemini-decision-1'];
const REJECTION_CRITERIA={
 r01:'Há evidência positiva de que todas as candidatas incluem texto espúrio, como uma assinatura conhecida de alucinação do reconhecedor.',
 r02:'Todas as candidatas apresentam corrupção técnica inequívoca da saída do reconhecedor.',
 r03:'Todas as candidatas apresentam duplicação comprovadamente técnica. A repetição no discurso, por si só, não é evidência de erro.',
 r06:'Há outra evidência positiva de falha do reconhecimento em todas as candidatas, independente do contexto textual e da forma de falar.',
};
function traceSttDecision(d, sequence, attempt, kind, fields = {}) {
 try {
  const trace=globalThis.DiagnosticsTraceHooks,job=d.payload.jobId;
  if(!trace?.active(job))return;
  if(typeof fields==='function')fields=fields();
  const safe=value=>typeof value==='string'?LiveConfig.redactSecrets(value,d.payload.apiKeys):value;
  const data=Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,['text','text2','text3'].includes(key)?safe(value):value]));
  trace.emit(job,'decision.state',{kind,block:sequence,sequence,attempt,...data},
   {refs:{block:sequence,attempt}});
 } catch { /* Diagnostic work must not affect recognition. */ }
}
function traceDecisionResponse(d, sequence, attempt, model, response) {
 try {
  if(!globalThis.DiagnosticsTraceHooks?.active(d.payload.jobId))return;
  const copy=response.clone();
  traceSttDecision(d,sequence,attempt,'decision-response-capture-started',{model,code:response.status});
  void copy.text().then(text=>traceSttDecision(d,sequence,attempt,'decision-response-wire',
   {model,code:response.status,text}),()=>traceSttDecision(d,sequence,attempt,'decision-response-unavailable',
   {model,code:response.status,reason:'body-read-failed'}));
 } catch { traceSttDecision(d,sequence,attempt,'decision-response-unavailable',{model,reason:'body-clone-failed'}); }
}
async function decideSttBlock(d,{sequence,positionMs,candidates,context,agreement},round){
 const signal=d.controller.signal,keys=[...new Set(d.payload.apiKeys)];
 const identical=candidates.every(text=>text===candidates[0]);
 const choices=identical?[candidates[0]]:candidates;
 const criteria={a:'Aceitar a candidata A intacta.',
  ...(!identical?{b:'Aceitar a candidata B intacta.'}:{}),...REJECTION_CRITERIA,
  ...(choices.every(text=>!text.trim())?{r05:'Todas as candidatas estão vazias ou contêm apenas espaços.'}:{})};
 const mode=d.payload.sttRecognition?.mode==='SMART'?'SMART':'VERBATIM';
 const input=JSON.stringify({mode,context,replicaAgreement:choices.length===1
  ?candidates.length>1?'IDENTICAL':'NO_ALTERNATIVE':agreement??'DIVERGENT',
  A:choices[0],...(choices.length>1?{B:choices[1]}:{})});
 const questions={selection:{type:'choice',instructions:[
  'Avalie a confiabilidade do reconhecimento. Escolha uma candidata intacta ou um código de rejeição.',
  'Use o contexto anterior apenas como indício auxiliar, nunca como exigência de continuidade de idioma, assunto, gramática ou sintaxe.',
  'Preserve alternância de idiomas inclusive dentro da mesma frase, palavras desconhecidas ou inventadas, repetições, hesitações, informalidade, erros gramaticais, palavras isoladas e frases incompletas.',
  'A concordância entre réplicas favorece a aceitação, mas pode coexistir com uma falha técnica comprovável. A divergência por si só não justifica o descarte.',
  'Na dúvida, escolha a candidata mais confiável intacta. Rejeite somente se nenhuma for aceitável pelo critério indicado. Não corrija, complete, combine ou reescreva a entrada.',
 ].join(' '),criteria}};
 const deadline=performance.now()+25_000,blocked=new Set();
 let order=0;
 for(const model of DECISION_MODELS){
  for(const [index,key] of keys.entries()){
   signal.throwIfAborted();
   const remaining=deadline-performance.now();
   if(remaining<=0)break;
   if(blocked.has(key))continue;
   order++;
   const traceAttempt=round*1000+order;
   const started=performance.now(),timeout=AbortSignal.timeout(Math.ceil(Math.min(10_000,remaining)));
   const attempt=AbortSignal.any([signal,timeout]);
   const log=(decision,code)=>{
    const fromModel=decision==='accept'||decision==='reject';
    traceSttDecision(d,sequence,traceAttempt,'decision-outcome',{model,status:decision,justification:fromModel?'model-code-only':'local-condition',reason:typeof code==='string'?code:undefined,code:Number.isInteger(code)?code:undefined,text:decision==='reject'&&typeof code==='string'?criteria[code.toLowerCase()]:undefined,elapsedMs:Math.round(performance.now()-started)});
    globalThis.FalaDiagnostics?.event({component:'stt',category:'result',
     stage:'contextual-arbitration',jobId:d.payload.jobId,
     details:{sequence,positionMs,round,model,keyLabel:'key#'+(index+1),order,decision,code,elapsedMs:Math.round(performance.now()-started)}});
   };
   try{
    if(identical&&candidates.length>1)traceSttDecision(d,sequence,traceAttempt,'decision-candidate-projection',
     {model,status:'one-choice',reason:'identical-replicas'});
    traceSttDecision(d,sequence,traceAttempt,'decision-request',()=>({model,text:input,text2:JSON.stringify(questions)}));
    const requestBody=JSON.stringify({model,input,questions});
    traceSttDecision(d,sequence,traceAttempt,'decision-request-wire',()=>({model,text:requestBody}));
    const response=await fetch('https://generativelanguage.googleapis.com/v1beta/decisions',{
     method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
     body:requestBody,signal:attempt,redirect:'error',
    });
    traceDecisionResponse(d,sequence,traceAttempt,model,response);
    attempt.throwIfAborted();
    if(!response.ok){
     void response.body?.cancel().catch(()=>{});
     log('fallback',response.status);
     if(response.status===401)blocked.add(key);
     if([503,529].includes(response.status))break;
     continue;
    }
    const data=await response.json();
    attempt.throwIfAborted();
    traceSttDecision(d,sequence,traceAttempt,'decision-response',()=>({model,text:JSON.stringify(data)}));
    const answer=data?.answers?.selection;
    traceSttDecision(d,sequence,traceAttempt,'decision-parsed',{model,status:answer?.type,reason:answer?.choice});
    if(answer?.type!=='choice'||!Object.hasOwn(criteria,answer.choice)){
     log('fallback','INVALID_RESPONSE');continue;
    }
    if(answer.choice!=='a'&&answer.choice!=='b'){
     const reason=answer.choice.toUpperCase();
     log('reject',reason);
     return {reason,arbiter:model};
    }
    log('accept',answer.choice);
    return {index:answer.choice==='b'?1:0,arbiter:model};
   }catch(error){
    signal.throwIfAborted();
    log('fallback',timeout.aborted?'TIMEOUT':error instanceof SyntaxError?'INVALID_RESPONSE':'TRANSPORT');
   }
  }
 }
 globalThis.FalaDiagnostics?.event({component:'stt',category:'result',stage:'contextual-arbitration',jobId:d.payload.jobId,
  details:{sequence,positionMs,round,model:'local',decision:'fallback'}});
 traceSttDecision(d,sequence,round*1000,'decision-local-fallback',{model:'local',status:'fallback',reason:'attempts-exhausted'});
 return {arbiter:'local'};
}
async function reviewSttBlock(d,block){
 const first=await decideSttBlock(d,block,1);
 if(!first.reason)return first;
 traceSttDecision(d,block.sequence,2000,'retranscription-trigger',()=>({reason:first.reason,text:block.candidates?.join('\n')}));
 const signal=d.controller.signal;
 const log=(decision,code)=>{
  traceSttDecision(d,block.sequence,2000,'retranscription-state',{status:decision,reason:code});
  globalThis.FalaDiagnostics?.event({component:'stt',category:'result',stage:'contextual-retranscription',
   jobId:d.payload.jobId,details:{sequence:block.sequence,positionMs:block.positionMs,round:2,decision,code}});
 };
 try{
  const packets=await d.recovery.packets(d.payload.jobId,block.sequence);
  signal.throwIfAborted();
  const bytes=packets.reduce((total,packet)=>total+packet.pcm.byteLength,0);
  if(!bytes||bytes!==block.bytes||packets.some((packet,index)=>packet.jobId!==d.payload.jobId||packet.sequence!==block.sequence||
    !packet.pcm.byteLength||packet.pcm.byteLength%2||(index&&packet.packetSequence!==packets[index-1].packetSequence+1))){
   throw Object.assign(Error('PCM original incompleto.'),{code:'RECOVERY_STORAGE'});
  }
  log('resubmit');
  const replay=await runBlockReplay(d.payload,packets,signal);
  signal.throwIfAborted();
  traceSttDecision(d,block.sequence,2000,'retranscription-candidate',{text:replay.text,status:replay.incomplete?'incomplete':'complete'});
  if(replay.incomplete||!replay.text)throw Object.assign(Error('Retranscrição não conclusiva.'),{code:'RETRY_NO_TRANSCRIPTION'});
  const second=await decideSttBlock(d,{...block,candidates:[replay.text]},2);
  if(second.reason){log('discarded',second.reason);return {rounds:[first.reason,second.reason],arbiter:second.arbiter};}
  log('accepted');
  return {text:replay.text,arbiter:second.arbiter};
 }catch(error){
  signal.throwIfAborted();
  log('retry-failed',error.code||'TRANSIENT');
  return {rounds:[first.reason],retryFailure:true,arbiter:first.arbiter};
 }
}
function distributedTransport(d,models,scheduler){
 const {payload}=d;
 return new SttRealtime.DistributedDictation({
  jobId:payload.jobId,budget:distributedPcmBudget,
  ...(!d.replay&&typeof fetch==='function'?{reviewBlock:block=>reviewSttBlock(d,block)}:{}),
  traceText:value=>typeof value==='string'?LiveConfig.redactSecrets(value,payload.apiKeys):undefined,
  copies:Math.min(2,new Set(payload.apiKeys).size),
  wireBurstPackets:LiveSessions.STT_WIRE_LIMITS?.burstPackets,wireCloseDrainMs:LiveSessions.STT_WIRE_LIMITS?.closeDrainMs,
  setTimer:setTimeout,clearTimer:clearTimeout,now:()=>performance.now(),
  async retain(packet){
   if(d.replay)return; // O replay só aceita os pacotes que já foram lidos do journal original.
   await preserveSttAudio(d.recovery.append(payload.jobId,packet));
   d.retainedBytes=(d.retainedBytes||0)+packet.pcm.byteLength;
  },
  async openLane({sequence,copy,accounts,signal,receive,fail}){
   const lease=await scheduler.admit({
    jobId:payload.jobId+':'+sequence+':'+copy,generation:payload.generation,
    keys:payload.apiKeys,models,config:payload.schedulerPolicy,signal,blockAccounts:accounts,coordinateBlocks:true,opportunistic:copy>1,
    onAttemptError:({error})=>{
     if(LiveSessions.classifyLiveError(error)==='REQUEST')realtimeFailure(d,error);
    },
    open:({modelId,keyIndex,signal})=>manager.acquire({
     modelId,apiKey:payload.apiKeys[keyIndex-1],keyIndex,signal,mode:'dictation',jobId:payload.jobId,blockId:sequence,replicaCopy:copy,
     sttRecognition:payload.sttRecognition
    })
   });
   const {session,modelId,keyIndex}=lease,caps=LiveConfig.caps(modelId),requiresIdle=caps.requiresInteractionIdle;
   const metric={sequence,copy,keyLabel:'key#'+keyIndex,sessionId:session.id,modelId};
   let sent=false;
   session.handler=(message,wire)=>{
    if(message.error){
     const error=message.error.cause||Error(message.error.message||'Sessão STT encerrada.');
     if(['REQUEST','MODEL'].includes(LiveSessions.classifyLiveError(error)))realtimeFailure(d,error);
     else fail(error);
     return;
    }
    scheduler.observe(lease,message);
    const content=message.serverContent;
    if(content){
     if(!d.firstReceived&&(content.interimInputTranscription?.text||content.inputTranscription?.text)){
       d.firstReceived={
        timelineAt:wire?.receivedAt??Date.now(),sequence,copy,hasInterim:Boolean(content.interimInputTranscription),
        hasFinal:Boolean(content.inputTranscription),afterNewSpeech:wire?.afterNewSpeech,afterAudioEnd:wire?.afterAudioEnd
       };
     }
     receive(content,wire?.afterAudioEnd,wire?.afterNewSpeech,wire);
    }
   };
   return {
    pendingResponses:()=>session.pendingSttResponses?.(),
    requiresIdle,verbatim:caps.sttProtocol==='transcribe',smart:usesSmart({...payload,modelId}),timeoutMs:requiresIdle?90000:15000,
    ...(session.waitForSttWritable?{writable:bytes=>session.waitForSttWritable(bytes,signal)}:{}),
    send(bytes,hasNewSpeech,packetSequence){
     scheduler.sendAudio(lease,bytes,pcm=>session.sendAudio(pcm,16000,hasNewSpeech,packetSequence));
     if(!sent){sent=true;sttDiagnostic(d,'chunk-send',metric);}
     if(!d.replay&&!d.firstAudioSent){
      d.firstAudioSent=true;
      d.timings.firstPcmMs=performance.now()-d.startedAt;
      sttDiagnostic(d,'first-pcm',metric);
      const socketStartedAt=performance.timeOrigin+session.connectStartedAt;
      const timing={
       setup:{sequence,copy,socketStartedAt,socketOpenedAt:socketStartedAt+session.socketOpenMs,timelineAt:socketStartedAt+session.setupCompleteMs},
       send:{sequence,copy,timelineAt:performance.timeOrigin+performance.now()}
      };
      publicEvent(payload,'stt-audio-sent',{bytes:bytes.byteLength,sampleRate:16000,deliveryStage:'websocket-enqueued',timing});
     }
    },
    end(){scheduler.endAudio(lease,()=>session.endAudio());},
    confirm(latencyMs){scheduler.recordChunk(lease,latencyMs);sttDiagnostic(d,'chunk-merge',{...metric,latencyMs});},
    close(error){
     if(error)sttDiagnostic(d,'chunk-error',{...metric,...session.sttSnapshot?.(),transportErrorCode:error.code,closeCode:error.closeCode,httpStatus:error.httpStatus,errorKind:sttWireErrorKind(error)});
     else sttDiagnostic(d,'wire-closed',{...metric,...session.sttSnapshot?.()});
     session.handler=null;
     manager.retire(session);
     if(error)scheduler.fail(lease,error);else scheduler.release(lease);
    }
   };
  },
  onPartial:result=>{if(!d.replay)publishSttPartial(d,result);},
  onChunk:result=>{
   if(d.replay)return;
   d.editorPreview={editorProjection:result.editorProjection??null,
  editorProjectionBoundaries:result.editorProjectionBoundaries,editorProjectionJoinOffsets:result.editorProjectionJoinOffsets};
   d.finalParts=result.text?[result.text]:[];
   void publishConfirmedStt(d,result,{text:result.text,confirmedText:result.text,partialText:'',previewText:result.previewText,incomplete:result.incomplete,sequence:result.sequence,textBoundaries:result.textBoundaries,joinOffsets:result.joinOffsets,publishedAt:Date.now()});
  },
  onWarning:({sequence,gap,outcome,partial,degraded,divergent,contextualRejection})=>{
   if(d.replay)return;
   if(gap){d.incomplete=true;void recoveryState(d);}
   sttDiagnostic(d,gap?'chunk-unresolved':'chunk-degraded',{sequence,outcome});
   if(contextualRejection?.length===2)return;
   if(outcome==='RECOVERED_HYPOTHESIS'){
    publicEvent(payload,'stt-warning',{sequence,incomplete:false,recoveryAvailable:!!d.retainedBytes,
     warning:'Bloco '+sequence+' recuperado por arbitragem após expiração, com cobertura remota não confirmada.'});
    return;
   }
   if(!gap&&!divergent&&d.redundancyWarning)return;
   if(!gap&&degraded&&!divergent)d.redundancyWarning=true;
   publicEvent(payload,'stt-warning',{sequence,incomplete:gap,recoveryAvailable:!!d.retainedBytes,
    warning:gap?'Bloco '+sequence+(outcome==='REMOTE_EMPTY'?' com resposta vazia do provedor.':outcome==='TIMEOUT'?' sem transcrição no prazo.':partial?' com transcrição parcial.':' sem transcrição conclusiva.')+' Áudio preservado para recuperação.':divergent?'Réplicas divergiram no bloco '+sequence+'. O resultado selecionado pode ser conferido.':'Proteção reduzida: nem todas as réplicas concluíram o bloco.'});
  },
  onFailure:error=>realtimeFailure(d,error)
 });
}
async function runBlockReplay(payload,packets,signal,existing){
 const jobId=existing?.payload.jobId||crypto.randomUUID();
 const d=existing||{payload:{...payload,jobId},startedAt:performance.now(),timings:{},replay:true,controller:new AbortController()};
 const cancel=()=>{d.controller.abort(signal.reason);d.chunkTransport?.cancel(signal.reason);};
 signal?.addEventListener('abort',cancel,{once:true});
 try{
  signal?.throwIfAborted();
  const transport=d.chunkTransport=distributedTransport(d,sttModelOrder(payload.modelId),getSttScheduler());
  const {startMs,overlapMs}=packets[0],chunk={jobId,chunkId:jobId+':1',sequence:1,startMs,overlapMs,speechAfterOverlap:true};
  let packetSequence=0;
  for(const packet of packets){
   signal?.throwIfAborted();
   await transport.submitAudioChunk({pcm:new Uint8Array(packet.pcm),chunk:{...chunk,endMs:packet.endMs,status:'streaming',packetSequence:++packetSequence}});
  }
  await transport.submitAudioChunk({pcm:new Uint8Array(),endOnly:true,chunk:{...chunk,endMs:packets.at(-1).endMs,status:'closed',packetSequence:++packetSequence,cutReason:'finalization'}});
  return await transport.finish();
 }finally{
  signal?.removeEventListener('abort',cancel);
  d.chunkTransport?.cancel();
 }
}
async function replaySttBlock(payload){
 if([...dictations.values()].some(d=>d.replay))return{success:false,error:'Já há um bloco em reprocessamento.'};
 const {sourceJobId,sequence}=payload,jobId=crypto.randomUUID();
 const d={payload:{...payload,jobId},startedAt:performance.now(),timings:{},replay:true,controller:new AbortController()};
 dictations.set(jobId,d);
 try{
  const {packets,bytes}=await (globalThis.SttRecovery||SttRealtime.recovery).replayBlock(sourceJobId,sequence);
  const result=await runBlockReplay(payload,packets,d.controller.signal,d);
  return {success:!result.incomplete&&!!result.text,sequence,bytes,text:result.text,outcome:result.outcome,
   ...(result.incomplete||!result.text?{error:'O bloco continua sem transcrição conclusiva.'}:{})};
 }finally{
  dictations.delete(jobId);notifyIdle();
 }
}
function sttModelOrder(preferred){
 const models=LiveConfig.modelChain('stt');
 return models.includes(preferred)?[preferred,...models.filter(model=>model!==preferred)]:models;
}
function finalizeDictation(d){
 if(!d.stopped||d.finalized||d.controller.signal.aborted)return;
 d.finalized=true;clearTimeout(d.finalTimer);const text=d.finalParts.join(' ');
 const finish=async()=>{
  try{
   traceSttDecision(d,undefined,undefined,'finalization-checkpoint-wait',{status:d.checkpointPending?'pending':'none'});
   const checkpointStarted=performance.now();
   await d.checkpointPending;
   traceSttDecision(d,undefined,undefined,'finalization-checkpoint-ready',{elapsedMs:performance.now()-checkpointStarted});
   if(d.controller.signal.aborted)return;
   if(!text&&d.chunkTransport&&!d.receivedBytes){d.finalizationAssessment={completionStatus:'OPERATIONAL_COMPLETE',coverageStatus:'UNKNOWN'};await recoveryState(d,d.incomplete?'incomplete':'completed');if(d.controller.signal.aborted)return;sttDiagnostic(d,'final',{outcome:'NO_SPEECH',characters:0});await publicEvent(d.payload,'stt-final',{text:'',confirmedText:'',partialText:'',outcome:'NO_SPEECH',incomplete:d.incomplete===true,...finalizationAssessment(d),publishedAt:Date.now()});return;}
   if(!text&&!d.explicitEmpty&&!d.chunkTransport?.contextualDiscards?.length){const outcome=d.transcriptionOutcome==='REMOTE_EMPTY'?'REMOTE_EMPTY':d.chunkTransport&&!d.receivedBytes?'NO_SPEECH':!d.receivedBytes?'CAPTURE_NOT_SENT':d.sawInterim?'INTERIM_ONLY':'NO_TRANSCRIPTION';sttDiagnostic(d,'error',{outcome});const error=new Error(outcome==='REMOTE_EMPTY'?'O provedor entregou transcrição vazia. O áudio local continua disponível para recuperação.':outcome==='NO_SPEECH'?'Nenhuma fala detectada pelo VAD; confira o nível do microfone.':!d.receivedBytes?'Nenhum PCM chegou ao WebSocket STT.':d.sawInterim?'Timeout: apenas transcrição provisória recebida; nenhum resultado final.':(d.firstAudioSent?'PCM aceito pelo WebSocket local sem transcrição conclusiva.':'PCM recebido pela extensão sem confirmação de envio ao WebSocket.')+(d.retainedBytes?' Áudio preservado localmente para recuperação em Opções.':''));if(['NO_TRANSCRIPTION','REMOTE_EMPTY'].includes(outcome))error.code='PCM_NO_TRANSCRIPTION';throw error;}
   let final=text;
   if(text&&d.payload.transformInstruction){
    if(globalThis.DiagnosticsTraceHooks?.active(d.payload.jobId))globalThis.DiagnosticsTraceHooks.emit(d.payload.jobId,'merge.state',
     {kind:'transform-input',text:LiveConfig.redactSecrets(text,d.payload.apiKeys)});
    publicEvent(d.payload,'stt-status',{status:'Transformando com agente'});const started=performance.now();sttDiagnostic(d,'transform-start');final=await transformTranscript(d,text);sttDiagnostic(d,'transform-complete',{transformDurationMs:performance.now()-started});}
   if(d.controller.signal.aborted)return;
   if(globalThis.DiagnosticsTraceHooks?.active(d.payload.jobId)){
    const safe=value=>LiveConfig.redactSecrets(value,d.payload.apiKeys);
    globalThis.DiagnosticsTraceHooks.emit(d.payload.jobId,'merge.state',
     {kind:d.payload.transformInstruction?'transformed':'finalized',text:safe(text),text2:safe(final),final:true});
   }
   const outcome=d.transcriptionOutcome||(d.incomplete?'UNCERTAIN':'FINAL');
   traceSttDecision(d,undefined,undefined,'finalization-delivery',{outcome,status:d.incomplete?'incomplete':'complete',text:final});
   await recoveryState(d,d.incomplete?'incomplete':'completed');if(d.controller.signal.aborted)return;publicEvent(d.payload,'stt-status',{status:'Inserindo'});sttDiagnostic(d,'final',{outcome,characters:final.length});await publicEvent(d.payload,'stt-final',{text:final,contextualDiscards:d.chunkTransport?.contextualDiscards,confirmedText:final,partialText:'',outcome,...(!d.payload.transformInstruction&&d.distributed?{textBoundaries:d.chunkTransport.textBoundaries,joinOffsets:d.chunkTransport.joinOffsets}:{}),incomplete:d.originLost===true||d.incomplete===true,...finalizationAssessment(d),recoveryAvailable:!!d.retainedBytes,publishedAt:Date.now()});
  }catch(error){traceSttDecision(d,undefined,undefined,'finalization-error',{reason:error?.code});if(!d.controller.signal.aborted)await recoveryState(d,'incomplete');if(!d.controller.signal.aborted)await publicEvent(d.payload,'stt-error',{incomplete:true,recoveryAvailable:!!d.retainedBytes,...(error?.code==='PCM_NO_TRANSCRIPTION'?{errorCode:'PCM_NO_TRANSCRIPTION'}:{}),error:LiveConfig.redactSecrets(error.message||String(error),d.payload.apiKeys)});}
  finally{if(d.session)retireDictation(d);if(dictations.get(d.payload.jobId)===d)dictations.delete(d.payload.jobId);notifyIdle();}
 };d.finishing=finish();
}
let sttScheduler;
function retireDictation(d){if(d.session)manager.retire(d.session);sttScheduler?.release(d.lease);}
function getSttScheduler(){return sttScheduler||=globalThis.SttScheduler.create({requireOperationCommit:true,setTimer:setTimeout,clearTimer:clearTimeout,classify:LiveSessions.classifySttError||LiveSessions.classifyLiveError,retire:session=>manager.retire(session),load:async()=>{const reply=await chrome.runtime.sendMessage({type:'STT_SCHEDULER_LOAD'});if(reply?.success===false)throw Error('Journal do scheduler indisponível.');return reply?.state;},save:async state=>{const reply=await chrome.runtime.sendMessage({type:'STT_SCHEDULER_SAVE',payload:state});if(reply?.success===false)throw Error('STT scheduler storage unavailable.');}});}
function sendSttAudio(d,bytes){getSttScheduler().sendAudio(d.lease,bytes,pcm=>d.session.sendAudio(pcm,16000));d.websocketPcmBytes=(d.websocketPcmBytes||0)+bytes.byteLength;}
function endSttAudio(d){getSttScheduler().endAudio(d.lease,()=>d.session.endAudio());}
let recoverOwnerInitialization;
function maintainRecovery(d){
 const work=Promise.resolve().then(()=>d.recovery.prepareHeadroom?.(d.payload.jobId)).catch(error=>{
  sttDiagnostic(d,'error',{outcome:'RECOVERY_STORAGE',transportErrorCode:error.code||'RECOVERY_STORAGE'});
 }).finally(()=>{recoveryMaintenance.delete(work);notifyIdle();});
 recoveryMaintenance.add(work);
}
async function startStt(payload){
 if(payload.realtime===true)payload={...payload,transformInstruction:null};
 if(dictations.has(payload.jobId))throw new Error('Sessão STT duplicada.');
 const d={payload,startedAt:performance.now(),timings:{},finalParts:[],stopped:false,finalized:false,controller:new AbortController(),finalTimer:null};dictations.set(payload.jobId,d);
 const models=sttModelOrder(payload.models?.[0]||payload.modelId),scheduler=getSttScheduler();
 try{
  LiveConfig.assertRouteModel(payload.modelId,'stt');if(payload.realtime===true||payload.chunked===true){d.recovery=globalThis.SttRecovery||SttRealtime.recovery;const cutoff=Date.now();recoverOwnerInitialization??=Promise.resolve(d.recovery.reconcileOwners?.([...dictations.keys()],cutoff)).catch(error=>{recoverOwnerInitialization=null;throw error;});await recoverOwnerInitialization;d.controller.signal.throwIfAborted();d.recoveryOpening=preserveSttAudio(d.recovery.start(payload.jobId,payload)).then(()=>{d.recoveryStarted=true;});await d.recoveryOpening;
   if(!d.controller.signal.aborted)maintainRecovery(d);
  }sttDiagnostic(d,'connecting');
  if(payload.distributed===true&&payload.chunked===true){
   if(d.controller.signal.aborted)throw d.controller.signal.reason;
   d.distributed=true;
   d.chunkTransport=distributedTransport(d,models,scheduler);
   publicEvent(payload,'stt-status',{status:'Gravando · blocos STT distribuídos'});
   return{success:true,jobId:payload.jobId,modelId:payload.modelId,transform:!!payload.transformInstruction};
  }
  d.lease=await scheduler.admit({jobId:payload.jobId,generation:payload.generation,keys:payload.apiKeys,models,signal:d.controller.signal,config:payload.schedulerPolicy,onAttempt:({modelId,keyIndex})=>publicEvent(payload,'stt-connect-attempt',{modelId,keyLabel:'key#'+keyIndex}),onAttemptError:({modelId,keyIndex,error})=>publicEvent(payload,'stt-connect-error',{modelId,keyLabel:'key#'+keyIndex,error:LiveConfig.redactSecrets(error.message||String(error),payload.apiKeys)}),open:({modelId,keyIndex,signal})=>manager.acquire({modelId,apiKey:payload.apiKeys[keyIndex-1],keyIndex,signal,mode:'dictation',jobId:payload.jobId,vad:{disabled:true},sttRecognition:payload.sttRecognition})});
  d.timings.admissionMs=performance.now()-d.startedAt;d.session=d.lease.session;d.payload={...payload,modelId:d.lease.modelId};d.transcription=usesSmart(d.payload)?new SttRealtime.SmartTranscription():new SttRealtime.VerbatimTranscription();
  if(payload.realtime===true||payload.chunked===true)d.chunkTransport=realtimeTransport(d);
  d.session.handler=(msg,wire)=>{
   if(d.controller.signal.aborted||d.finalized)return;
   if(msg.error){const error=msg.error.cause||Error(msg.error.message||'Sessão STT encerrada.');if(d.chunkTransport?.idle&&!d.stopped&&d.session.resumeHandle&&['TRANSIENT','NETWORK'].includes(sttWireErrorKind(error))){d.awaitingResume=true;d.session.handler=null;sttDiagnostic(d,'session-remote-wait',{closeCode:error.closeCode});publicEvent(d.payload,'stt-status',{status:'Gravando · conexão remota encerrada; retomada na próxima fala'});return;}realtimeFailure(d,error,'socket-error');return;}
   scheduler.observe(d.lease,msg);
   if(msg.voiceActivity)sttDiagnostic(d,'server-event',{voiceActivity:msg.voiceActivity.type});
   const sc=msg.serverContent;if(!sc)return;
   if(sc.interactionStatus)d.interactionStatus=sc.interactionStatus;
   if(d.chunkTransport){d.chunkTransport.receive(sc,wire);return;}
   if(!d.firstAudioSent)return;
   const smart=usesSmart(d.payload),smartFinal=smart&&!!sc.inputTranscription;
   const updated=d.transcription.update(sc);
   if(d.transcription.length>1000000){realtimeFailure(d,Object.assign(Error('Limite de texto STT atingido.'),{code:'BACKPRESSURE'}));return;}
   const text=d.transcription.text,partialText=smart?'':d.transcription.interim;
   if((updated||smartFinal)&&sc.inputTranscription){
    d.finalParts=text?[text]:[];
    if(smartFinal)d.explicitEmpty=!text;
    if(text||smartFinal)publicEvent(d.payload,'stt-segment',{text,confirmedText:text,partialText});
    else if(d.sawInterim)publishSttPartial(d,{text:'',confirmedText:'',partialText:''});
    if(d.stopped&&wire?.afterAudioEnd&&sc.inputTranscription.text?.trim()){
     const range=SttRealtime.transcriptRange(sc.inputTranscription);
     if(range&&(!d.postEnd||range.end>d.postEnd.end))d.postEnd=range;
    }
   }else if(updated){
    d.sawInterim=true;publishSttPartial(d,smart?{text,confirmedText:text,partialText:'',previewText:d.transcription.interim,previewOnly:true}:{text,confirmedText:text,partialText});
   }
   const finalText=typeof sc.inputTranscription?.text==='string'?sc.inputTranscription.text.trim():'';
   if(finalText){
    if(d.stopped&&wire?.afterAudioEnd){
     const prior=d.finalTextsBeforeEnd?.has(finalText)===true,after=d.finalTextsAfterEnd??=new Set(),fresh=!after.has(finalText);
     after.add(finalText);if(!prior&&fresh)d.finalAfterAudioEnd=true;
    }else (d.finalTextsBeforeEnd??=new Set()).add(finalText);
   }
   if(smartFinal&&d.stopped&&wire?.afterAudioEnd)d.finalAfterAudioEnd=true;
   const terminalWithFinal=Boolean((finalText||smartFinal)&&(sc.turnComplete===true||sc.generationComplete===true||sc.interactionStatus==='IDLE'));
   const requiresIdle=LiveConfig.caps(d.payload.modelId).requiresInteractionIdle;
   const coverageProven=d.transcription.covers(d.websocketPcmBytes||0,d.postEnd);
   if(d.stopped&&wire?.afterAudioEnd&&!partialText&&coverageProven&&(!requiresIdle||d.interactionStatus==='IDLE')){
    d.finalizationAssessment={completionStatus:'OPERATIONAL_COMPLETE',coverageStatus:'CONTIGUOUS_OFFSETS'};d.transcriptionOutcome='FINAL';finalizeDictation(d);
   }else if(d.stopped&&wire?.afterAudioEnd&&!partialText&&d.finalAfterAudioEnd&&terminalWithFinal&&(!requiresIdle||d.interactionStatus==='IDLE')){
    d.finalizationAssessment={completionStatus:'OPERATIONAL_COMPLETE',coverageStatus:'UNKNOWN'};d.transcriptionOutcome='FINAL_COVERAGE_UNKNOWN';finalizeDictation(d);
   }
  };
  d.handleSessionMessage=d.session.handler;sttDiagnostic(d,'setup-complete',{setupComplete:true});publicEvent(d.payload,'setup-complete',{modelId:d.payload.modelId,socketOpenMs:d.session.socketOpenMs,setupCompleteMs:d.session.setupCompleteMs});return{success:true,jobId:payload.jobId,modelId:d.payload.modelId,transform:!!payload.transformInstruction};
 }catch(error){if(!d.controller.signal.aborted)await recoveryState(d,'interrupted');if(d.session)retireDictation(d);if(dictations.get(payload.jobId)===d)dictations.delete(payload.jobId);notifyIdle();throw error;}
}
function legacyStatus(payload,p){const a=p.audio;return{playerId:payload.playerId,requestId:p.requestId,seq:++p.seq,currentTime:a.currentTime,duration:Number.isFinite(a.duration)?a.duration:null,paused:a.paused,ended:a.ended,volume:p.volume,playbackRate:a.playbackRate};}
function releaseLegacyPlayer(player){
 player.stopped=true;
 player.authorized=false;
 playbackPlayers.delete(player);
 player.audio.pause();
 player.audio.removeAttribute?.('src');
 player.audio.load?.();
}
async function legacyCommand(payload){
 const id=routeKey(payload);let p=legacyPlayers.get(id);
 const release=releaseLegacyPlayer;
 if(payload.operation==='STOP_TAB'){for(const[key,player]of legacyPlayers)if(player.tabId===payload.tabId){release(player);legacyPlayers.delete(key);}return{success:true};}
 if(payload.operation==='STOP'){if(p&&p.requestId===payload.requestId){release(p);legacyPlayers.delete(id);}return{success:true};}
 if(payload.operation==='PLAY'||payload.operation==='RESUME'){
  if(!p){if(!payload.src)return{success:false,error:'Áudio indisponível; solicite uma nova narração.'};
   const audio=new Audio();p={audio,jobId:payload.jobId,requestId:payload.requestId,tabId:payload.tabId,seq:0,volume:payload.volume??1,authorized:false,stopped:false,
    async pause(value){if(value)this.audio.pause();else{this.audio.volume=effectiveVolume(this);await this.audio.play();}}};legacyPlayers.set(id,p);
   for(const[native,event]of [['playing','play'],['pause','pause'],['ended','ended'],['error','error']])audio.addEventListener(native,()=>{if(legacyPlayers.get(id)!==p)return;const status=legacyStatus(payload,p);legacyEvent(payload,event,status);if(event==='ended'||event==='error'){release(p);legacyPlayers.delete(id);notifyIdle();}});
   audio.src=payload.src;audio.volume=effectiveVolume(p);audio.playbackRate=payload.playbackRate??1;
  }
  if(p.requestId!==payload.requestId)return{success:false,error:'Controle de reprodução antigo.'};
  playbackIntent(p,payload.playbackIntent);await activatePlayback(p);return{success:true,status:legacyStatus(payload,p)};
 }
 if(!p||p.requestId!==payload.requestId)return{success:true};
 if(payload.operation==='PAUSE'){p.globalPauseOwned=false;p.desired='pause';p.authorized=false;await coordinate(()=>p.pause(true));}
 if(payload.operation==='SEEK')p.audio.currentTime=payload.currentTime||0;
 if(payload.operation==='SET'){if(Number.isFinite(payload.volume)){p.volume=payload.volume;p.audio.volume=effectiveVolume(p);}if(Number.isFinite(payload.playbackRate))p.audio.playbackRate=payload.playbackRate;}
 return{success:true,status:legacyStatus(payload,p)};
}
function cancelDictation(d){
 if(d.cancelling)return d.cancelling;
 if(d.recoveryEnding)return d.recoveryEnding;
 const jobId=d.payload.jobId;
 d.cancelling=(async()=>{
  sttDiagnostic(d,'cancelled',{outcome:'CANCELLED',stopReason:'user-cancel'});
  d.transcriptionOutcome='CANCELLED';
  d.controller.abort(Object.assign(Error('Ditado cancelado.'),{cancelled:true}));
  d.chunkTransport?.cancel();
  clearTimeout(d.finalTimer);
  if(d.session)retireDictation(d);
  await Promise.allSettled([d.recoveryOpening,d.chunkTransport?.work,d.finishing]);
  await recoveryState(d,'cancelled');
  if(dictations.get(jobId)===d)dictations.delete(jobId);
  if(!d.replay)publicEvent(d.payload,'stt-cancelled');
  notifyIdle();
 })();
 return d.cancelling;
}
let panicCleanup;
function stopAllOperations(){
 for(const id of replays.keys())forgetReplay(id);
 if(panicCleanup)return panicCleanup;
 const reason=Object.assign(Error('Parada global solicitada.'),{cancelled:true});
 const releases=[];
 for(const [key,job] of jobs){
  job.controller.abort(reason);
  releases.push((async()=>await job.player.stop())());
  jobs.delete(key);
 }
 for(const [key,player] of legacyPlayers){
  releases.push((async()=>releaseLegacyPlayer(player))());
  legacyPlayers.delete(key);
 }
 for(const d of dictations.values())releases.push(cancelDictation(d));
 // This document is closed by the service worker after recovery writes settle.
 manager.closeAll();
 panicCleanup=Promise.allSettled(releases).then(async results=>{
  await sttScheduler?.flush();
  return{success:results.every(result=>result.status==='fulfilled'&&result.value!==false),snapshot:globalSnapshot()};
 });
 return panicCleanup;
}
async function command(payload){
 if(payload.operation==='STOP_ALL_OPERATIONS')return stopAllOperations();
 if(payload.operation==='STORAGE_AUDIO_LIMIT'){applyPlaybackCacheLimit(payload.storageTtsCacheMiB);makeRoom(0);return{success:true};}
 if(payload.operation==='STORAGE_AUDIO_USAGE'){
  return{success:true,offscreenPresent:true,bytes:playbackBytes(),players:playbackPlayers.size,
   legacyPlayers:legacyPlayers.size,maxBytes:playbackCacheLimit};
 }
 if(panicCleanup&&!['GLOBAL_JOBS_SNAPSHOT','GLOBAL_JOBS_ACK','STT_SCHEDULER_SNAPSHOT'].includes(payload.operation))return{success:false,error:'Documento de áudio em encerramento.'};
 if(payload.operation==='STT_SCHEDULER_SNAPSHOT')return{success:true,diagnostics:sttScheduler?.snapshot()||{version:1,activeJobs:0,accounts:[]}};
 if(payload.operation==='GLOBAL_JOBS_SNAPSHOT')return globalSnapshot();
 if(payload.operation==='GLOBAL_JOBS_ACK'){
  for(const [id,ack] of Object.entries(payload.sequences||{})){
   if(Number.isSafeInteger(ack?.eventSeq))acknowledgeEvent(id,ack.requestId,ack.eventSeq);
  }
  notifyIdle();
  return{success:true};
 }
 if(payload.operation==='PLAYBACK_INTENT'){if(Number.isSafeInteger(payload.playbackIntent)){latestIntent=Math.max(latestIntent,payload.playbackIntent);const scope=payload.tabId||0;tabIntents.set(scope,Math.max(tabIntents.get(scope)||0,payload.playbackIntent));}return{success:true};}
 if(payload.operation==='GLOBAL_PLAYBACK_TOGGLE')return togglePlaybackGroup(payload.action);
 if(payload.operation==='SET_GLOBAL'){
  globalVolumeInitialized=true;
  if(Number.isFinite(payload.volume))globalVolume=Math.max(0,Math.min(1,payload.volume));
  for(const player of playbackPlayers){if(player.audio)player.audio.volume=effectiveVolume(player);else if(player.gain&&!player.paused&&!player.controlling&&player.authorized)player.gain.gain.value=effectiveVolume(player);}
  return{success:true,playback:{volume:globalVolume}};
 }
 if(payload.operation==='TTS_LIVE_START'){if(!globalVolumeInitialized&&Number.isFinite(payload.globalVolume)){globalVolume=payload.globalVolume;globalVolumeInitialized=true;}return startTts(payload);}
 if(payload.operation==='STT_LIVE_START')return startStt(payload);
 if(payload.operation==='STT_LIVE_REPLAY_BLOCK')return replaySttBlock(payload);
 if(payload.operation==='STT_LIVE_STOP'&&payload.incomplete===true){
  const d=dictations.get(payload.jobId);
  if(d&&!d.stopped&&!d.finalized)d.incomplete=true;
 }
 // Só Stop/perda de origem inicia a espera final. Ausência de texto não para a captura.
 if((payload.operation==='STT_LIVE_STOP'||payload.operation==='STT_ORIGIN_LOST')&&dictations.get(payload.jobId)?.chunkTransport){const d=dictations.get(payload.jobId);if(d.stopped||d.finalized)return{success:true};d.stopped=true;d.stoppedAt=performance.now();d.sendDeadline=d.stoppedAt+(LiveSessions.STT_WIRE_LIMITS?.closeDrainMs??3000);d.stopReason=payload.operation==='STT_ORIGIN_LOST'||payload.stopReason==='origin-lost'?'origin-lost':'user-stop';sttDiagnostic(d,'session-ending',{stopReason:d.stopReason});if(payload.operation==='STT_ORIGIN_LOST'){d.originLost=true;publicEvent(d.payload,'stt-origin-lost');}sttDiagnostic(d,'awaiting-gemini');publicEvent(d.payload,'stt-status',{status:'Aguardando Gemini'});void d.chunkTransport.finish().then(result=>{if(d.controller.signal.aborted)return;d.finalParts=result.text?[result.text]:[];d.explicitEmpty=result.explicitEmpty;d.incomplete=d.incomplete||result.incomplete;d.transcriptionOutcome=d.incomplete?(result.incomplete?result.outcome:'UNCERTAIN'):result.outcome;d.finalizationAssessment={completionStatus:result.completionStatus||'OPERATIONAL_COMPLETE',coverageStatus:result.coverageStatus||'UNKNOWN'};sttDiagnostic(d,'consolidated',{stopToFinalMs:performance.now()-d.stoppedAt,characters:result.text.length,unresolved:result.unresolved,completionStatus:d.finalizationAssessment.completionStatus,coverageStatus:d.finalizationAssessment.coverageStatus});finalizeDictation(d);},()=>{});return{success:true};}
 if(payload.operation==='STT_LIVE_AUDIO'){
  const d=dictations.get(payload.jobId);
  const closed=()=>({success:false,code:'STT_AUDIO_CAPTURE_CLOSED',error:'Ditado Live não está capturando.'});
  if((!d?.session&&!d?.distributed)||d.stopped||d.finalized||d.controller.signal.aborted)return closed();
  const boundary=!!d.chunkTransport&&(payload.endOnly===true||payload.activityEndOnly===true);
  if(!boundary)LiveConfig.buildLiveAudioMessage(payload.audioBase64,payload.sampleRate??16000);
  const bytes=boundary?new Uint8Array():LiveSessions.decodeBase64(payload.audioBase64);d.receivedChunks=(d.receivedChunks||0)+1;d.receivedBytes=(d.receivedBytes||0)+bytes.byteLength;
  try{if(d.chunkTransport)await d.chunkTransport.submitAudioChunk({pcm:bytes,chunk:payload.chunk,endOnly:payload.endOnly===true,activityEndOnly:payload.activityEndOnly===true,packetSequence:payload.packetSequence});else sendSttAudio(d,bytes);}catch(error){realtimeFailure(d,error);throw error;}
  if(d.controller.signal.aborted||d.chunkTransport?.cancelled)return closed();
  // Os transportes por bloco retornam após a escrita no RecoveryStore. Fronteiras não contêm PCM.
  const audioAck=d.chunkTransport?{
   jobId:payload.jobId,packetSequence:payload.chunk?.packetSequence??payload.packetSequence,
   bytes:bytes.byteLength,kind:boundary?'boundary':'persisted'
  }:undefined;
  if(d.distributed)return{success:true,audioAck};
  if(!d.lastDiagnosticAt||Date.now()-d.lastDiagnosticAt>=1000){d.lastDiagnosticAt=Date.now();sttDiagnostic(d,'audio-sent');}
  if(bytes.length&&!d.firstAudioSent){d.firstAudioSent=true;d.timings.firstPcmMs=performance.now()-d.startedAt;sttDiagnostic(d,'first-pcm');publicEvent(d.payload,'stt-audio-sent',{bytes:bytes.byteLength,sampleRate:payload.sampleRate||16000,deliveryStage:'websocket-enqueued'});}
  return audioAck?{success:true,audioAck}:{success:true};
 }
 if(payload.operation==='STT_LIVE_STOP'||payload.operation==='STT_ORIGIN_LOST'){const d=dictations.get(payload.jobId);if(d&&payload.operation==='STT_ORIGIN_LOST'){d.originLost=true;publicEvent(d.payload,'stt-origin-lost');}if(d?.session&&!d.stopped&&!d.finalized){d.stopped=true;d.stopReason=payload.operation==='STT_ORIGIN_LOST'||payload.stopReason==='origin-lost'?'origin-lost':'user-stop';sttDiagnostic(d,'session-ending',{stopReason:d.stopReason});try{endSttAudio(d);}catch(error){realtimeFailure(d,error);throw error;}sttDiagnostic(d,'activity-end');sttDiagnostic(d,'awaiting-gemini');publicEvent(d.payload,'stt-status',{status:'Aguardando Gemini'});clearTimeout(d.finalTimer);d.finalTimer=setTimeout(()=>{const hasFreshFinal=!!d.finalAfterAudioEnd&&!d.transcription?.interim&&!!d.finalParts.join(' ');if(hasFreshFinal){d.finalizationAssessment={completionStatus:'OPERATIONAL_COMPLETE',coverageStatus:'UNKNOWN'};d.transcriptionOutcome='FINAL_COVERAGE_UNKNOWN';}else{d.incomplete=true;d.transcriptionOutcome=d.finalParts.length?'UNCERTAIN':'TIMEOUT';}finalizeDictation(d);},LiveConfig.caps(d.payload.modelId).requiresInteractionIdle?90000:15000);}else if(d&&!d.session&&!d.finalized&&d.originLost){d.controller.abort();dictations.delete(payload.jobId);publicEvent(d.payload,'stt-cancelled');notifyIdle();}return{success:true};}
 if(payload.operation==='STT_LIVE_CANCEL'){
  const d=dictations.get(payload.jobId);
  if(d)await cancelDictation(d);
  return{success:true};
 }
 const id=routeKey(payload),job=jobs.get(id)||(!payload.jobId?[...jobs.values()].find(j=>j.payload.tabId===payload.tabId&&(j.payload.frameId||0)===(payload.frameId||0)&&j.payload.playerId===payload.playerId&&j.payload.requestId===payload.requestId):null);
 if(payload.operation==='STOP'||payload.operation==='STOP_TAB'){if(payload.operation==='STOP'&&job&&(payload.requestId!==job.payload.requestId||payload.playerId!==job.payload.playerId))return{success:false,error:'Solicitação de parada antiga; reprodução atual preservada.'};for(const [key,j] of jobs)if(payload.operation==='STOP_TAB'?j.payload.tabId===payload.tabId:j===job){j.controller.abort(Object.assign(new Error('Cancelado.'),{cancelled:true}));const closed=await j.player.stop();jobs.delete(key);if(!closed)return{success:false,error:'AudioContext não confirmou encerramento; saída foi silenciada.'};publicEvent(j.payload,'cancelled');}const result=await legacyCommand(payload);notifyIdle();return result;}
 if(job&&payload.requestId===job.payload.requestId&&payload.playerId===job.payload.playerId){if(payload.operation==='CLAIM_PLAYBACK'){playbackIntent(job.player,payload.playbackIntent);if(job.player.paused||job.player.authorized)await activatePlayback(job.player);else job.player.flush();}if(payload.operation==='PAUSE'){job.player.globalPauseOwned=false;job.player.desired='pause';job.player.authorized=false;if(job.player.gain)job.player.gain.gain.value=0;await coordinate(()=>job.player.pause(true));}if(payload.operation==='RESUME'||payload.operation==='PLAY'){playbackIntent(job.player,payload.playbackIntent);await activatePlayback(job.player);}if(payload.operation==='SET')job.player.set(payload.volume,payload.playbackRate);if(payload.operation==='SEEK_PCM')await job.player.seek(payload.deltaSeconds);return{success:true,operation:payload.operation,status:job.player.status(),eventSeq:jobViews.get(job.payload.jobId)?.eventSeq};}
 if(payload.jobId||payload.operation==='SEEK_PCM')return{success:false,error:'Player PCM ou solicitação não está mais disponível. Reabra o painel.'};
 return legacyCommand(payload);
}
chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
 if(message.target!=='offscreen'||!['LIVE_OFFSCREEN_COMMAND','TTS_OFFSCREEN_COMMAND'].includes(message.type))return false;
 const payload=message.payload;
 if(payload?.operation==='STT_LIVE_REPLAY_BLOCK'&&(_sender.tab||_sender.url!==chrome.runtime.getURL('background.js'))){
  respond({success:false,error:'Origem de recuperação não autorizada.'});return false;
 }
 if(payload?.operation==='TTS_LIVE_START')publicEvent(payload,'pcm-diagnostic',{stage:'offscreen-command-received',at:Date.now()});
 command(payload).then(respond,error=>respond({
  success:false,
  ...(payload?.operation?.startsWith('STT_LIVE_')&&error.code?{code:error.code}:payload?.operation==='STT_LIVE_AUDIO'?{code:'STT_AUDIO_REJECTED'}:{}),
  error:LiveConfig.redactSecrets(error.message||String(error),payload?.apiKeys||[])
 }));
 return true;
});
})();
