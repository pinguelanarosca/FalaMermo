const test=require('node:test'),assert=require('node:assert/strict');
const config=require('../live-config.js'),sessions=require('../live-session-manager.js');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('diagnóstico STT identifica réplica e origem da quebra de linha sem expor transcrição',async t=>{
 const original=globalThis.LiveSttDiagnostics,events=[];
 globalThis.LiveSttDiagnostics={emit:e=>events.push(e)};t.after(()=>{globalThis.LiveSttDiagnostics=original;});
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId,jobId:'00000000-0000-4000-8000-000000000000',blockId:3,keyIndex:6});
 const opening=session.open();instances[0].open();await flush();instances[0].message(JSON.stringify({setupComplete:{}}));await opening;
 session.sendAudio(new Uint8Array([0,0]),16000,true);session.endAudio();
 instances[0].message(JSON.stringify({serverContent:{inputTranscription:{text:'Fala.\n¿Sí?',finished:true}}}));await flush();
 instances[0].message(JSON.stringify({serverContent:{interactionStatus:'IDLE'}}));await flush();session.close();
 const last=events.at(-1);
 assert.equal(last.sessionId,session.id);assert.equal(last.sequence,3);assert.equal(last.chunkId,session.options.jobId+':3');
 assert.equal(last.keyLabel,'key#6');assert.equal(last.inputLineBreaks,1);
 const input=events.find(e=>e.serverContentTypes?.includes('inputTranscription'));
 assert.equal(input.inputFinished,true);assert.equal(input.afterNewSpeech,true);
 assert.doesNotMatch(JSON.stringify(events),/Fala|¿Sí|secret-test-key/);
});
function transport(t,override={}){
 const original=globalThis.WebSocket,instances=[];
 class Socket{
  constructor(url){this.url=url;this.readyState=0;this.sent=[];instances.push(this);}
  open(){this.readyState=1;this.onopen();}
  send(wire){assert.equal(this.readyState,1);this.sent.push(wire);}
  message(data){this.onmessage({data});}
  serverClose(code,reason){this.readyState=3;this.onclose({code,reason});}
  close(code,reason){if(this.readyState===3)return;this.serverClose(code,reason);}
 }
 globalThis.WebSocket=Socket;t.after(()=>{globalThis.WebSocket=original;});
 const options={modelId:'gemini-3.8-live',voiceName:'Kore',apiKey:'secret-test-key',keyIndex:1,jobId:'job-1',blockId:0,...override};
 const session=new sessions.LiveSession({retire(s){s.close();}},options);
 return{session,options,instances};
}
test('runtime rejeita modelo convencional/Translate/Transcribe e JSON antes do socket',async t=>{
 const {session,instances}=transport(t);
 for(const modelId of ['gemini-3.8-flash-tts','gemini-3.5-live-translate-preview','gemini-3.5-transcribe-live']){session.options.modelId=modelId;await assert.rejects(session.open(),error=>error.httpStatus===400);assert.equal(instances.length,0);}
 session.options.modelId='gemini-3.8-live';session.options.jsonMode='override';session.options.advancedJson={setup:{model:'models/gemini-3.8-flash-tts'}};await assert.rejects(session.open(),/corresponder/);assert.equal(instances.length,0);
});
test('cancelar acquire STT fecha socket pendente sem interferir no acquire TTS',async t=>{
 const {instances,options}=transport(t),manager=new sessions.LiveSessionManager(),controller=new AbortController();t.after(()=>manager.closeAll());
 const a=manager.acquire({...options,jobId:'stt-abort',mode:'dictation',modelId:config.DEFAULTS.sttModelId,signal:controller.signal}),rejected=assert.rejects(a);const b=manager.acquire({...options,jobId:'tts-survives'});assert.equal(instances.length,2);controller.abort();await rejected;assert.equal(instances[0].readyState,3);assert.equal(instances[1].readyState,0);instances[1].open();await flush();instances[1].message(JSON.stringify({setupComplete:{}}));const tts=await b;assert.equal(tts.ready,true);manager.release(tts);
});
test('RetryInfo do erro Live é exposto somente como atraso numérico no STT',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId}),open=session.open();instances[0].open();await flush();instances[0].message(JSON.stringify({error:{code:429,message:'quota',details:[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'2.5s'}]}}));await assert.rejects(open,e=>e.httpStatus===429&&e.retryAfterMs===2500);
});
test('trocar credencial no mesmo slot nunca reutiliza socket ou handle de outra chave',async t=>{
 const {instances,options}=transport(t),manager=new sessions.LiveSessionManager();t.after(()=>manager.closeAll());
 const first=manager.acquire(options);instances[0].open();await flush();instances[0].message(JSON.stringify({setupComplete:{}}));const a=await first;manager.release(a);a.resumeHandle='opaque-resumption-A';
 const nextOptions={...options,apiKey:'different-unit-test-credential',jobId:'new-job'};
 const second=manager.acquire(nextOptions);assert.equal(instances.length,2);instances[1].open();await flush();assert.equal(JSON.parse(instances[1].sent[0]).setup.sessionResumption?.handle,undefined);instances[1].message(JSON.stringify({setupComplete:{}}));const b=await second;
 assert.notEqual(a,b);assert.equal(b.options.apiKey,nextOptions.apiKey);manager.retire(a);manager.retire(b);
 const third=manager.acquire({...nextOptions,jobId:'next-job'});instances[2].open();await flush();assert.equal(JSON.parse(instances[2].sent[0]).setup.sessionResumption?.handle,undefined);instances[2].message(JSON.stringify({setupComplete:{}}));await third;
 assert.ok([...manager.pool.keys()].every(key=>!key.includes(options.apiKey)&&!key.includes(nextOptions.apiKey)));manager.closeAll();assert.equal(manager.resumeHandles.size,0);assert.equal(manager.credentials.size,0);
});
test('ditado novo tem sessão independente, sem retomar conversa de job concluído/cancelado',async t=>{
 const {instances,options}=transport(t),manager=new sessions.LiveSessionManager();t.after(()=>manager.closeAll());const dictation={...options,mode:'dictation',modelId:config.DEFAULTS.sttModelId};
 const opening=manager.acquire(dictation);instances[0].open();await flush();instances[0].message(JSON.stringify({setupComplete:{}}));const first=await opening;first.resumeHandle='previous-dictation-handle';manager.retire(first);assert.equal(manager.resumeHandles.size,0);
 const next=manager.acquire({...dictation,jobId:'next-dictation'});instances[1].open();await flush();assert.equal(JSON.parse(instances[1].sent[0]).setup.sessionResumption?.handle,undefined);instances[1].message(JSON.stringify({setupComplete:{}}));assert.notEqual(await next,first);
});
test('o modelo TTS ativo usam exatamente o setup central no socket',async t=>{
 const {instances,options}=transport(t);for(const modelId of config.LIVE_TTS_MODELS){const session=new sessions.LiveSession({retire(s){s.close();}},{...options,modelId,thinkingLevel:'low'}),open=session.open(),socket=instances.at(-1);socket.open();await flush();assert.deepEqual(JSON.parse(socket.sent[0]),config.buildLiveSessionConfig(session.options));socket.message(JSON.stringify({setupComplete:{}}));await open;session.close();}
});
test('Transcribe Live aplica VAD validado ao setup e lifecycle de áudio sem alterar TTS',async t=>{
 const {instances,options}=transport(t),session=new sessions.LiveSession({retire(s){s.close();}},{...options,mode:'dictation',modelId:config.DEFAULTS.sttModelId}),open=session.open(),socket=instances[0];socket.open();await flush();assert.equal(JSON.parse(socket.sent[0]).setup.realtimeInputConfig.automaticActivityDetection.disabled,true);socket.message(JSON.stringify({setupComplete:{}}));await open;
 session.sendAudio(new Uint8Array([0,0]));session.endAudio();assert.ok(socket.sent.some(wire=>JSON.parse(wire).realtimeInput?.activityStart));assert.ok(socket.sent.some(wire=>JSON.parse(wire).realtimeInput?.activityEnd));assert.equal(socket.sent.some(wire=>JSON.parse(wire).realtimeInput?.audioStreamEnd),false);session.close();
});
test('setup → confirmação binária → turno; captura exatamente os corpos enviados',async t=>{
 const {session,options,instances}=transport(t),opening=session.open(),socket=instances[0];
 socket.open();await flush();
 assert.equal(socket.sent.length,1);assert.deepEqual(JSON.parse(socket.sent[0]),config.buildLiveSessionConfig(options));
 const turn=session.sendTurn('Teste de áudio.');await flush();assert.equal(socket.sent.length,1);
 socket.message(new Blob([JSON.stringify({setupComplete:{}})]));await opening;await flush();
 assert.equal(socket.sent.length,2);assert.deepEqual(JSON.parse(socket.sent[1]),config.buildLiveTurnMessage('Teste de áudio.'));
 socket.message(new TextEncoder().encode(JSON.stringify({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAA='}}]},turnComplete:true}})).buffer);
 const result=await turn;assert.equal(result.chunks[0].byteLength,2);
 const trace=sessions.getTtsDiagnostics().find(x=>x.sessionId===session.id);assert.ok(trace,'conclusão bem-sucedida deve ficar disponível no snapshot público');assert.equal(trace.setupCompleteReceived,true);assert.deepEqual(trace.setup,config.describeSetup(JSON.parse(socket.sent[0]),options));assert.deepEqual(trace.turn,config.describeTurn(JSON.parse(socket.sent[1])));assert.ok(!JSON.stringify(trace).includes('Teste de áudio.'));assert.ok(trace.events.some(e=>e.event==='first-pcm'));assert.ok(trace.events.some(e=>e.event==='turn-complete'));assert.ok(!JSON.stringify(trace).includes(options.apiKey));session.close();
});
test('1007 antes de setupComplete preserva motivo, fase e última mensagem; REQUEST só com evidência',async t=>{
 const {session,instances}=transport(t),opening=session.open(),socket=instances[0];
 socket.open();await flush();socket.serverClose(1007,'Request contains an invalid argument.');
 await assert.rejects(opening,error=>{assert.equal(error.closeCode,1007);assert.equal(error.closeReason,'Request contains an invalid argument.');assert.equal(error.protocolPhase,'awaiting-setup-complete');assert.equal(error.lastSentType,'setup');assert.equal(error.protocol.setupCompleteReceived,false);assert.equal(error.protocol.turn,null);assert.equal(error.protocol.close.readyState,3);assert.equal(sessions.classifyLiveError(error),'REQUEST');return true;});
});
test('pensamentos nunca entram no resultado; transcrição de áudio não duplica texto modelTurn',async t=>{
 const {session,instances}=transport(t,{outputTranscription:true}),opening=session.open(),socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;const streamed=[],turn=session.sendTurn('Fonte pública.',message=>streamed.push(message));await flush();socket.message(JSON.stringify({serverContent:{modelTurn:{parts:[{text:'Pensamento privado de fixture',thought:true},{text:'Texto alternativo'}]},outputTranscription:{text:'Fonte pública.'},turnComplete:true}}));const result=await turn;assert.equal(result.text,'Fonte pública.');assert.ok(!JSON.stringify(streamed).includes('Pensamento privado'));assert.ok(!JSON.stringify(session.diagnosticSnapshot()).includes('Pensamento privado'));session.close();
});
test('turno que entrega PCM ao player não conserva segunda cópia até o fim', async t => {
 const {session,instances}=transport(t,{mode:'narration'});
 t.after(()=>session.close());
 const opening=session.open(),socket=instances[0];
 socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;
 const received=[];
 const turn=session.sendTurn('Texto de teste.',part=>received.push(part.bytes.byteLength),undefined,{collectPcm:false});
 await flush();
 const pcm={modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AAA='}}]}};
 socket.message(JSON.stringify({serverContent:pcm}));
 await flush();
 assert.deepEqual(received,[2]);
 socket.message(JSON.stringify({serverContent:{...pcm,turnComplete:true}}));
 const result=await turn;
 assert.deepEqual(received,[2,2]);
 assert.deepEqual(result.chunks,[]);
});
test('fechamento remoto da narração aguarda o último Blob já recebido', async t => {
 const {session,instances}=transport(t,{mode:'narration'});
 const opening=session.open(),socket=instances[0];
 socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;
 const turn=session.sendTurn('Texto completo.').catch(error=>error);
 await flush();
 const blob=new Blob();
 let read;
 blob.text=()=>new Promise(resolve=>{read=resolve;});
 socket.message(blob);
 await flush();
 socket.serverClose(1000,'');
 read(JSON.stringify({serverContent:{turnComplete:true,modelTurn:{parts:[{inlineData:{data:'AAA='}}]}}}));
 const result=await turn;
 assert.equal(result.chunks?.[0].byteLength,2);
 await flush();
 assert.equal(session.closed,true);
});
test('o socket da narração permanece reservado até a liberação pelo chamador', async t => {
 const {options,instances}=transport(t,{mode:'narration'});
 const manager=new sessions.LiveSessionManager();
 t.after(()=>manager.closeAll());
 const opening=manager.acquire(options);
 instances[0].open();await flush();instances[0].message(JSON.stringify({setupComplete:{}}));
 const first=await opening;
 const turn=first.sendTurn('Primeiro.');
 await flush();
 first.handler({serverContent:{turnComplete:true}});
 const next=manager.acquire({...options,jobId:'other'}).catch(error=>error);
 await turn;
 assert.equal(instances.length,2);
 manager.release(first);
 instances[1].open();await flush();instances[1].message(JSON.stringify({setupComplete:{}}));
 assert.notEqual(await next,first);
});
test('diagnóstico de protocolo conserva código/fase, mas não erros/reasons textuais arbitrários',t=>{
 const {session}=transport(t);session.trace('server-error',{code:400,error:'private-error-body',reason:'private-close-body'});session.closeDetails={code:1007,reason:'private-close-body',readyState:3,phase:'ready',local:false};const snapshot=session.diagnosticSnapshot();assert.equal(snapshot.events[0].code,400);assert.equal(snapshot.close.code,1007);assert.ok(!JSON.stringify(snapshot).includes('private-'));assert.equal(snapshot.close.reason,undefined);
});
test('preview readonly coincide com setup/turn enviados nos três modos Live',async t=>{
 const fs=require('node:fs'),vm=require('node:vm'),{instances,options}=transport(t),source=fs.readFileSync(require.resolve('../options.js'),'utf8'),html=fs.readFileSync(require.resolve('../options.html'),'utf8');
 assert.match(html,/<pre id="liveSetupPreview"/);assert.match(html,/<pre id="liveTurnPreview"/);
 for(const jsonMode of ['panel','override','complete']){
  const agent={metadata:{id:'custom'},voice:{preferredVoice:'Kore'},instructions:{ttsSystemInstruction:'Leia fielmente.'},live:{preferredModel:options.modelId,voiceName:'Kore',jsonMode}},panel=config.buildLiveSessionConfig(config.buildAgentLiveOptions({...agent,live:{...agent.live,jsonMode:'panel'}}));
  agent.live.advancedJson=jsonMode==='complete'?JSON.stringify(panel):{setup:{outputAudioTranscription:{}}};
  const elements=new Map(),element=id=>{if(!elements.has(id))elements.set(id,{value:'Teste de áudio.',textContent:''});return elements.get(id);},context=vm.createContext({LiveConfig:config,currentAgent:agent,state:{audio:{}},$:element});
  vm.runInContext(source.slice(source.indexOf('function buildLivePreview(){'),source.indexOf('function setupLiveOptions(){'))+';updateLivePreview();',context);
  const setup=JSON.parse(element('#liveSetupPreview').textContent),turn=JSON.parse(element('#liveTurnPreview').textContent),session=new sessions.LiveSession({retire(s){s.close();}},{...options,...config.buildAgentLiveOptions(agent)});t.after(()=>session.close());
  const opening=session.open(),socket=instances.at(-1);socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;assert.deepEqual(JSON.parse(socket.sent[0]),setup);
  const sending=session.sendTurn(element('#liveTestText').value);await flush();assert.deepEqual(JSON.parse(socket.sent[1]),turn);socket.message(JSON.stringify({serverContent:{turnComplete:true}}));await sending;session.close();
 }
});
test('1007 depois de setupComplete não perde close.reason dentro de sendTurn',async t=>{
 const {session,instances}=transport(t),opening=session.open(),socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;
 const turn=session.sendTurn('Teste de áudio.');await flush();socket.serverClose(1007,'Unknown field in clientContent.');
 await assert.rejects(turn,error=>{assert.equal(error.closeReason,'Unknown field in clientContent.');assert.equal(error.protocol.setupCompleteReceived,true);assert.equal(error.lastSentType,'turn');assert.equal(error.protocolPhase,'awaiting-first-pcm');assert.equal(sessions.classifyLiveError(error),'REQUEST');return true;});
});
test('1007 sem motivo conclusivo interrompe rotação',()=>{assert.equal(sessions.classifyLiveError(Object.assign(new Error('WebSocket Live fechado (1007).'),{closeCode:1007,closeReason:'',protocolPhase:'awaiting-setup-complete',lastSentType:'setup'})),'REQUEST');});
test('sessão warm atualiza job/bloco sem reconstruir setup',async t=>{
 const {session,options,instances}=transport(t),manager=new sessions.LiveSessionManager();t.after(()=>manager.closeAll());
 const opening=session.open();instances[0].open();await flush();instances[0].message(JSON.stringify({setupComplete:{}}));await opening;
 manager.pool.set(manager.key(options),[session]);session.manager=manager;manager.release(session);
 const reused=await manager.acquire({...options,jobId:'job-2',blockId:2});assert.equal(reused,session);assert.equal(reused.diagnosticSnapshot().jobId,'job-2');assert.equal(reused.diagnosticSnapshot().blockId,2);assert.equal(instances[0].sent.length,1);
});
test('STT aceita setupComplete Blob e transcrições ArrayBuffer sem timeout',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId});const opening=session.open(),socket=instances[0];void opening.catch(()=>{});t.after(()=>session.close());socket.open();await flush();socket.message(new Blob([JSON.stringify({setupComplete:{}})]));await flush();assert.equal(session.ready,true);await opening;
 const received=[];session.handler=msg=>received.push(msg.serverContent);socket.message(new TextEncoder().encode(JSON.stringify({serverContent:{interimInputTranscription:{text:'Teste'}}})).buffer);socket.message(new Blob([JSON.stringify({serverContent:{inputTranscription:{text:'Teste final'},turnComplete:true}})]));await flush();assert.equal(received[0].interimInputTranscription.text,'Teste');assert.equal(received[1].inputTranscription.text,'Teste final');
});
test('roteamento dictation envia setup Transcribe, PCM e fim sem turno TTS',async t=>{
 const sttRecognition={instructions:'Preserve os nomes técnicos.',language:'pt-BR',customVocabulary:['FalaMermo','Kubernetes']};
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId,vad:{disabled:false},sttRecognition,outputTranscription:true,systemInstruction:'instrução TTS privada'});t.after(()=>session.close());
 const opening=session.open(),socket=instances[0];socket.open();await flush();const setup=JSON.parse(socket.sent[0]).setup;assert.deepEqual(setup.generationConfig,{responseModalities:['TEXT']});assert.deepEqual(setup.inputAudioTranscription,{languageCodes:['pt-BR'],mode:'VERBATIM',customVocabulary:['FalaMermo','Kubernetes']});assert.equal(setup.outputAudioTranscription,undefined);assert.equal(setup.systemInstruction,undefined);assert.ok(!JSON.stringify(setup).includes('privada'));
 socket.message(JSON.stringify({setupComplete:{}}));await opening;session.sendAudio(new Uint8Array([0,0]),16000);session.endAudio();assert.deepEqual(JSON.parse(socket.sent[2]),{realtimeInput:{audio:{data:'AAA=',mimeType:'audio/pcm;rate=16000'}}});assert.deepEqual(JSON.parse(socket.sent[3]),{realtimeInput:{activityEnd:{}}});assert.equal(sessions.getTtsDiagnostics().some(s=>s.sessionId===session.id),false);
});
test('VAD manual delimita áudio com activityStart/activityEnd, sem audioStreamEnd',async t=>{
 const {session,instances}=transport(t);session.options={...session.options,mode:'dictation',modelId:config.DEFAULTS.sttModelId,vad:{disabled:true}};t.after(()=>session.close());const opening=session.open(),socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;
 session.sendAudio(new Uint8Array([0,0]));session.sendAudio(new Uint8Array([0,0]));session.endAudio();assert.deepEqual(socket.sent.slice(1).map(w=>Object.keys(JSON.parse(w).realtimeInput)[0]),['activityStart','audio','audio','activityEnd']);assert.equal(socket.sent.some(w=>w.includes('audioStreamEnd')),false);
});
test('Transcribe Live respeita setupComplete e VAD efetivo sem misturar finais',async t=>{
 const {instances,options}=transport(t);
 for(const modelId of config.LIVE_STT_MODELS)for(const vad of [undefined,{disabled:true},{disabled:false}]){
  const session=new sessions.LiveSession({retire(s){s.close();}},{...options,modelId,mode:'dictation',vad}),opening=session.open(),socket=instances.at(-1);assert.throws(()=>session.sendAudio(new Uint8Array([0,0])),/não está pronta/);socket.open();await flush();const setup=JSON.parse(socket.sent[0]).setup;assert.deepEqual(setup.inputAudioTranscription,{languageCodes:['pt-BR'],mode:'VERBATIM'});assert.deepEqual(setup.generationConfig.responseModalities,['TEXT']);socket.message(JSON.stringify({setupComplete:{}}));await opening;
  assert.throws(()=>session.sendAudio(new Uint8Array([0])),/Int16/);assert.throws(()=>session.sendAudio(new Uint8Array([0,0]),48000),/16000/);session.sendAudio(new Uint8Array([0,64]));session.endAudio();const manual=session.options.vad.disabled===true;assert.deepEqual(socket.sent.slice(1).map(w=>Object.keys(JSON.parse(w).realtimeInput)[0]),manual?['activityStart','audio','activityEnd']:['audio','audioStreamEnd']);const snapshot=session.sttSnapshot();assert.equal(snapshot.inputTranscriptionConfigured,true);assert.equal(snapshot.sentBytes,2);assert.equal(snapshot.activityEnds,manual?1:0);assert.equal(snapshot.streamEnds,manual?0:1);session.close();
 }
});
test('diagnóstico STT conta mensagens/VAD/geração sem confundir output com input nem guardar texto',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId});const opening=session.open(),socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;
 const received=[];session.handler=msg=>received.push(msg);socket.message('invalid JSON fixture');socket.message(JSON.stringify({voiceActivity:{type:'ACTIVITY_START'}}));socket.message(JSON.stringify({serverContent:{outputTranscription:{text:'fixture-private-output'},modelTurn:{parts:[{text:'fixture-private-output'}]}}}));socket.message(JSON.stringify({serverContent:{interimInputTranscription:{text:'fixture-private-interim'}}}));socket.message(JSON.stringify({serverContent:{inputTranscription:{text:'fixture-private-input',finished:true},turnComplete:true}}));await flush();session.sendAudio(new Uint8Array([0,64]));
 const snapshot=session.sttSnapshot();assert.equal(snapshot.serverMessages,5);assert.equal(snapshot.voiceActivityEvents,1);assert.equal(snapshot.modelTurnEvents,1);assert.equal(snapshot.outputEvents,1);assert.equal(snapshot.inputEvents,1);assert.equal(snapshot.interimEvents,1);assert.equal(snapshot.inputFinished,true);assert.equal(snapshot.parseErrors,1);assert.equal(snapshot.sentChunks,1);assert.equal(received[0].voiceActivity.type,'ACTIVITY_START');assert.ok(!JSON.stringify(snapshot).includes('private'));session.close();
});
test('Transcribe Live delimita PCM sem silêncio e persiste tipos/tempos após fim sem dados privados',async t=>{
 const diag=require('../live-stt-diagnostics.js'),original=globalThis.LiveSttDiagnostics,packets=[];globalThis.LiveSttDiagnostics={emit:p=>{const safe=diag.sanitize(p);if(safe)packets.push(safe);}};t.after(()=>globalThis.LiveSttDiagnostics=original);
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId,jobId:'00000000-0000-4000-8000-000000000000'}),opening=session.open(),socket=instances[0];socket.open();await flush();assert.equal(JSON.parse(socket.sent[0]).setup.realtimeInputConfig.automaticActivityDetection.disabled,true);socket.message(JSON.stringify({setupComplete:{}}));socket.message(JSON.stringify({sessionResumptionUpdate:{resumable:true,newHandle:'fixture-private-handle'}}));await opening;
 socket.message(JSON.stringify({voiceActivity:{type:'ACTIVITY_START'}}));await flush();session.sendAudio(new Uint8Array([0,64]));session.sendAudio(new Uint8Array([0,192]));session.endAudio();assert.deepEqual(socket.sent.slice(1).map(w=>Object.keys(JSON.parse(w).realtimeInput)[0]),['activityStart','audio','audio','activityEnd']);
 socket.message(JSON.stringify({voiceActivity:{type:'ACTIVITY_END'}}));socket.message(JSON.stringify({serverContent:{inputTranscription:{text:'fixture-private-transcript'},turnComplete:true,waitingForInput:false},usageMetadata:{private:'fixture-private'},private:'fixture-private'}));await flush();const state=session.sttSnapshot();assert.equal(state.voiceStarts,1);assert.equal(state.voiceEnds,1);assert.equal(state.messagesAfterEnd,2);assert.equal(state.setupMessages,1);assert.equal(state.resumptionMessages,1);assert.equal(state.serverContentMessages,1);assert.equal(state.usageMessages,1);assert.equal(state.pcmDurationMs,.125);assert.ok(state.audioEndMs>=state.lastAudioMs);assert.ok(state.firstServerAfterEndMs>=state.audioEndMs);assert.ok(state.sendIntervalMaxMs>=state.sendIntervalMinMs);
 const event=packets.filter(p=>p.stage==='server-message').at(-1);assert.deepEqual(event.serverEventTypes,['serverContent','usageMetadata']);assert.equal(event.afterAudioEnd,true);assert.equal(event.turnComplete,true);assert.ok(!JSON.stringify(packets).includes('private'));session.close();assert.equal(packets.at(-1).stage,'socket-close');assert.equal(packets.at(-1).localClose,true);
});
test('mensagem recebida antes de endAudio, mas parseada depois, não conta como resposta ao fim',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId}),opening=session.open(),socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await opening;session.sendAudio(new Uint8Array([0,64]));socket.message(new Blob([JSON.stringify({voiceActivity:{type:'ACTIVITY_START'}})]));session.endAudio();await flush();assert.equal(session.sttSnapshot().messagesAfterEnd,0);socket.message(JSON.stringify({voiceActivity:{type:'ACTIVITY_END'}}));await flush();assert.equal(session.sttSnapshot().messagesAfterEnd,1);session.close();
});
test('pool separa modelo, voz, instrução e JSON; retire remove sessão',async t=>{
 const {options,instances}=transport(t),manager=new sessions.LiveSessionManager();t.after(()=>manager.closeAll());
 async function acquire(override={}){const pending=manager.acquire({...options,...override}),socket=instances.at(-1);socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));const session=await pending;manager.release(session);return session;}
 const original=await acquire();
 for(const override of [{voiceName:'Puck'},{systemInstruction:'Outra instrução.'},{jsonMode:'override',advancedJson:{setup:{outputAudioTranscription:{}}}}]){const changed=await acquire(override);assert.notEqual(changed,original);assert.deepEqual(JSON.parse(changed.socket.sent[0]),config.buildLiveSessionConfig({...options,...override}));}
 const reused=await manager.acquire({...options,jobId:'pool-next'});assert.equal(reused,original);assert.equal(reused.handler,null);manager.retire(reused);assert.equal(reused.closed,true);assert.equal([...manager.pool.values()].flat().includes(reused),false);
});
test('Extended é rejeitado no transporte TTS antes de abrir socket',async t=>{
 const {session,instances}=transport(t,{modelId:config.DEFAULTS.lensModelId});
 await assert.rejects(session.open(),{httpStatus:400});
 assert.equal(instances.length,0);
});
test('erro durante close de socket ainda conectando não causa recursão',async t=>{
 const {session,instances}=transport(t),opening=session.open(),socket=instances[0];let closes=0;
 socket.close=()=>{closes++;socket.onerror();};
 socket.onerror();
 await assert.rejects(opening,/Falha de rede/);assert.equal(closes,1);assert.equal(session.closed,true);
});
test('offscreen encerra payload rejeitado sem repetir em nove chaves/modelos',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),messages=[],sockets=[];let listener;
 class Socket{
  constructor(){this.readyState=0;sockets.push(this);queueMicrotask(()=>{this.readyState=1;this.onopen();});}
  send(){queueMicrotask(()=>{this.readyState=3;this.onclose({code:1007,reason:'Request contains an invalid argument.'});});}
  close(){this.readyState=3;}
 }
 class AudioContext{
  constructor(){this.state='suspended';this.audioWorklet={async addModule(){}};this.destination={};}
  createGain(){return{gain:{value:1},connect(){return this;}};}
  async resume(){this.state='running';}async close(){this.state='closed';}
 }
 class AudioWorkletNode{constructor(){this.port={postMessage(){}};}connect(node){return node;}}
 const context=vm.createContext({console,performance,structuredClone,WebSocket:Socket,AudioContext,AudioWorkletNode,AbortController,TextDecoder,Blob,atob,btoa,setTimeout,clearTimeout,setInterval(){return 0;},clearInterval(){},chrome:{runtime:{getURL:file=>'chrome-extension://test/'+file,onMessage:{addListener(fn){listener=fn;}},sendMessage(message){messages.push(message);return Promise.resolve({success:true,jobId:message.payload?.jobId??null,eventSeq:message.payload?.eventSeq??null,result:'applied'});}}}});
 for(const file of ['live-config.js','live-session-manager.js','offscreen.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
 const payload={operation:'TTS_LIVE_START',tabId:0,playerId:'p',requestId:'r',jobId:'j',modelId:'gemini-3.8-live',models:['gemini-3.8-live','gemini-3.8-live-extended-thinking'],apiKeys:Array.from({length:9},(_,i)=>'secret-'+i),text:'Teste de áudio.'};
 const started=await new Promise(resolve=>listener({type:'TTS_OFFSCREEN_COMMAND',target:'offscreen',payload},{},resolve));assert.equal(started.success,true);await flush();await flush();
 assert.equal(sockets.length,1);assert.equal(messages.filter(message=>message.payload.event==='ranking').length,1);assert.equal(messages.find(message=>message.payload.event==='ranking').payload.result,'REQUEST');assert.ok(messages.some(message=>message.payload.event==='error'));assert.ok(!JSON.stringify(messages).includes('secret-'));
});

test('marca no recebimento do WebSocket se a primeira fala do bloco já saiu, antes do parse assíncrono',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId}),ready=session.open(),wire=[];
 const socket=instances[0];socket.open();await flush();socket.message(JSON.stringify({setupComplete:{}}));await ready;
 try{
  session.handler=(message,phase)=>{if(message.serverContent)wire.push(phase.afterNewSpeech);};
  session.sendAudio(new Uint8Array(3200),16000,false);
  socket.message(JSON.stringify({serverContent:{inputTranscription:{text:'¿Qué?'}}}));
  session.sendAudio(new Uint8Array([0,16,0,240]),16000,true);
  socket.message(JSON.stringify({serverContent:{inputTranscription:{text:'Quê?'}}}));
  await flush();assert.deepEqual(wire,[false,true]);
 }finally{session.close();}
});

test('FUNCIONAL-10: fila Blob delimita os frames entregues antes do deadline e fixa o PCM de chegada',async t=>{
 const {session,instances}=transport(t,{mode:'dictation',modelId:config.DEFAULTS.sttModelId,vad:{disabled:true}});
 const open=session.open();instances[0].open();await flush();
 instances[0].message(JSON.stringify({setupComplete:{}}));await open;await flush();
 const observed=[];session.handler=(message,wire)=>observed.push([message.serverContent.inputTranscription.text,wire]);
 let decode;
 class DelayedFrame extends Blob{
  text(){return new Promise(resolve=>{decode=resolve;});}
 }
 session.sendAudio(new Uint8Array(3200),16000,true);
 instances[0].message(new DelayedFrame());
 await flush();
 const barrier=session.pendingSttResponses();
 assert.ok(barrier);
 session.sendAudio(new Uint8Array(3200),16000,true);
 session.endAudio();
 instances[0].message(JSON.stringify({serverContent:{inputTranscription:{text:'depois'}}}));
 decode(JSON.stringify({serverContent:{inputTranscription:{text:'antes'}}}));
 await barrier.done;
 assert.equal(barrier.through,2);
 assert.equal(observed[0][0],'antes');
 assert.equal(observed[0][1].audioBytes,3200);
 assert.equal(observed[0][1].afterAudioEnd,false);
 await flush();
 assert.equal(observed[1][1].frameSequence,3);
 assert.equal(observed[1][1].audioBytes,6400);
 assert.equal(observed[1][1].afterAudioEnd,true);
 assert.equal(session.pendingSttResponses(),null);
 session.close();
});
