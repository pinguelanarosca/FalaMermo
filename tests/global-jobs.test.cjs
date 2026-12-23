const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const GlobalJobs=require('../global-jobs.js');
function environment(options={}){
 const data=options.data||{},notifications=[],updates=[],tabs=new Map([[1,{id:1,autoDiscardable:options.previous!==false}],[2,{id:2,autoDiscardable:true}]]);
 let history=options.history||{enabled:true,maxEntries:50,recentItems:[]},clock=100;
 const archived=new Map(),archivedHistory=new Map();
 const taskArchive={putTask:async(task,settings={})=>archived.set(task.jobId,{jobId:task.jobId,task:structuredClone(task),settings:structuredClone(settings)}),getTask:async id=>structuredClone(archived.get(id)),deleteTask:async id=>archived.delete(id),putHistory:async item=>archivedHistory.set(item.id,{id:item.id,jobId:item.jobId,item:structuredClone(item)}),listHistory:async()=>structuredClone([...archivedHistory.values()]),deleteHistory:async id=>archivedHistory.delete(id),clearTasks:async()=>{archived.clear();archivedHistory.clear();}};
 const services={taskArchive,storage:{get:async key=>({[key]:data[key]}),set:async value=>Object.assign(data,structuredClone(value))},getHistory:async()=>structuredClone(history),updateHistory:async fn=>{const result=fn(structuredClone(history));if(result)history=result;},notify:async state=>notifications.push(structuredClone(state)),getTab:async id=>{if(!tabs.has(id))throw Error('closed');return tabs.get(id);},updateTab:async(id,value)=>{updates.push([id,value]);if(!tabs.has(id))throw Error('closed');Object.assign(tabs.get(id),value);},now:()=>clock};
 return{archived,archivedHistory,data,notifications,updates,tabs,services,registry:GlobalJobs.create(services),history:()=>history,setHistory:value=>history=value,tick:ms=>clock+=ms};
}
const origin={tabId:1,frameId:2,documentId:'document-original'};
const job=(jobId,type='STT',extra={})=>({jobId,type,origin,playerId:'same-player',requestId:jobId,...extra});
test('pausa do perfil persiste no reinício sem alterar tarefas ou pausas individuais',async()=>{
 const f=environment();await f.registry.start(job('audio','TTS'));await f.registry.start(job('capture'));
 const before=(await f.registry.get()).jobs;await f.registry.globalSettings({paused:true});
 const reloaded=GlobalJobs.create(f.services),state=await reloaded.get();
 assert.equal(state.playback.paused,true);assert.deepEqual(state.jobs,before);
 assert.equal((await reloaded.globalSettings({volume:.4})).playback.paused,true);
 assert.equal((await reloaded.globalSettings({paused:false})).playback.paused,false);
});
test('registro de ditado abre HUD automaticamente somente como barra compacta',async()=>{
 const {registry}=environment();
 await registry.ui({visible:false,minimized:true});
 await registry.start(job('dictation'),'reserve-stt');
 await registry.start(job('dictation'),'start-stt');
 const state=await registry.get();
 assert.equal(GlobalJobs.forHud(state,1).visible,true);
 assert.equal(GlobalJobs.forHud(state,1).minimized,true);
 assert.equal(state.jobs[0].collapsed,false);
 assert.equal(state.jobs[0].jobId,'dictation');
});
test('conflito de microfone usa título real da origem e mantém fallback sem persistir título',async()=>{
 const e=backgroundEnvironment(),other={tab:{id:2},frameId:0,documentId:'second',url:'https://viewer.invalid/'};let title='ChatGPT',failed=false;const queried=[];
 e.context.chrome.tabs.get=async tabId=>{queried.push(tabId);if(failed)throw Error('Sem acesso');return{id:tabId,title};};
 assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'owner'})).success,true);
 const result=await e.run('STT_CAPTURE_RESERVE',{jobId:'blocked'},other);assert.equal(result.success,false);assert.equal(result.code,'STT_CAPTURE_BUSY');assert.equal(result.otherTab,true);assert.equal(result.error,'O microfone já está em uso na aba “ChatGPT”.');assert.ok(queried.every(id=>id===1));assert.ok(!JSON.stringify(e.sessionData).includes('ChatGPT'));
 for(const missing of [undefined,'', '  ']){title=missing;assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'fallback'},other)).error,'O microfone já está sendo usado por outro ditado.');}
 failed=true;assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'inaccessible'},other)).error,'O microfone já está sendo usado por outro ditado.');
 const state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].jobId,'owner');
});
test('roteador registra clique local sem alterar a apresentação ou comandos de tarefas',async()=>{
 const e=backgroundEnvironment(),other={tab:{id:2},frameId:0,documentId:'peer',url:'https://peer.invalid/'};await e.run('HUD_GLOBAL_GET',{},other);await e.run('STT_CAPTURE_RESERVE',{jobId:'click-owner'});const before=(await e.run('HUD_GLOBAL_GET')).state,peer=(await e.run('HUD_GLOBAL_GET',{},other)).state;
 const routes=e.routes.length;await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',interaction:true,tabId:2});assert.ok(e.sessionData[GlobalJobs.STORAGE_KEY].hudAutomation.manualTabs.includes(1));const after=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(after.visible,before.visible);assert.equal(after.minimized,before.minimized);assert.deepEqual(after.jobs,before.jobs);assert.equal(e.routes.length,routes);assert.equal((await e.run('HUD_GLOBAL_GET',{},other)).state.visible,peer.visible);
});
test('apresentação por aba usa o remetente, sobrevive ao worker e respeita controles manuais globais',async()=>{
 const e=backgroundEnvironment(),other={tab:{id:2},frameId:0,documentId:'viewer',url:'https://viewer.invalid/'};
 await e.run('HUD_GLOBAL_GET',{},e.original);
 await e.run('HUD_GLOBAL_GET',{},other);
 await e.run('HUD_GLOBAL_UI_SET',{visible:false,minimized:true},e.original);
 const local=await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',tabId:2,visible:true,minimized:false},e.original);
 assert.equal(local.state.visible,true);
 assert.equal(local.state.minimized,false);
 assert.equal('tabHud'in local.state,false);
 const observer=await e.run('HUD_GLOBAL_GET',{},other);
 assert.equal(observer.state.visible,false);
 assert.equal(observer.state.minimized,false);
 assert.equal(e.sent.findLast(item=>item.tabId===2&&item.message.type==='HUD_GLOBAL_STATE').message.state.visible,false);
 const restarted=backgroundEnvironment(e);
 assert.equal((await restarted.run('HUD_GLOBAL_GET',{},e.original)).state.visible,true);
 const minimized=await restarted.run('HUD_GLOBAL_UI_SET',{minimized:true},other);
 assert.equal(minimized.state.minimized,true);
 const originState=(await restarted.run('HUD_GLOBAL_GET',{},e.original)).state;
 assert.equal(originState.visible,true);
 assert.equal(originState.minimized,false);
 await restarted.router.originLost({tabId:e.original.tab.id,tabClosed:true,captureGone:true});
 assert.equal((await restarted.run('HUD_GLOBAL_GET',{},e.original)).state.visible,false);
});
test('intenção do raio exige remetente de aba e ignora identidade de outra janela no payload',async()=>{
 const e=backgroundEnvironment(),other={tab:{id:2,windowId:22},frameId:0,documentId:'second-window',url:'https://viewer.invalid/'};
 await e.run('HUD_GLOBAL_GET',{},e.original);await e.run('HUD_GLOBAL_GET',{},other);
 await e.run('HUD_GLOBAL_UI_SET',{visible:true,minimized:false},e.original);await e.run('HUD_GLOBAL_UI_SET',{visible:true,minimized:false},other);
 const result=await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',toggleMinimized:true,tabId:1,windowId:11,documentId:e.original.documentId},other);
 assert.equal(result.success,true);assert.equal(result.state.minimized,true);assert.equal((await e.run('HUD_GLOBAL_GET',{},e.original)).state.minimized,false);
 const rejected=await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',toggleMinimized:true,tabId:2},{url:'chrome-extension://test/popup.html'});assert.equal(rejected.success,false);assert.equal((await e.run('HUD_GLOBAL_GET',{},e.original)).state.minimized,false);
 await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',toggleMinimized:true},other);assert.equal((await e.run('HUD_GLOBAL_GET',{},other)).state.minimized,false);
});
test('rascunhos, tarefa ativa e expansão recuperam no worker; edição concorrente não sobrescreve',async()=>{
 const e=environment(),r=e.registry;await r.draft({jobId:'manual-a',agentId:'custom',origin:{}});await r.edit({jobId:'manual-a',text:'Texto escrito e colado.',expectedText:''});await r.draft({jobId:'manual-b',agentId:'narrator',origin:{}});await r.ui({activeTaskId:'manual-a'});await r.collapse({jobId:'manual-a',collapsed:true});await r.historyChanged(e.history());
 const restarted=GlobalJobs.create(e.services);assert.deepEqual(await restarted.get(),await r.get());await restarted.reconcile([]);const state=await restarted.get();assert.equal(state.activeTaskId,'manual-a');assert.equal(state.jobs.find(j=>j.jobId==='manual-a').collapsed,true);assert.equal(state.jobs.find(j=>j.jobId==='manual-a').agentId,'custom');assert.equal(state.jobs.find(j=>j.jobId==='manual-a').status,'ready');
 await assert.rejects(restarted.edit({jobId:'manual-a',text:'Perda concorrente',expectedText:''}),/outro painel/);assert.equal((await restarted.get()).jobs.find(j=>j.jobId==='manual-a').text,'Texto escrito e colado.');
});
test('relógio empatado ordena por createdAt e não descarta rascunhos não salvos',async()=>{
 const e=environment({history:{enabled:true,maxEntries:1,recentItems:[]}}),r=e.registry;await r.draft({jobId:'old',origin:{}});await r.draft({jobId:'new',origin:{}});const state=await r.get();assert.equal(state.activeTaskId,'new');assert.deepEqual(state.jobs.map(j=>j.jobId),['new','old']);
});
test('replay usa mesmo job e request novo; eventos e snapshots anteriores não vencem',async()=>{
 const r=environment().registry;await r.draft({jobId:'manual',agentId:'custom',origin:{}});await r.edit({jobId:'manual',text:'Texto.'});await r.preparePlayback({jobId:'manual',requestId:'first'});await assert.rejects(r.preparePlayback({jobId:'manual',requestId:'duplicate'}),/pronta/);await assert.rejects(r.edit({jobId:'manual',text:'Edição durante áudio.'}),/Pare/);await r.event({jobId:'manual',requestId:'first',event:'ended',eventSeq:8});await r.preparePlayback({jobId:'manual',requestId:'second'});await r.event({jobId:'manual',requestId:'first',event:'error',eventSeq:99,error:'velho'});assert.equal((await r.get()).jobs[0].status,'connecting');assert.equal((await r.get()).jobs[0].text,'Texto.');await r.event({jobId:'manual',requestId:'second',event:'play',eventSeq:1});assert.equal((await r.get()).jobs[0].status,'playing');await r.reconcile([{jobId:'manual',requestId:'first',status:'completed',eventSeq:100,text:'velho'}]);assert.equal((await r.get()).jobs[0].status,'error');assert.equal((await r.get()).jobs[0].text,'Texto.');
});
test('registro global mantém jobs simultâneos e controles/estado individuais, deduplicando eventos',async()=>{
 const e=environment(),r=e.registry;
 await Promise.all([r.start(job('s1')),r.start(job('s2')),r.start(job('t1','TTS',{text:'narração pública'})),r.start(job('t2','TTS',{text:'segunda narração'}))]);
 await r.event({jobId:'s1',event:'stt-segment',text:'Olá',eventSeq:1});
 await r.event({jobId:'s1',event:'stt-segment',text:'Olá',eventSeq:1});
 await r.event({jobId:'s2',event:'stt-partial',text:'Provisório',eventSeq:1});
 await r.event({jobId:'t1',event:'play',eventSeq:1,status:{volume:.7}});
 await r.stopped('t2');
 const state=await r.get();assert.equal(state.jobs.length,4);assert.equal(state.jobs.find(j=>j.jobId==='s1').text,'Olá');assert.equal(state.jobs.find(j=>j.jobId==='s2').partialText,'Provisório');assert.equal(state.jobs.find(j=>j.jobId==='t1').status,'playing');assert.equal(state.jobs.find(j=>j.jobId==='t2').status,'cancelled');assert.equal(state.jobs.find(j=>j.jobId==='t1').controls.stop,true);
 assert.ok(e.notifications.every((value,i,array)=>i===0||value.revision>array[i-1].revision));
});
test('origem imutável rejeita outra aba/frame/documento; final aguarda confirmação e histórico é único',async()=>{
 const e=environment(),r=e.registry;await r.start(job('s1'));
 for(const sender of [{...origin,tabId:2},{...origin,frameId:0},{...origin,documentId:'new-document'}]){
  await assert.rejects(r.capture({jobId:'s1',status:'recording'},sender),/documento/);
  await assert.rejects(r.insertion({jobId:'s1',inserted:true},sender),/documento/);
 }
 await r.capture({jobId:'s1',status:'recording',microphoneReleased:false,capturedBytes:96000,apiKey:'secret',audioBase64:'secret'},origin);
 await r.event({jobId:'s1',event:'stt-final',text:'Texto sintético final',eventSeq:8});assert.equal((await r.get()).jobs[0].status,'inserting');
 await r.insertion({jobId:'s1',inserted:false,reason:'TARGET_REMOVED'},origin);
 await r.event({jobId:'s1',event:'stt-final',text:'Duplicação tardia',eventSeq:9});
 await r.insertion({jobId:'s1',inserted:false,reason:'TARGET_REMOVED'},origin);
 assert.equal(e.history().recentItems.length,1);assert.equal(e.history().recentItems[0].text,'Texto sintético final');assert.equal((await r.get()).jobs[0].origin.documentId,origin.documentId);
 assert.ok(!JSON.stringify(e.data).includes('secret'));
});
test('navegação/fechamento não cancela TTS e conserva STT final/parcial sem redirecionar inserção',async()=>{
 const e=environment(),r=e.registry;await r.start(job('s1'));await r.start(job('t1','TTS',{text:'narração'}));await r.event({jobId:'s1',event:'stt-partial',text:'texto provisório',eventSeq:1});
 const affected=await r.originLost({tabId:1});assert.equal(affected.length,1);assert.equal(affected[0].jobId,'s1');
 await r.event({jobId:'s1',event:'stt-final',text:'texto final recuperável',eventSeq:2});
 const state=await r.get();assert.equal(state.jobs.find(j=>j.jobId==='t1').status,'connecting');const s=state.jobs.find(j=>j.jobId==='s1');assert.equal(s.status,'error');assert.deepEqual(s.insertion,{inserted:false,reason:'ORIGIN_LOST'});assert.equal(e.history().recentItems[0].text,s.text);
});
test('proteção contra descarte usa refcount por jobs, restaura valor prévio e limpa órfãos no restart',async()=>{
 for(const previous of [true,false]){const e=environment({previous}),r=e.registry;await r.start(job('s1'));await r.start(job('s2'));assert.equal(e.updates.length,1);assert.equal(e.tabs.get(1).autoDiscardable,false);await r.event({jobId:'s1',event:'stt-error',error:'erro público',eventSeq:1});assert.equal(e.updates.length,1);await r.event({jobId:'s2',event:'stt-error',error:'erro público',eventSeq:1});assert.equal(e.tabs.get(1).autoDiscardable,previous);}
 const e=environment();await e.registry.start(job('orphan'));const recovered=GlobalJobs.create(e.services);await recovered.reconcile([]);assert.equal(e.tabs.get(1).autoDiscardable,true);assert.equal((await recovered.get()).jobs[0].status,'error');
});
test('reinício recupera snapshots/versionamento e reconcilia eventos perdidos com histórico limitado',async()=>{
 const e=environment({history:{enabled:true,maxEntries:2,recentItems:[]}}),r=e.registry;await r.start(job('s1'));await r.start(job('t1','TTS',{text:'narração'}));await r.ui({visible:true,minimized:true});const first=await r.get();
 const restarted=GlobalJobs.create(e.services);assert.deepEqual(await restarted.get(),first);
 await restarted.reconcile([{jobId:'s1',status:'completed',text:'resultado do servidor',eventSeq:5},{jobId:'t1',status:'playing',eventSeq:2,progress:{currentTime:2}}]);assert.equal((await restarted.get()).jobs.find(j=>j.jobId==='s1').status,'inserting');await restarted.insertion({jobId:'s1',inserted:true},origin);await restarted.event({jobId:'t1',event:'ended',eventSeq:3});
 for(const name of ['t2','t3']){e.tick(1);await restarted.start(job(name,'TTS',{text:name}));await restarted.event({jobId:name,event:'ended',eventSeq:1});}
 assert.equal(e.history().recentItems.length,2);assert.equal((await restarted.get()).jobs.length,2);assert.equal(GlobalJobs.forHud(await restarted.get(),1).minimized,true);
 await restarted.historyChanged({...e.history(),recentItems:[]});assert.equal((await restarted.get()).jobs.length,2);await restarted.clearHistory();assert.equal((await restarted.get()).jobs.length,0);
});
test('histórico desabilitado não persiste transcrições; erro preserva apenas texto recebido/incompleto',async()=>{
 const e=environment({history:{enabled:false,maxEntries:2,recentItems:[]}}),r=e.registry;await r.start(job('s1'));await r.event({jobId:'s1',event:'stt-partial',text:'parcial real',eventSeq:1});await r.event({jobId:'s1',event:'stt-error',error:'timeout público',eventSeq:2});assert.equal(e.history().recentItems.length,0);assert.equal((await r.get()).jobs[0].incomplete,true);assert.equal((await r.get()).jobs[0].partialText,'parcial real');
 await r.historyChanged(e.history());assert.equal((await r.get()).jobs.length,1);await r.clearHistory();assert.equal((await r.get()).jobs.length,0);
});
test('limpeza serializada não ressuscita resultados antigos por eventos atrasados e preserva jobs ativos',async()=>{
 const e=environment(),r=e.registry;await r.start(job('old','TTS',{text:'resultado anterior'}));await r.event({jobId:'old',event:'ended',eventSeq:2});await r.start(job('active'));
 await Promise.all([r.clearHistory(),r.event({jobId:'old',event:'ended',eventSeq:3})]);assert.equal(e.history().recentItems.length,0);assert.deepEqual((await r.get()).jobs.map(j=>j.jobId),['active']);await r.event({jobId:'active',event:'stt-final',text:'nova conclusão',eventSeq:1});await r.insertion({jobId:'active',inserted:true},origin);assert.equal(e.history().recentItems.length,1);assert.equal(e.history().recentItems[0].text,'nova conclusão');
});
test('evento de histórico atrasado lê valor atual dentro da fila e não apaga uma conclusão mais nova',async()=>{
 const e=environment(),r=e.registry;await r.start(job('new','TTS',{text:'resultado novo'}));let resolve;const gate=new Promise(done=>resolve=done);const updating=r.event({jobId:'new',event:'ended',eventSeq:1});const changed=r.historyChanged(async()=>{await gate;return e.history();});await updating;resolve();await changed;assert.equal((await r.get()).jobs[0].jobId,'new');assert.equal(e.history().recentItems[0].jobId,'new');
});

function backgroundEnvironment(options={}){
 const runtimeState=options.runtimeState||{paused:false};const routes=[],sent=[],sessionData=options.sessionData||{},runtimeJobs=options.runtimeJobs||new Map();let history=options.history||{enabled:true,maxEntries:50,recentItems:[]},offscreenCloses=0;
 const context=vm.createContext({structuredClone,AbortController,console,setTimeout,clearTimeout,chrome:{offscreen:{closeDocument:async()=>{offscreenCloses++;}},runtime:{getURL:name=>'chrome-extension://test/'+name,sendMessage:async message=>{sent.push(message);return{success:true};}},storage:{session:{get:async key=>({[key]:sessionData[key]}),set:async value=>Object.assign(sessionData,value)}},tabs:{sendMessage:async(tabId,message,sendOptions)=>{sent.push({tabId,message,options:sendOptions});if(message.type==='STT_GLOBAL_CANCEL'&&options.cancelReply)return options.cancelReply(message.payload.jobId);if(message.type==='STT_GLOBAL_STATUS')return options.originStatus||{success:true,found:true,status:'waiting'};return{success:true};}}}});
 vm.runInContext(require('./load-background.cjs')(require.resolve('../background.js')).replace('__require("extension/src/background/index.ts");','globalThis.modules=__modules;'),context);
 const cache={},overrides={
  'extension/src/services/storage/chromeStorageAdapter.ts':{chromeStorage:{get:async key=>key==='history'?history:{},getMany:async()=>({api:{apiKeys:['fixture-key']},agents:{customAgents:[]},models:{sttModelId:'gemini-3.8-live'},audio:{}}),update:async(key,fn)=>{if(key==='history'){const value=await fn(history);if(value)history=value;}}}},
  'extension/src/services/backgroundPlayback.ts':{hasDocument:async()=>runtimeJobs.size>0,stopAll:options.stopAll?async(...args)=>{routes.push({operation:'STOP_ALL_OPERATIONS'});return options.stopAll(...args);}:undefined,send:async payload=>{routes.push(payload);if(payload.operation==='GLOBAL_PLAYBACK_PAUSE'){
    runtimeState.paused=payload.paused;
    for(const runtime of runtimeJobs.values()){
     if(runtime.type!=='TTS')continue;
     if(payload.paused&&['playing','connecting'].includes(runtime.status))runtime.globalHeld=true;
     if(!runtime.globalHeld)continue;
     runtime.status=payload.paused?'paused':'playing';runtime.eventSeq=(runtime.eventSeq||0)+1;
     runtime.progress={...runtime.progress,paused:payload.paused,contextState:payload.paused?'suspended':'running',workletPaused:payload.paused,outputMuted:payload.paused};
     if(!payload.paused)runtime.globalHeld=false;
    }
    return{success:true,playback:{paused:runtimeState.paused}};
   }if(payload.operation==='GLOBAL_JOBS_SNAPSHOT')return options.snapshotReply?options.snapshotReply():{success:true,playback:{paused:runtimeState.paused},jobs:[...runtimeJobs.values()]};if(options.controlReply&&['PAUSE','RESUME','SEEK_PCM'].includes(payload.operation))return options.controlReply(payload);if(['PAUSE','RESUME','SEEK_PCM'].includes(payload.operation)){const runtime=runtimeJobs.get(payload.jobId),paused=payload.operation==='PAUSE'||payload.operation==='SEEK_PCM'&&runtime.paused===true;runtime.paused=paused;runtime.globalHeld=false;runtime.status=paused?'paused':'playing';runtime.eventSeq=11+(runtime.controlSeq||0);runtime.controlSeq=(runtime.controlSeq||0)+1;return{success:true,operation:payload.operation,eventSeq:10+runtime.controlSeq,status:{jobId:payload.jobId,playerId:payload.playerId,requestId:payload.requestId,controlSeq:runtime.controlSeq,paused,contextState:paused?'suspended':'running',workletPaused:paused,outputMuted:paused,currentTime:10,duration:30,availableStart:0,availableEnd:30}};}return{success:true};},handlePlaybackCommand:async(payload,sender)=>{routes.push(payload);if(payload.operation.endsWith('_START'))runtimeJobs.set(payload.jobId,{jobId:payload.jobId,requestId:payload.requestId,type:payload.operation.startsWith('STT')?'STT':'TTS',status:payload.operation.startsWith('STT')?'recording':'connecting',origin:{tabId:sender.tab?.id||0,frameId:sender.frameId||0,documentId:sender.documentId}});return{success:true};}},
  'extension/src/services/diagnosticLogger.ts':{logDiagnostic:async()=>{}},
 };
 function load(name){if(overrides[name])return overrides[name];if(cache[name])return cache[name].exports;const m=cache[name]={exports:{}};context.modules[name](m,m.exports,load);return m.exports;}
 const router=load('extension/src/background/messageRouter.ts'),original={tab:{id:1},frameId:2,documentId:'doc-original',url:'https://example.invalid/'};
 return{context,routes,sent,router,original,sessionData,runtimeJobs,runtimeState,history:()=>history,offscreenCloses:()=>offscreenCloses,run:async(type,payload,sender=original)=>{const result=await router.handleExtensionMessage({type,payload},sender);if(type==='LIVE_OFFSCREEN_EVENT'&&runtimeJobs.has(payload.jobId)&&!result?.duplicate){const raw=runtimeJobs.get(payload.jobId);if(['play','pause','ended'].includes(payload.event)){raw.status={play:'playing',pause:'paused',ended:'completed'}[payload.event];raw.eventSeq=payload.eventSeq;}}return result;}};
}
test('STT realtime suspende transformação efetiva sem apagar preferência ou instrução do agente',async()=>{
 const e=backgroundEnvironment(),agent={metadata:{id:'custom-stt',isBuiltIn:false},instructions:{sttFormattingInstruction:'Formate o texto público.'},live:{stt:{transform:true,preferredModel:'gemini-3.8-live'}}},before=JSON.stringify(agent),sender={url:'chrome-extension://test/options.html'};
 for(const realtime of [true,false]){const jobId='transform-'+realtime;assert.equal((await e.run('STT_LIVE_START',{jobId,previewAgent:agent,realtime,chunked:true},sender)).success,true);const payload=e.routes.filter(p=>p.operation==='STT_LIVE_START').at(-1);assert.equal(payload.transformInstruction,realtime?null:agent.instructions.sttFormattingInstruction);await e.run('HUD_CAPTURE_STATE',{jobId,microphoneReleased:true},sender);await e.run('STT_LIVE_CANCEL',{jobId},sender);assert.equal(JSON.stringify(agent),before);}
});
test('PCM sem transcrição marca apenas o evento encaminhado para a tarefa STT',async()=>{
 const emit=async errorCode=>{
  const e=backgroundEnvironment(),jobId=errorCode?'pcm-specific':'generic-stt';
  assert.equal((await e.run('STT_LIVE_START',{jobId})).success,true);
  await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'stt-error',error:'PCM enviado ao Gemini sem transcrição conclusiva.',...(errorCode?{errorCode}:{}),eventSeq:1},{url:'chrome-extension://test/offscreen.html'});
  const routed=e.sent.find(item=>item.message?.type==='STT_LIVE_EVENT')?.message.payload;
  const job=(await e.run('HUD_GLOBAL_GET')).state.jobs.find(item=>item.jobId===jobId);
  return{routed,job};
 };
 const pcm=await emit('PCM_NO_TRANSCRIPTION');
 assert.equal(pcm.routed.taskCardHandled,true);
 assert.equal(pcm.routed.errorCode,'PCM_NO_TRANSCRIPTION');
 assert.equal(pcm.job.error,'PCM enviado ao Gemini sem transcrição conclusiva.');
 const other=await emit(undefined);
 assert.equal(other.routed.taskCardHandled,undefined);
 assert.equal(other.job.error,'PCM enviado ao Gemini sem transcrição conclusiva.');
});
test('background sincroniza viewers distintos e controles globais só param o job escolhido na origem',async()=>{
 const e=backgroundEnvironment();await e.run('HUD_GLOBAL_GET',{},e.original);await e.run('HUD_GLOBAL_GET',{},{tab:{id:2},frameId:0,documentId:'viewer',url:'https://viewer.invalid/'});
 await e.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});assert.equal((await e.run('STT_LIVE_START',{jobId:'s2',agentId:'narrator'})).success,false);await e.run('TTS_REQUEST',{text:'Narração de teste',agentId:'narrator'});
 const state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.length,2);assert.ok(e.sent.some(item=>item.tabId===2&&item.message?.type==='HUD_GLOBAL_STATE'));
 const before=e.sent.length;await e.run('HUD_GLOBAL_COMMAND',{jobId:'s1',action:'stop'},{url:'chrome-extension://test/popup.html'});const command=e.sent.slice(before).find(item=>item.message?.type==='STT_GLOBAL_STOP');assert.equal(command.tabId,1);assert.equal(command.options.documentId,'doc-original');assert.equal(command.message.payload.jobId,'s1');assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs.find(j=>j.jobId==='s2'),undefined);
 assert.equal((await e.run('STT_LIVE_AUDIO',{jobId:'s2',audioBase64:'no-private-audio'},{tab:{id:2},frameId:2,documentId:'viewer',url:'https://viewer.invalid/'})).success,false);
});
test('background cria manual e X só oculta a tarefa sem parar sua reprodução',async()=>{
 const e=backgroundEnvironment(),sender={url:'chrome-extension://test/popup.html'};const created=await e.run('HUD_GLOBAL_CREATE',{},sender);assert.equal(created.success,true);const jobId=created.state.activeTaskId;assert.equal(created.state.jobs[0].manual,true);assert.equal(e.routes.length,0);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'edit',text:'Texto público manual.',expectedText:''},sender);
 const played=await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'play'},sender);assert.equal(played.success,true);const start=e.routes.find(p=>p.operation==='TTS_LIVE_START');assert.equal(start.jobId,jobId);assert.equal(start.text,'Texto público manual.');assert.equal(start.agentId,created.state.jobs[0].agentId);
 const duplicate=await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'play'},sender);assert.equal(duplicate.success,true);assert.equal(e.routes.filter(p=>p.operation==='TTS_LIVE_START').length,1);
 await e.run('TTS_REQUEST',{text:'Outra narração.'});await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'pause'},sender);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'resume'},sender);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'set',volume:.25,playbackRate:1.5},sender);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'remove'},sender);
 assert.deepEqual(e.routes.filter(p=>['PAUSE','RESUME','SET','STOP'].includes(p.operation)).map(p=>[p.operation,p.jobId]),[['PAUSE',jobId],['RESUME',jobId],['SET',jobId]]);
 const state=(await e.run('HUD_GLOBAL_GET',{},sender)).state;assert.equal(state.jobs.length,2);assert.equal(state.jobs.find(j=>j.jobId===jobId).hidden,true);assert.ok(state.jobs.some(j=>j.text==='Outra narração.'));assert.equal((await e.run('LIVE_OFFSCREEN_EVENT',{jobId,requestId:start.requestId,event:'ended',eventSeq:200},{url:'chrome-extension://test/offscreen.html'})).success,true);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs.find(j=>j.jobId===jobId).status,'completed');
});

test('menu de contexto oferece somente Narrar seleção diretamente',async()=>{
 const created=[],sent=[];let click,installed,startup;const context=vm.createContext({console,chrome:{contextMenus:{removeAll:fn=>{created.length=0;fn();},create:value=>created.push(value),onClicked:{addListener:fn=>click=fn}},runtime:{onInstalled:{addListener:fn=>installed=fn},onStartup:{addListener:fn=>startup=fn}}}});
 vm.runInContext(require('./load-background.cjs')(require.resolve('../background.js')).replace('__require("extension/src/background/index.ts");','globalThis.modules=__modules;'),context);const m={exports:{}};context.modules['extension/src/background/contextMenuHandler.ts'](m,m.exports,()=>({sendTabMessageSafe:async(...args)=>sent.push(args)}));m.exports.setupContextMenus();
 const expected=[{id:'read_selection_menu',title:'Narrar seleção',contexts:['selection']}];assert.deepEqual(JSON.parse(JSON.stringify(created)),expected);installed();startup();assert.deepEqual(JSON.parse(JSON.stringify(created)),expected,'reinicializações não empilham nem agrupam opções');
 await click({menuItemId:'read_selection_menu',selectionText:'Texto original para narrar.'},{id:7,url:'https://example.test'});assert.equal(sent.length,1);assert.equal(sent[0][2].type,'CMD_READ_SELECTION');assert.equal(sent[0][2].payload.text,'Texto original para narrar.');assert.equal(sent[0][2].payload.agentId,undefined);assert.equal(created[0].parentId,undefined);
 await click({menuItemId:'translate_selection_menu',selectionText:'Hello world.'},{id:7,url:'https://example.test'});await click({menuItemId:'interpret_selection_menu',selectionText:'Texto para interpretar.'},{id:7,url:'https://example.test'});assert.equal(sent.length,1,'IDs antigos não executam ações');
 const manifest=JSON.parse(fs.readFileSync(require.resolve('../manifest.json'),'utf8'));assert.ok(manifest.commands.read_selection);assert.ok(manifest.commands.start_dictation);assert.ok(manifest.commands.toggle_hud);const source=fs.readFileSync(require.resolve('../content.js'),'utf8');assert.match(source,/cachedShortcuts\.lens/);assert.match(source,/cachedShortcuts\.startDictation/);
});

test('comando configurável de tradução usa seleção e agente atuais, na aba fornecida ou ativa',async()=>{
 const sent=[],queried=[];let command;
 const context=vm.createContext({console,chrome:{runtime:{onMessage:{addListener(){}}},commands:{onCommand:{addListener:fn=>command=fn}},tabs:{query:async query=>{queried.push(query);return[{id:9,url:'https://active.test'}];}}}});
 vm.runInContext(require('./load-background.cjs')(require.resolve('../background.js')).replace('__require("extension/src/background/index.ts");','globalThis.modules=__modules;'),context);
 const m={exports:{}};context.modules['extension/src/background/commandHandler.ts'](m,m.exports,()=>({sendTabMessageSafe:async(...args)=>sent.push(args)}));m.exports.registerCommandHandlers();
 await command('translate_selection',{id:7,url:'https://provided.test'});assert.equal(queried.length,0);assert.deepEqual(JSON.parse(JSON.stringify(sent[0])),[7,'https://provided.test',{type:'CMD_TRANSLATE_SELECTION'}]);
 await command('translate_selection');assert.equal(queried.length,1);assert.deepEqual(JSON.parse(JSON.stringify(sent[1])),[9,'https://active.test',{type:'CMD_TRANSLATE_SELECTION'}]);
 await command('read_selection',{id:7,url:'https://provided.test'});assert.equal(sent[2][2].type,'CMD_READ_SELECTION');
 const manifest=JSON.parse(fs.readFileSync(require.resolve('../manifest.json'),'utf8'));assert.equal(manifest.commands.translate_selection.suggested_key.default,'Alt+Shift+Y');assert.equal(manifest.commands.translate_selection.description,'Traduzir seleção para PT-BR e narrar');
});
test('X no STT apenas oculta cartão: gravação, origem e inserção permanecem intactas',async()=>{
 const e=backgroundEnvironment();await e.run('STT_LIVE_START',{jobId:'remove-stt'});const before=e.sent.length;assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId:'remove-stt',action:'remove'},{url:'chrome-extension://test/popup.html'})).success,true);
 const sent=e.sent.slice(before);assert.ok(!sent.some(p=>p.message?.type==='STT_LIVE_EVENT'||p.message?.type==='STT_GLOBAL_STOP'));assert.ok(!e.routes.some(p=>p.operation==='STT_LIVE_CANCEL'));const state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.length,1);assert.equal(state.jobs.find(j=>j.jobId==='remove-stt').hidden,true);assert.equal(state.jobs.find(j=>j.jobId==='remove-stt').status,'connecting');
});
test('background navegação/fechamento finaliza somente STT da origem e nunca manda STOP_TAB/TTS stop',async()=>{
 const e=backgroundEnvironment();await e.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});await e.run('TTS_REQUEST',{text:'Texto sintético',agentId:'narrator'});await e.router.originLost({tabId:1});
 assert.ok(e.routes.some(command=>command.operation==='STT_ORIGIN_LOST'&&command.jobId==='s1'));assert.ok(!e.routes.some(command=>['STOP','STOP_TAB','STT_LIVE_CANCEL'].includes(command.operation)));
 const state=(await e.run('HUD_GLOBAL_GET',{}, {url:'chrome-extension://test/options.html'})).state;assert.equal(state.jobs.length,2);assert.equal(state.jobs.find(j=>j.type==='TTS').status,'connecting');
});
test('background acorda por evento, recupera viewers/versão e ACK só após snapshot persistido',async()=>{
 const old=backgroundEnvironment();await old.run('HUD_GLOBAL_GET',{},old.original);await old.run('HUD_GLOBAL_GET',{},{tab:{id:2},frameId:0,documentId:'viewer',url:'https://viewer.invalid/'});await old.run('TTS_REQUEST',{text:'texto sintético',agentId:'narrator'});const before=(await old.run('HUD_GLOBAL_GET')).state;
 const jobId=before.jobs[0].jobId;Object.assign(old.runtimeJobs.get(jobId),{status:'playing',eventSeq:8,text:'texto sintético'});
 const current=backgroundEnvironment(old);await current.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:9,operation:'TTS_LIVE_START',tabId:1,frameId:2},{url:'chrome-extension://test/offscreen.html'});
 const state=(await current.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.length,1);assert.ok(state.revision>before.revision);assert.ok(current.sent.some(item=>item.tabId===2&&item.message?.type==='HUD_GLOBAL_STATE'));assert.equal(current.routes.find(command=>command.operation==='GLOBAL_JOBS_ACK').sequences[jobId].eventSeq,8);assert.ok(current.sessionData[GlobalJobs.STORAGE_KEY].jobs[0].eventSeq>=9);
});
test('background recupera confirmação perdida de inserção sem inserir novamente nem duplicar histórico',async()=>{
 const old=backgroundEnvironment();await old.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});Object.assign(old.runtimeJobs.get('s1'),{status:'inserting',text:'frase pública',eventSeq:7});
 const current=backgroundEnvironment({...old,originStatus:{success:true,found:true,status:'completed',inserted:true,reason:'CONFIRMED'}});const state=(await current.run('HUD_GLOBAL_GET')).state;
 assert.equal(state.jobs[0].status,'completed');assert.equal(state.jobs[0].insertion.inserted,true);assert.equal(current.sent.some(item=>item.message?.type==='STT_LIVE_EVENT'),false);assert.equal(current.history().recentItems.length,1);
 const sent=current.sent.length;const reply=await current.run('LIVE_OFFSCREEN_EVENT',{jobId:'s1',event:'stt-final',eventSeq:7,text:'frase pública'},{url:'chrome-extension://test/offscreen.html'});assert.equal(reply.duplicate,true);assert.equal(current.sent.length,sent);assert.equal(current.history().recentItems.length,1);
});
test('background recupera ACK de inserção falha/cancelamento sem reprocessar texto final',async()=>{
 for(const status of ['insertion-failed','cancelled']){const old=backgroundEnvironment();await old.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});Object.assign(old.runtimeJobs.get('s1'),{status:'inserting',text:'texto recuperável',eventSeq:7});const current=backgroundEnvironment({...old,originStatus:{success:true,found:true,status,inserted:false,reason:'TARGET_REMOVED'}});const state=(await current.run('HUD_GLOBAL_GET')).state;
  assert.equal(state.jobs[0].status,status==='cancelled'?'cancelled':'error');assert.equal(state.jobs[0].text,'texto recuperável');assert.equal(current.sent.some(item=>item.message?.type==='STT_LIVE_EVENT'),false);assert.equal(current.history().recentItems.length,1);
 }
});
test('consulta remove resultados expirados e late event não ressuscita jobs removidos',async()=>{
 const e=environment(),r=e.registry;await r.start(job('t1','TTS',{text:'resultado'}));await r.event({jobId:'t1',event:'ended',eventSeq:1});e.tick(366*86400000);await r.draft({jobId:'new'});assert.deepEqual((await r.get()).jobs.map(j=>j.jobId),['new']);await r.event({jobId:'t1',event:'play',eventSeq:2});assert.equal((await r.get()).jobs.length,1);
});
test('orçamento de sessão remove somente resultados antigos, rejeita novo excesso e não trunca ativos',async()=>{
 const e=environment(),r=e.registry,content='a'.repeat(2200000);await r.start(job('t1','TTS',{text:content}));assert.equal((await r.get()).jobs[0].text.length,content.length);
 await assert.rejects(r.start(job('t2','TTS',{text:content})),/não há tarefa concluída/i);assert.equal((await r.get()).jobs.length,1);assert.equal((await r.get()).jobs[0].text,content);
 await r.event({jobId:'t1',event:'ended',eventSeq:1});await r.start(job('t2','TTS',{text:content}));const state=await r.get();assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].jobId,'t2');assert.equal(state.jobs[0].text,content);assert.equal(e.history().recentItems[0].text,content);assert.ok(Buffer.byteLength(JSON.stringify(e.data[GlobalJobs.STORAGE_KEY]))<=GlobalJobs.SESSION_BUDGET);
});
test('falha de histórico não impede persistir/confirmar final e mantém texto copiável',async()=>{
 const e=environment(),warnings=[],r=GlobalJobs.create({...e.services,updateHistory:async()=>{throw Error('quota failure with private details');},warn:message=>warnings.push(message)});await r.start(job('s1'));await r.event({jobId:'s1',event:'stt-final',text:'texto público final',eventSeq:2});await r.insertion({jobId:'s1',inserted:false,reason:'TARGET_REMOVED'},origin);const state=await r.get();assert.equal(state.jobs[0].status,'error');assert.equal(state.jobs[0].historyStatus,'failed');assert.equal(state.jobs[0].text,'texto público final');assert.equal(state.jobs[0].controls.copy,true);assert.equal(e.data[GlobalJobs.STORAGE_KEY].jobs[0].historyStatus,'failed');assert.ok(warnings.length);assert.ok(!warnings.join(' ').includes('private'));assert.equal((await r.event({jobId:'s1',event:'stt-final',text:'late',eventSeq:2})).changed,false);
});
test('Parar aguardando Gemini cancela somente job escolhido e conserva parcial; flush não é interrompido',async()=>{
 const e=backgroundEnvironment();await e.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});await e.run('LIVE_OFFSCREEN_EVENT',{jobId:'s1',event:'stt-partial',text:'parcial recebido',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});await e.run('HUD_CAPTURE_STATE',{jobId:'s1',status:'waiting',microphoneReleased:true});await e.run('HUD_GLOBAL_COMMAND',{jobId:'s1',action:'stop'},{url:'chrome-extension://test/popup.html'});
 assert.ok(e.routes.some(command=>command.operation==='STT_LIVE_CANCEL'&&command.jobId==='s1'));assert.ok(!e.routes.some(command=>command.operation==='STT_LIVE_CANCEL'&&command.jobId==='s2'));let state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.find(j=>j.jobId==='s1').status,'cancelled');assert.equal(state.jobs.find(j=>j.jobId==='s1').partialText,'parcial recebido');assert.equal(e.history().recentItems[0].incomplete,true);
 assert.equal((await e.run('STT_LIVE_START',{jobId:'s2',agentId:'narrator'})).success,true);await e.run('HUD_CAPTURE_STATE',{jobId:'s2',status:'flushing'});state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.find(j=>j.jobId==='s2').controls.stop,false);assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId:'s2',action:'stop'})).success,false);
});
test('idle só fecha offscreen após conclusão global e nova checagem de ausência de jobs',async()=>{
 const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'};await e.run('TTS_REQUEST',{text:'frase sintética',agentId:'narrator'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;await e.run('LIVE_OFFSCREEN_IDLE',{},offscreen);assert.equal(e.offscreenCloses(),0);await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'ended',eventSeq:1},offscreen);e.runtimeJobs.get(jobId).status='playing';await e.run('LIVE_OFFSCREEN_IDLE',{},offscreen);assert.equal(e.offscreenCloses(),0,'snapshot ainda ativo impede fechamento');e.runtimeJobs.clear();await e.run('LIVE_OFFSCREEN_IDLE',{},offscreen);assert.equal(e.offscreenCloses(),1);
});
test('evento após perda da origem atualiza HUD global sem mandar mensagem ao documento inválido',async()=>{
 const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'};await e.run('HUD_GLOBAL_GET',{},{tab:{id:2},frameId:0,documentId:'viewer',url:'https://viewer.invalid/'});await e.run('STT_LIVE_START',{jobId:'s1',agentId:'narrator'});await e.router.originLost({tabId:1});const before=e.sent.length;await e.run('LIVE_OFFSCREEN_EVENT',{jobId:'s1',event:'stt-final',eventSeq:7,text:'resultado recuperável',operation:'STT_LIVE_START',tabId:1,frameId:2},offscreen);const subsequent=e.sent.slice(before);assert.equal(subsequent.some(item=>item.tabId===1&&item.message?.type==='STT_LIVE_EVENT'),false);assert.ok(subsequent.some(item=>item.tabId===2&&item.message?.type==='HUD_GLOBAL_STATE'));assert.equal((await e.run('HUD_GLOBAL_GET',{}, {url:'chrome-extension://test/options.html'})).state.jobs[0].text,'resultado recuperável');
});

test('automáticos recolhidos, manuais expandidos e cronologia imutável entre edição/restart',async()=>{
 const e=environment(),r=e.registry;await r.start(job('first','TTS',{text:'um'}));await r.start(job('second'));await r.draft({jobId:'manual'});
 let state=await r.get();assert.deepEqual(state.jobs.map(j=>j.jobId),['manual','second','first']);assert.equal(state.jobs[0].collapsed,false);assert.ok(state.jobs.slice(1).every(j=>j.collapsed));
 await r.event({jobId:'first',event:'ended',eventSeq:1});await r.edit({jobId:'first',text:'Editado.',expectedText:'um'});const restarted=GlobalJobs.create(e.services);state=await restarted.get();assert.deepEqual(state.jobs.map(j=>j.jobId),['manual','second','first']);assert.equal(state.jobs[2].text,'Editado.');
});
test('X preserva job ativo e ocultação no restart; conclusão e histórico continuam disponíveis',async()=>{
 const e=environment(),r=e.registry;await r.start(job('hidden','TTS',{text:'Texto público.'}));await r.event({jobId:'hidden',event:'play',eventSeq:1});await r.remove('hidden');
 const restarted=GlobalJobs.create(e.services);assert.equal((await restarted.get()).jobs[0].hidden,true);assert.equal((await restarted.get()).jobs[0].status,'playing');await restarted.event({jobId:'hidden',event:'ended',eventSeq:2});assert.equal(e.history().recentItems[0].text,'Texto público.');await restarted.reopen('hidden');assert.equal((await restarted.get()).jobs[0].hidden,false);
});
test('histórico arquivado reabre por identidade original sem gerar áudio ou reordenar por updatedAt',async()=>{
 const e=environment({history:{enabled:true,maxEntries:2,recentItems:[]}}),r=e.registry;for(const id of ['one','two','three']){await r.start(job(id,'TTS',{text:id}));await r.event({jobId:id,event:'ended',eventSeq:1});}
 // Force only the session cache to rotate, while persistent history retains the original.
 const saved=structuredClone(e.history()),first=saved.recentItems.find(j=>j.jobId==='two');e.data[GlobalJobs.STORAGE_KEY].jobs=e.data[GlobalJobs.STORAGE_KEY].jobs.filter(j=>j.jobId!=='two');
 const restarted=GlobalJobs.create(e.services);const state=await restarted.reopen('two');assert.equal(state.activeTaskId,'two');const restored=state.jobs.find(j=>j.jobId==='two');assert.equal(restored.text,'two');assert.equal(restored.createdAt,first.createdAt);assert.equal(restored.status,'completed');assert.deepEqual(e.history(),saved);assert.ok(state.jobs[0].createdAt>=restored.createdAt);
});
test('edição STT é cópia de trabalho: não muda transcrição, inserção nem histórico',async()=>{
 const e=environment(),r=e.registry;await r.start(job('speech'));await r.event({jobId:'speech',event:'stt-final',text:'Transcrição original.',eventSeq:1});await r.insertion({jobId:'speech',inserted:true},origin);const saved=structuredClone(e.history());
 await r.edit({jobId:'speech',text:'Cópia para narrar.',expectedText:'Transcrição original.'});await r.originLost({tabId:1});const state=await r.get(),j=state.jobs[0];assert.equal(j.text,'Transcrição original.');assert.equal(j.workingText,'Cópia para narrar.');assert.equal(j.insertion.inserted,true);assert.deepEqual(e.history(),saved);
 await assert.rejects(r.edit({jobId:'speech',text:'Sobrescrever cópia',expectedText:'Transcrição original.'}),/outro painel/);
});
test('origem perdida depois de inserção parcial confirmada não contradiz confirmação',async()=>{
 const e=environment(),r=e.registry;await r.start(job('speech'));await r.insertion({jobId:'speech',inserted:true},origin);await r.originLost({tabId:1});await r.event({jobId:'speech',event:'stt-final',text:'Fala.',eventSeq:1});assert.equal((await r.get()).jobs[0].insertion.inserted,true);
});
test('confirmação final de inserção não é revertida por resultado negativo tardio',async()=>{
 const e=environment(),r=e.registry;await r.start(job('speech'));await r.event({jobId:'speech',event:'stt-final',text:'Inserido.',eventSeq:1});await r.insertion({jobId:'speech',inserted:true,reason:'INSERTED'},origin);const saved=structuredClone(e.history());await r.insertion({jobId:'speech',inserted:false,reason:'ORIGIN_LOST'},origin);assert.equal((await r.get()).jobs[0].insertion.inserted,true);assert.deepEqual(e.history(),saved);
});
test('orçamento STT conta original e cópia separadamente; falha preserva os dois',async()=>{
 const e=environment(),r=e.registry;await r.start(job('speech'));await r.event({jobId:'speech',event:'stt-final',text:'a'.repeat(2500000),eventSeq:1});await r.insertion({jobId:'speech',inserted:true},origin);await assert.rejects(r.edit({jobId:'speech',text:'b'.repeat(2000000)}),/limite de sessão/);assert.equal((await r.get()).jobs[0].workingText,undefined);await r.edit({jobId:'speech',text:'Cópia segura.'});assert.equal((await r.get()).jobs[0].workingText,'Cópia segura.');assert.equal((await r.get()).jobs[0].text.length,2500000);
});
test('broadcast falho conserva viewer e recupera último snapshot sem polling de 15s',async()=>{
 const e=backgroundEnvironment(),timers=new Map();let tick=0,blocked=true;const original=e.context.chrome.tabs.sendMessage;e.context.setTimeout=(fn,ms)=>{timers.set(++tick,{fn,ms});return tick;};e.context.clearTimeout=id=>timers.delete(id);
 const viewer={tab:{id:2},frameId:0,documentId:'viewer',url:'https://viewer.invalid/'};await e.run('HUD_GLOBAL_GET',{},viewer);e.context.chrome.tabs.sendMessage=async(...args)=>{if(args[0]===2&&args[1].type==='HUD_GLOBAL_STATE'&&blocked)throw Error('transient');return original(...args);};
 await e.run('TTS_REQUEST',{text:'Público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,100);assert.ok(e.sessionData['falamermo.globalHudViewers.v1'].some(v=>v.tabId===2));
 blocked=false;const [id,timer]=timers.entries().next().value;timers.delete(id);await timer.fn();const delivered=e.sent.filter(m=>m.tabId===2&&m.message?.type==='HUD_GLOBAL_STATE').at(-1);assert.equal(delivered.message.state.jobs.find(j=>j.jobId===jobId).status,'playing');assert.equal(timers.size,0);
});
test('recuperação de viewer tem no máximo três tentativas e encerra ao fechar a aba',async()=>{
 const e=backgroundEnvironment(),timers=new Map();let tick=0;const delays=[];e.context.setTimeout=(fn,ms)=>{delays.push(ms);timers.set(++tick,fn);return tick;};e.context.clearTimeout=id=>timers.delete(id);
 await e.run('HUD_GLOBAL_GET',{}, {tab:{id:2},frameId:0,documentId:'v',url:'https://viewer.invalid/'});e.context.chrome.tabs.sendMessage=async()=>{throw Error('transient');};await e.run('TTS_REQUEST',{text:'Público.'});while(timers.size){const [id,fn]=timers.entries().next().value;timers.delete(id);await fn();}assert.deepEqual(delays.filter(ms=>ms!==1500),[100,400,1000]);await e.router.originLost({tabId:2});assert.equal(timers.size,0);
});
test('porta de notificação congelada não bloqueia atualização nem leitura do registro', {timeout:1000},async()=>{
 const e=backgroundEnvironment(),original=e.context.chrome.tabs.sendMessage;
 const viewer={tab:{id:2},frameId:0,documentId:'frozen',url:'https://viewer.invalid/'};
 await e.run('HUD_GLOBAL_GET',{},viewer);
 e.context.chrome.tabs.sendMessage=(...args)=>args[1].type==='HUD_GLOBAL_STATE'?new Promise(()=>{}):original(...args);
 e.context.setTimeout=()=>1;e.context.clearTimeout=()=>{};
 await e.run('TTS_REQUEST',{text:'Texto público.'});
 assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].text,'Texto público.');
});
test('TTS parado editável; pausado ainda pertence à reprodução e não aceita edição',async()=>{
 const r=environment().registry;await r.start(job('audio','TTS',{text:'Original.'}));await r.event({jobId:'audio',event:'play',eventSeq:1});await r.event({jobId:'audio',event:'pause',eventSeq:2});await assert.rejects(r.edit({jobId:'audio',text:'Não alterar buffer.'}),/Pare/);await r.stopped('audio');await r.edit({jobId:'audio',text:'Nova reprodução.'});assert.equal((await r.get()).jobs[0].text,'Nova reprodução.');
});
test('rotação do cache não descarta edição TTS nem cópia STT ainda não arquivadas',async()=>{
 const e=environment({history:{enabled:true,maxEntries:1,recentItems:[]}}),r=e.registry;await r.start(job('audio','TTS',{text:'Já narrado.'}));await r.event({jobId:'audio',event:'ended',eventSeq:1});await r.edit({jobId:'audio',text:'Edição ainda não narrada.'});await r.start(job('speech'));await r.event({jobId:'speech',event:'stt-final',text:'Original.',eventSeq:1});await r.insertion({jobId:'speech',inserted:true},origin);await r.edit({jobId:'speech',text:'Cópia não arquivada.'});await r.start(job('new','TTS',{text:'Novo.'}));await r.event({jobId:'new',event:'ended',eventSeq:1});
 const state=await r.get();assert.equal(state.jobs.find(j=>j.jobId==='audio').text,'Edição ainda não narrada.');assert.equal(e.archived.get('speech').task.workingText,'Cópia não arquivada.');assert.equal(e.archived.get('speech').task.text,'Original.');assert.ok(!state.jobs.some(j=>j.jobId==='speech'));await r.clearHistory();assert.deepEqual((await r.get()).jobs.map(j=>j.jobId),['audio']);
});
test('Pausa Global inclui tarefas ocultas de todas as origens e só retoma seu conjunto',async()=>{
 const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'},panel={url:'chrome-extension://test/task.html?jobId=anything'};
 for(const [text,sender]of [['um',e.original],['dois',{tab:{id:3},frameId:0,documentId:'other',url:'https://other.invalid/'}],['três',{url:'chrome-extension://test/options.html'}]])await e.run('TTS_REQUEST',{text},sender);
 const jobs=(await e.run('HUD_GLOBAL_GET')).state.jobs;assert.deepEqual(Array.from(jobs,j=>j.origin.tabId).sort(),[0,1,3]);
 for(const job of jobs)await e.run('LIVE_OFFSCREEN_EVENT',{jobId:job.jobId,event:'play',eventSeq:1},offscreen);
 await e.run('HUD_GLOBAL_COMMAND',{jobId:jobs[0].jobId,action:'pause'});
 await e.run('HUD_GLOBAL_COMMAND',{jobId:jobs[1].jobId,action:'remove'});
 assert.equal((await e.run('HUD_GLOBAL_TOGGLE',{},panel)).success,true);
 assert.ok((await e.run('HUD_GLOBAL_GET')).state.jobs.every(j=>j.status==='paused'));
 assert.equal(e.routes.filter(p=>p.operation==='GLOBAL_PLAYBACK_PAUSE').at(-1).paused,true);
 await e.run('HUD_GLOBAL_TOGGLE',{},panel);
 const resumed=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(resumed.playback.paused,false);
 assert.equal(resumed.jobs.find(j=>j.jobId===jobs[0].jobId).status,'paused');assert.equal(resumed.jobs.filter(j=>j.status==='playing').length,2);
 assert.equal(e.routes.filter(p=>p.operation==='TTS_LIVE_START').length,3);
});

test('pausa global de narração não pausa nem seleciona uma gravação STT',async()=>{
 const e=backgroundEnvironment(),panel={url:'chrome-extension://test/popup.html'};
 assert.equal((await e.run('STT_LIVE_START',{jobId:'recording-stt'})).success,true);
 await e.run('HUD_CAPTURE_STATE',{jobId:'recording-stt',status:'recording'},e.original);
 const before=(await e.run('HUD_GLOBAL_GET')).state;
 assert.equal(before.jobs.find(j=>j.jobId==='recording-stt').status,'recording');
 const result=await e.run('HUD_GLOBAL_TOGGLE',{action:'pause'},panel);
 assert.equal(result.success,true);
 assert.equal(result.handled,true);
 assert.equal(e.routes.filter(route=>route.operation==='PAUSE').length,0);
 assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs.find(j=>j.jobId==='recording-stt').status,'recording');
});
test('Stop e alertas de redundância no STT não criam pausa nem resultado incompleto',async()=>{
 const r=environment().registry;
 await r.start(job('ditado','STT'));
 await r.event({jobId:'ditado',event:'setup-complete',eventSeq:1});
 assert.equal((await r.event({jobId:'ditado',event:'pause',eventSeq:2})).changed,false);
 assert.equal((await r.find({jobId:'ditado'})).status,'recording');
 await r.stopped('ditado','waiting');
 await r.event({jobId:'ditado',event:'stt-warning',eventSeq:2,incomplete:false,warning:'Proteção reduzida.'});
 await r.event({jobId:'ditado',event:'stt-final',eventSeq:3,incomplete:false,text:'fala confirmada'});
 const row=await r.find({jobId:'ditado'});
 assert.equal(row.status,'inserting');
 assert.equal(row.incomplete,false);
 assert.equal(row.warning,'Proteção reduzida.');
 assert.equal(row.error,undefined);
});
test('ACK do player sincroniza posição da pausa e rejeita progresso antigo em trânsito',async()=>{
 let sequence=9;const e=backgroundEnvironment({controlReply:payload=>{const paused=payload.operation==='PAUSE';return{success:true,operation:payload.operation,eventSeq:++sequence,status:{jobId:payload.jobId,playerId:payload.playerId,requestId:payload.requestId,controlSeq:sequence,contextState:paused?'suspended':'running',workletPaused:paused,outputMuted:paused,playbackState:paused?'paused':'playing',currentTime:12.5,duration:30,availableEnd:30,paused}};}}),offscreen={url:'chrome-extension://test/offscreen.html'};await e.run('TTS_REQUEST',{text:'Público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:1,status:{currentTime:10,duration:30}},offscreen);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'pause'});let job=(await e.run('HUD_GLOBAL_GET')).state.jobs[0];assert.equal(job.status,'paused');assert.equal(job.progress.currentTime,12.5);assert.equal(job.eventSeq,10);await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'position',eventSeq:9,status:{currentTime:11}},offscreen);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].progress.currentTime,12.5);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'resume'});job=(await e.run('HUD_GLOBAL_GET')).state.jobs[0];assert.equal(job.status,'playing');assert.equal(job.eventSeq,11);
});
test('sucesso sem ACK efetivo, request trocado ou AudioContext ativo nunca fabricam Pausado',async()=>{
 for(const defect of ['missing','request','running','worklet','muted','old']){
  const e=backgroundEnvironment({controlReply:payload=>{const status={jobId:payload.jobId,playerId:payload.playerId,requestId:payload.requestId,paused:true,workletPaused:true,outputMuted:true,contextState:'suspended',controlSeq:1};if(defect==='missing')return{success:true};if(defect==='request')status.requestId='old';if(defect==='running')status.contextState='running';if(defect==='worklet')status.workletPaused=false;if(defect==='muted')status.outputMuted=false;if(defect==='old')status.controlSeq=0;return{success:true,operation:payload.operation,eventSeq:2,status};}});
  await e.run('TTS_REQUEST',{text:'Teste público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.activeTaskId;await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});
  assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'pause'})).success,false,defect);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].status,'playing',defect);
 }
});
test('cliques Pause concorrentes de painéis diferentes não viram Resume implícito',async()=>{
 const e=backgroundEnvironment();await e.run('TTS_REQUEST',{text:'Teste público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.activeTaskId;await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'play',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});
 await Promise.all([e.run('HUD_GLOBAL_TOGGLE',{action:'pause'}),e.run('HUD_GLOBAL_TOGGLE',{action:'pause'})]);assert.deepEqual(e.routes.filter(p=>p.operation==='GLOBAL_PLAYBACK_PAUSE').map(p=>p.paused),[true,true]);assert.equal(e.routes.filter(p=>p.operation==='RESUME').length,0);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].status,'paused');
});
test('controles em voo de request anterior não atuam no replay atual',async()=>{
 const e=backgroundEnvironment();await e.run('TTS_REQUEST',{text:'Teste público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.activeTaskId;const before=e.routes.length;for(const action of ['pause','resume','stop','seek','set'])assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId,requestId:'old',action,deltaSeconds:5,volume:.2})).success,false);assert.equal(e.routes.length,before);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].status,'connecting');
});
test('maximizar pede apresentação local e Popup encaminha à sua aba, sem criar janela ou mudar HUD',async()=>{
 const e=backgroundEnvironment(),opened=[];e.context.chrome.windows={create:async value=>{opened.push(value);return{id:77};},update:async()=>{throw Error('Não deve focar janela nativa');}};
 await e.run('TTS_REQUEST',{text:'Público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;const before=e.routes.length;
 const prior=(await e.run('HUD_GLOBAL_GET')).state;for(let i=0;i<2;i++){const r=await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'maximize'});assert.equal(r.openTaskId,jobId);assert.equal(r.success,true);}assert.equal(opened.length,0);assert.equal(e.routes.length,before);assert.equal((await e.run('HUD_GLOBAL_GET')).state.minimized,prior.minimized);assert.equal((await e.run('HUD_GLOBAL_GET')).state.visible,prior.visible);
 e.context.chrome.tabs.query=async()=>[{id:2}];const popup={url:'chrome-extension://test/popup.html',documentId:'popup-local'};const r=await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'maximize'},popup);assert.equal(r.success,true);const delivered=e.sent.findLast(s=>s.message?.type==='HUD_TASK_OPEN');assert.equal(delivered.tabId,2);assert.equal(delivered.message.payload.jobId,jobId);assert.equal(delivered.options.frameId,0);assert.equal(opened.length,0);
 assert.equal((await e.run('HUD_GLOBAL_GET',{}, {url:'chrome-extension://test/task.html?jobId='+jobId})).state.jobs[0].jobId,jobId);
});
test('Play recusado se outra view mudou texto após o último ACK; não cria sessão divergente',async()=>{
 const e=backgroundEnvironment(),sender={url:'chrome-extension://test/popup.html'};const created=await e.run('HUD_GLOBAL_CREATE',{},sender),jobId=created.state.activeTaskId;await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'edit',text:'Primeira edição.'},sender);await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'edit',text:'Alterado em outra view.'},sender);const result=await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'play',expectedText:'Primeira edição.'},sender);assert.equal(result.success,false);assert.match(result.error,/outro painel/);assert.equal(e.routes.length,0);
});
test('seek temporal roteia amostras do próprio job sem gerar nova sessão ou afetar STT',async()=>{
 const e=backgroundEnvironment();await e.run('TTS_REQUEST',{text:'Público.'});const jobId=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'position',eventSeq:1,status:{currentTime:10,duration:30,availableStart:0,availableEnd:30}},{url:'chrome-extension://test/offscreen.html'});
 for(const deltaSeconds of [5,5,-5])assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId,action:'seek',deltaSeconds})).success,true);assert.deepEqual(e.routes.filter(p=>p.operation==='SEEK_PCM').map(p=>[p.jobId,p.deltaSeconds]),[[jobId,5],[jobId,5],[jobId,-5]]);assert.equal(e.routes.filter(p=>p.operation==='TTS_LIVE_START').length,1);
 await e.run('STT_LIVE_START',{jobId:'speech'});assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId:'speech',action:'seek',deltaSeconds:5})).success,false);
});

test('narração STT pertence ao próprio card e conserva texto, inserção e histórico após Pause/Stop',async()=>{
 const e=environment(),r=e.registry;await r.start(job('stt-card'));await r.event({jobId:'stt-card',event:'stt-final',text:'Transcrição original.',eventSeq:1});await r.insertion({jobId:'stt-card',inserted:true},origin);await r.edit({jobId:'stt-card',text:'Cópia para narrar.'});const history=structuredClone(e.history());
 await r.preparePlayback({jobId:'stt-card',requestId:'audio-1',volume:.4});await r.event({jobId:'stt-card',requestId:'audio-1',narration:true,event:'play',eventSeq:1,status:{currentTime:4,volume:.4}});
 let state=(await r.get()).jobs[0];assert.equal(state.status,'completed');assert.equal(state.narration.status,'playing');assert.equal(state.controls.pause,true);assert.equal(state.text,'Transcrição original.');assert.equal(state.workingText,'Cópia para narrar.');assert.equal(state.insertion.inserted,true);
 await r.event({jobId:'stt-card',requestId:'audio-1',narration:true,event:'pause',eventSeq:2});await r.stopped('stt-card','flushing',true);state=(await r.get()).jobs[0];assert.equal(state.narration.status,'cancelled');assert.equal(state.controls.play,true);assert.equal(state.narration.progress.currentTime,undefined);assert.deepEqual(e.history(),history);
 await r.preparePlayback({jobId:'stt-card',requestId:'audio-2'});await r.event({jobId:'stt-card',requestId:'audio-1',narration:true,event:'play',eventSeq:99});assert.equal((await r.get()).jobs[0].narration.status,'connecting');
 const restarted=GlobalJobs.create(e.services);await restarted.reconcile([{jobId:'stt-card',requestId:'audio-2',narration:true,status:'paused',eventSeq:3,progress:{currentTime:8,volume:.4}}]);state=(await restarted.get()).jobs[0];assert.equal(state.narration.progress.currentTime,8);assert.equal(state.text,'Transcrição original.');assert.equal(state.status,'completed');assert.deepEqual(e.history(),history);
});
test('background Play do card STT usa TTS no mesmo job e não cria tarefa auxiliar',async()=>{
 const e=backgroundEnvironment(),ui={url:'chrome-extension://test/popup.html'},offscreen={url:'chrome-extension://test/offscreen.html'};await e.run('STT_LIVE_START',{jobId:'stt-voice'});await e.run('LIVE_OFFSCREEN_EVENT',{jobId:'stt-voice',event:'stt-final',text:'Texto transcrito.',eventSeq:1},offscreen);await e.run('HUD_INSERTION_RESULT',{jobId:'stt-voice',inserted:true});
 assert.equal((await e.run('HUD_GLOBAL_COMMAND',{jobId:'stt-voice',action:'play'},ui)).success,true);let state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs.length,1);const audio=e.routes.find(p=>p.operation==='TTS_LIVE_START');assert.equal(audio.text,'Texto transcrito.');assert.equal(audio.jobId,'stt-voice');assert.equal(audio.narration,true);assert.equal(state.jobs[0].status,'completed');
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId:'stt-voice',requestId:audio.requestId,narration:true,event:'play',eventSeq:1},offscreen);await e.run('HUD_GLOBAL_COMMAND',{jobId:'stt-voice',requestId:audio.requestId,action:'pause'},ui);state=(await e.run('HUD_GLOBAL_GET')).state;assert.equal(state.jobs[0].narration.status,'paused');assert.equal(state.jobs[0].text,'Texto transcrito.');
 await e.run('HUD_GLOBAL_COMMAND',{jobId:'stt-voice',action:'stop',requestId:audio.requestId},ui);assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].narration.status,'cancelled');assert.equal(e.history().recentItems.length,1);
});
test('volume global tem estado próprio compartilhado e não altera preferências dos cards',async()=>{
 const e=backgroundEnvironment(),ui={url:'chrome-extension://test/popup.html'};await e.run('TTS_REQUEST',{text:'Primeiro.',agentId:'narrator'});const id=(await e.run('HUD_GLOBAL_GET')).state.jobs[0].jobId;
 await e.run('HUD_GLOBAL_COMMAND',{jobId:id,action:'set',volume:.3},ui);const result=await e.run('HUD_GLOBAL_SET',{volume:.6},ui);assert.equal(result.success,true);assert.equal(result.state.playback.volume,.6);assert.equal(result.state.jobs[0].progress.volume,.3);assert.ok(e.routes.some(p=>p.operation==='SET_GLOBAL'&&p.volume===.6));
 const restarted=backgroundEnvironment(e);assert.equal((await restarted.run('HUD_GLOBAL_GET')).state.playback.volume,.6);
});
test('selecionar card manualmente pausado não o inclui na retomada global',async()=>{
 const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'};
 for(const text of ['A','B'])await e.run('TTS_REQUEST',{text});const jobs=(await e.run('HUD_GLOBAL_GET')).state.jobs;
 for(const job of jobs){await e.run('LIVE_OFFSCREEN_EVENT',{jobId:job.jobId,event:'play',eventSeq:1},offscreen);await e.run('HUD_GLOBAL_COMMAND',{jobId:job.jobId,action:'pause'});}
 await e.run('HUD_GLOBAL_COMMAND',{jobId:jobs[0].jobId,action:'select'});await e.run('HUD_GLOBAL_TOGGLE',{action:'resume'});
 assert.ok((await e.run('HUD_GLOBAL_GET')).state.jobs.every(j=>j.status==='paused'));assert.equal(e.routes.filter(p=>p.operation==='TTS_LIVE_START').length,2);
});

test('reserva STT é exclusiva antes do microfone, atravessa wake do worker e aguarda liberação',async()=>{
 const e=backgroundEnvironment(),opts={url:'chrome-extension://test/options.html'};
 const reserve=await Promise.all([
  e.run('STT_CAPTURE_RESERVE',{jobId:'capture-page'}),
  e.run('STT_CAPTURE_RESERVE',{jobId:'capture-options'},opts)
 ]);
 assert.equal(reserve[0].success,true);assert.equal(reserve[1].success,false);
 const restarted=backgroundEnvironment({...e,originStatus:{found:true,status:'connecting'}});
 assert.equal((await restarted.run('STT_CAPTURE_RESERVE',{jobId:'blocked'},opts)).success,false);
 assert.equal((await restarted.run('STT_LIVE_START',{jobId:'capture-page'})).success,true);
 const offscreen={url:'chrome-extension://test/offscreen.html'};
 await restarted.run('LIVE_OFFSCREEN_EVENT',{jobId:'capture-page',event:'stt-error',error:'rede',eventSeq:1},offscreen);
 assert.equal((await restarted.run('STT_CAPTURE_RESERVE',{jobId:'blocked'},opts)).success,false);
 await restarted.run('HUD_CAPTURE_STATE',{jobId:'capture-page',microphoneReleased:true});
 assert.equal((await restarted.run('STT_CAPTURE_RESERVE',{jobId:'capture-options'},opts)).success,true);
});

test('setup preserva pausa manual; Pausa Global ignora seleção e alcança outros players',async()=>{
 const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'};
 await e.run('TTS_REQUEST',{text:'A'});const a=(await e.run('HUD_GLOBAL_GET')).state.jobs[0];
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId:a.jobId,event:'pause',eventSeq:1},offscreen);
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId:a.jobId,event:'setup-complete',eventSeq:2},offscreen);
 assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].status,'paused');
 await e.run('TTS_REQUEST',{text:'B'});const b=(await e.run('HUD_GLOBAL_GET')).state.jobs[0];
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId:b.jobId,event:'play',eventSeq:1},offscreen);
 await e.run('HUD_GLOBAL_TOGGLE',{action:'pause',jobId:a.jobId,requestId:a.requestId});
 assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs.find(j=>j.jobId===b.jobId).status,'paused');
 await e.run('HUD_GLOBAL_TOGGLE',{action:'pause',jobId:b.jobId,requestId:b.requestId});
 assert.ok((await e.run('HUD_GLOBAL_GET')).state.jobs.every(j=>j.status==='paused'));
 assert.deepEqual(e.routes.filter(route=>route.operation==='GLOBAL_PLAYBACK_PAUSE').map(p=>p.paused),[true,true]);
});

test('ACK de Stop atrasado preserva inserção e libera a reserva STT ao concluir',async()=>{
 const e=environment(),r=e.registry;
 await r.start(job('first'),'reserve-stt');
 await r.start(job('first'),'start-stt');
 await r.event({jobId:'first',event:'stt-final',text:'Resultado.'});
 await r.stopped('first','waiting');
 assert.equal((await r.find({jobId:'first'})).status,'inserting');
 await r.insertion({jobId:'first',inserted:true},origin);
 await r.capture({jobId:'first',microphoneReleased:true},origin);
 assert.equal((await r.find({jobId:'first'})).status,'completed');
 assert.equal((await r.start(job('next'),'reserve-stt')).status,'connecting');
});

test('a reserva STT independe de processamento e a liberação não regride com mensagens atrasadas',async()=>{
 const e=environment(),r=e.registry,secondOrigin={...origin,tabId:2};
 await r.start(job('first'),'reserve-stt');
 await r.start(job('first'),'start-stt');
 await r.capture({jobId:'first',status:'flushing'},origin);
 await assert.rejects(r.start(job('second','STT',{origin:secondOrigin}),'reserve-stt'),{code:'STT_CAPTURE_BUSY',otherTab:true});
 await r.capture({jobId:'first',microphoneReleased:true},origin);
 const [second,third]=await Promise.allSettled([
  r.start(job('second','STT',{origin:secondOrigin}),'reserve-stt'),
  r.start(job('third'),'reserve-stt'),
 ]);
 assert.equal(second.status,'fulfilled');
 assert.equal(third.reason.code,'STT_CAPTURE_BUSY');
 await r.capture({jobId:'first',status:'recording',microphoneReleased:false},origin);
 await r.event({jobId:'first',event:'setup-complete'});
 assert.equal((await r.find({jobId:'first'})).status,'flushing');
 await r.event({jobId:'first',event:'stt-final',text:'Resultado anterior.'});
 await r.capture({jobId:'second',status:'waiting',microphoneReleased:true},secondOrigin);
 const restored=GlobalJobs.create(e.services);
 assert.equal((await restored.start(job('third'),'reserve-stt')).status,'connecting');
 assert.equal((await restored.find({jobId:'first'})).microphoneReleased,true);
 assert.equal((await restored.find({jobId:'first'})).status,'inserting');
 assert.equal((await restored.find({jobId:'second'})).status,'waiting');
});

test('cancelamento no transporte e navegação iniciada não liberam microfone sem confirmação da origem',async()=>{
 const e=environment(),r=e.registry;
 await r.start(job('first'),'reserve-stt');
 await r.start(job('first'),'start-stt');
 await r.event({jobId:'first',event:'stt-cancelled'});
 await r.originLost(origin);
 await assert.rejects(r.start(job('next'),'reserve-stt'),{code:'STT_CAPTURE_BUSY'});
 await r.originLost({...origin,captureGone:true});
 assert.equal((await r.start(job('next'),'reserve-stt')).status,'connecting');
});

test('origem libera reserva de STT terminal mesmo sem HUD_CAPTURE_STATE',async()=>{
 for(const status of ['error','cancelled']){
  const e=backgroundEnvironment(),offscreen={url:'chrome-extension://test/offscreen.html'};
  const jobId='failed-'+status;
  assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId})).success,true);
  assert.equal((await e.run('STT_LIVE_START',{jobId})).success,true);
  await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'stt-'+status,eventSeq:1},offscreen);
  assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'blocked'})).code,'STT_CAPTURE_BUSY');
  const other={...e.original,documentId:'other'};
  assert.equal((await e.run('STT_LIVE_CANCEL',{jobId,microphoneReleased:true},other)).success,false);
  assert.equal((await e.run('STT_LIVE_CANCEL',{jobId,microphoneReleased:true})).success,true);
  assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'next'})).success,true);
  const previous=(await e.run('HUD_GLOBAL_GET')).state.jobs.find(job=>job.jobId===jobId);
  assert.equal(previous.microphoneReleased,true);
  assert.equal(previous.status,status);
 }
});

test('nova reserva reconcilia tarefa terminal cujo documento confirma a liberação',async()=>{
 const options={originStatus:{success:true,found:true,microphoneReleased:false}};
 const e=backgroundEnvironment(options);
 const jobId='stale-capture';
 await e.run('STT_CAPTURE_RESERVE',{jobId});
 await e.run('STT_LIVE_START',{jobId});
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'stt-error',eventSeq:1},{url:'chrome-extension://test/offscreen.html'});
 assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'blocked'})).code,'STT_CAPTURE_BUSY');
 options.originStatus.microphoneReleased=true;
 assert.equal((await e.run('STT_CAPTURE_RESERVE',{jobId:'next'})).success,true);
});

test('revisão final é reenviada quando o editor devolve WAITING_FINAL',async()=>{
 const e=backgroundEnvironment(),send=e.context.chrome.tabs.sendMessage;
 const editorReplies=[];
 e.context.chrome.tabs.sendMessage=(tab,message,options)=>{
  if(!message.editorDelivery)return send(tab,message,options);
  const {eventSeq}=message.payload;
  const inserted=editorReplies.length>0;
  const result={revision:eventSeq,final:true,inserted,reason:inserted?'INSERTED':'WAITING_FINAL',characters:18};
  editorReplies.push(result);
  return Promise.resolve({success:true,result});
 };
 const jobId='editor-retry',offscreen={url:'chrome-extension://test/offscreen.html'};
 await e.run('STT_LIVE_START',{jobId,editorDelivery:true});
 await e.run('HUD_CAPTURE_STATE',{jobId,microphoneReleased:true});
 await e.run('LIVE_OFFSCREEN_EVENT',{jobId,event:'stt-final',eventSeq:2,text:'Primeiro. Segundo.'},offscreen);
 assert.equal((await e.run('HUD_GLOBAL_GET')).state.jobs[0].status,'inserting');
 assert.equal(e.history().recentItems.length,0);
 let job;
 for(let i=0;i<40;i++){
  job=(await e.run('HUD_GLOBAL_GET')).state.jobs[0];
  if(job.status==='completed')break;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.equal(job.status,'completed');
 assert.deepEqual(editorReplies.map(reply=>reply.revision),[2,2]);
 assert.equal(job.insertion.revision,2);
 assert.equal(job.insertion.final,true);
 assert.equal(e.history().recentItems.length,1);
});

test('ACK progressivo atrasado não conclui o job nem substitui a confirmação final do editor',async()=>{
 const e=environment(),r=e.registry;
 await r.start(job('editor'),'reserve-stt');
 await r.start(job('editor','STT',{editorDelivery:true}),'start-stt');
 await r.event({jobId:'editor',event:'stt-segment',eventSeq:4,confirmedText:'Primeiro.'});
 await r.event({jobId:'editor',event:'stt-status',eventSeq:5,status:'Inserindo'});
 await r.insertion({jobId:'editor',revision:4,final:false,inserted:false,reason:'EDITOR_REVERTED'},origin);
 assert.equal((await r.find({jobId:'editor'})).status,'inserting');
 await r.event({jobId:'editor',event:'stt-final',eventSeq:6,text:'Primeiro. Segundo.'});
 await r.capture({jobId:'editor',status:'waiting',microphoneReleased:true},origin);
 await r.insertion({jobId:'editor',revision:4,final:false,inserted:true},origin);
 assert.equal((await r.find({jobId:'editor'})).status,'inserting');
 assert.equal(e.history().recentItems.length,0);
 const restarted=GlobalJobs.create(e.services);
 await restarted.reconcile([]);
 assert.equal((await restarted.find({jobId:'editor'})).status,'inserting');
 await restarted.insertion({jobId:'editor',revision:6,final:true,inserted:true,reason:'INSERTED',characters:18},origin);
 await restarted.insertion({jobId:'editor',revision:6,final:true,inserted:false,reason:'TARGET_CHANGED'},origin);
 const result=await restarted.find({jobId:'editor'});
 assert.equal(result.status,'completed');
 assert.equal(result.text,'Primeiro. Segundo.');
 assert.deepEqual(result.insertion,{revision:6,final:true,inserted:true,reason:'INSERTED',characters:18});
 assert.equal(e.history().recentItems[0].text,result.text);
 assert.deepEqual(e.history().recentItems[0].insertion,result.insertion);
 await restarted.preparePlayback({jobId:'editor',requestId:'read-transcript'});
 await restarted.event({jobId:'editor',narration:true,event:'first-playback',requestId:'read-transcript',eventSeq:1});
 assert.equal((await restarted.find({jobId:'editor'})).narration.status,'playing');
});


test('Parar tudo espera liberação, congela resultados e mantém histórico e novas solicitações',async()=>{
 const e=environment({history:{enabled:true,maxEntries:50,recentItems:[{jobId:'old',text:'Resultado salvo'}]}});
 const {registry}=e;
 await registry.start(job('mic','STT',{editorDelivery:true}),'start-stt');
 await registry.event({jobId:'mic',event:'stt-partial',eventSeq:1,confirmedText:'Confirmado',partialText:'Provisório'});
 await registry.start(job('playing','TTS',{text:'Texto editado'}));
 await registry.event({jobId:'playing',event:'pause',eventSeq:1});
 const before=e.history();
 const affected=await registry.beginPanic();
 assert.deepEqual((await registry.beginPanic()).map(j=>j.jobId),affected.map(j=>j.jobId));
 const mic=affected.find(j=>j.jobId==='mic'),tts=affected.find(j=>j.jobId==='playing');
 await registry.finishPanic(mic,{remoteStopped:true,captureReleased:false});
 assert.equal((await registry.find({jobId:'mic'})).status,'cancelling');
 assert.equal((await registry.event({jobId:'mic',event:'stt-final',eventSeq:2,text:'Atrasado'})).changed,false);
 await registry.insertion({jobId:'mic',revision:1,final:false,inserted:true},origin);
 assert.equal((await registry.find({jobId:'mic'})).insertion,undefined);
 await assert.rejects(registry.start(job('new'),'start-stt'),{code:'STT_CAPTURE_BUSY'});
 await registry.finishPanic(mic,{remoteStopped:true,captureReleased:true});
 await registry.finishPanic(tts,{remoteStopped:true,captureReleased:false});
 await registry.start(job('new'),'start-stt');
 await registry.preparePlayback({...tts,requestId:'new-request'});
 await registry.finishPanic(tts,{remoteStopped:true,captureReleased:false});
 assert.equal((await registry.find({jobId:'new'})).status,'connecting');
 assert.equal((await registry.find({jobId:'playing'})).requestId,'new-request');
 assert.equal((await registry.find({jobId:'playing'})).text,'Texto editado');
 assert.equal((await registry.find({jobId:'mic'})).text,'Confirmado');
 assert.equal((await registry.find({jobId:'mic'})).partialText,'Provisório');
 assert.deepEqual(e.history(),before);
});

test('fronteiras do transcript sobrevivem ao worker, chegam ao editor e rejeitam offsets inválidos',async()=>{
 const e=environment(),r=e.registry;
 await r.start(job('boundaries','STT',{editorDelivery:true}),'start-stt');
 await r.event({jobId:'boundaries',event:'stt-segment',eventSeq:1,confirmedText:'Um. Dois.',textBoundaries:[[1,3],[2,9]]});
 assert.deepEqual((await r.find({jobId:'boundaries'})).textBoundaries,[[1,3],[2,9]]);
 const restored=GlobalJobs.create(e.services);
 assert.deepEqual((await restored.find({jobId:'boundaries'})).textBoundaries,[[1,3],[2,9]]);
 await restored.event({jobId:'boundaries',event:'stt-partial',eventSeq:2,confirmedText:'Um. Dois.',textBoundaries:[[1,30]]});
 assert.deepEqual((await restored.find({jobId:'boundaries'})).textBoundaries,[[1,3],[2,9]]);
 const flow=backgroundEnvironment();
 await flow.run('STT_LIVE_START',{jobId:'editor-boundaries',editorDelivery:true,distributed:true,chunked:true,realtime:true});
 await flow.run('LIVE_OFFSCREEN_EVENT',{jobId:'editor-boundaries',event:'stt-segment',eventSeq:1,text:'Um.',confirmedText:'Um.',textBoundaries:[[1,3]]},{url:'chrome-extension://test/offscreen.html'});
 for(let i=0;i<10;i++)await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(JSON.parse(JSON.stringify(flow.sent.find(packet=>packet.message?.editorDelivery)?.message.payload.textBoundaries)),[[1,3]]);
});

test('Lens mantém modo e persona de leitura no histórico e na reabertura',async()=>{
 const e=environment(),r=e.registry;
 await r.start(job('lens-history','TTS',{source:'lens',lensMode:'interpret'}));
 await r.selectionResult({jobId:'lens-history',text:'Análise completa.',lensReadingInstruction:'Voz guardada.'});
 await r.preparePlayback({jobId:'lens-history',requestId:'audio'});
 await r.event({jobId:'lens-history',requestId:'audio',event:'ended',eventSeq:1});
 const entry=e.history().recentItems[0];assert.equal(entry.source,'lens');assert.equal(entry.lensMode,'interpret');assert.equal(entry.lensReadingInstruction,'Voz guardada.');
 const reopened=GlobalJobs.create({...e.services,storage:{get:async()=>({}),set:async()=>{}}});
 const state=await reopened.reopen('lens-history'),restored=state.jobs[0];assert.equal(restored.source,'lens');assert.equal(restored.lensMode,'interpret');assert.equal(restored.lensReadingInstruction,'Voz guardada.');assert.equal(restored.text,'Análise completa.');
});

test('Popup mantém a aba de origem após mudança de foco; mostrar e ocultar não são globais',async()=>{
 const e=backgroundEnvironment(),other={tab:{id:2},frameId:0,documentId:'two',url:'https://two.test'};let active=2,queries=0;
 e.context.chrome.tabs.query=async()=>{queries++;return[{id:active}]};e.context.chrome.runtime.getContexts=async()=>[{windowId:20}];
 for(const sender of [e.original,other])await e.run('HUD_GLOBAL_GET',{},sender);
 const popup={url:'chrome-extension://test/popup.html',documentId:'popup-two'};
 await e.run('HUD_GLOBAL_GET',{},popup);active=1;
 await e.run('HUD_GLOBAL_UI_SET',{toggleVisible:true},popup);assert.equal((await e.run('HUD_GLOBAL_GET',{},other)).state.visible,true);assert.equal((await e.run('HUD_GLOBAL_GET',{},e.original)).state.visible,false);
 await e.run('HUD_GLOBAL_UI_SET',{toggleVisible:true},popup);assert.equal((await e.run('HUD_GLOBAL_GET',{},other)).state.visible,false);assert.equal(queries,1);
});

test('migração de tamanho usa local, remove apenas size legado e mantém apresentação por aba',async()=>{
 const key=GlobalJobs.STORAGE_KEY,sessionData={[key]:{revision:1,visible:false,minimized:false,jobs:[],tabHud:{1:{visible:true,minimized:false,documentId:'one',size:{width:510,height:610}},2:{visible:false,minimized:true,documentId:'two',size:{width:620,height:720}}}}};
 const e=backgroundEnvironment({sessionData}),local={};e.context.chrome.storage.local={get:async()=>({...local}),set:async values=>Object.assign(local,structuredClone(values))};e.context.chrome.tabs.query=async()=>[{id:1}];
 await e.run('HUD_GLOBAL_GET',{}, {tab:{id:1},frameId:0,documentId:'one',url:'https://one.test'});
 assert.deepEqual(local.hudSize,{width:510,height:610});assert.equal('size'in sessionData[key].tabHud[1],false);assert.equal('size'in sessionData[key].tabHud[2],false);
 assert.equal(sessionData[key].tabHud[1].visible,true);assert.equal(sessionData[key].tabHud[2].minimized,true);assert.equal(sessionData[key].tabHud[2].documentId,'two');
});
test('preferência global existente vence legado e resize publica em local sem guardar size por aba',async()=>{
 const key=GlobalJobs.STORAGE_KEY,e=backgroundEnvironment({sessionData:{[key]:{revision:1,visible:false,minimized:false,jobs:[],tabHud:{1:{visible:true,minimized:false,documentId:'one',size:{width:510,height:610}}}}}}),local={hudSize:{width:700,height:800}};
 e.context.chrome.storage.local={get:async()=>structuredClone(local),set:async v=>Object.assign(local,structuredClone(v))};const sender={tab:{id:1},frameId:0,documentId:'one',url:'https://one.test'};
 await e.run('HUD_GLOBAL_GET',{},sender);assert.deepEqual(local.hudSize,{width:700,height:800});
 const changed=await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',size:{width:600,height:650}},sender);assert.equal(changed.success,true);assert.deepEqual(local.hudSize,{width:600,height:650});assert.equal(changed.state.size,undefined);assert.equal(changed.state.visible,true);
 const invalid=await e.run('HUD_GLOBAL_UI_SET',{scope:'tab',size:{width:-1,height:650}},sender);assert.equal(invalid.success,false);assert.deepEqual(local.hudSize,{width:600,height:650});
});
test('falha ao salvar migração preserva as dimensões legadas na sessão',async()=>{
 const key=GlobalJobs.STORAGE_KEY,sessionData={[key]:{revision:1,visible:false,minimized:false,jobs:[],tabHud:{1:{visible:true,minimized:false,documentId:'one',size:{width:510,height:610}}}}},e=backgroundEnvironment({sessionData});
 e.context.chrome.storage.local={get:async()=>({}),set:async()=>{throw Error('fixture storage failure')}};
 await e.run('HUD_GLOBAL_GET',{}, {tab:{id:1},frameId:0,documentId:'one',url:'https://one.test'});assert.deepEqual(sessionData[key].tabHud[1].size,{width:510,height:610});
});

test('Parar tudo despacha com snapshot pendente e repete liberação da origem sem liberar o microfone cedo',async()=>{
 const sender={url:'chrome-extension://test/offscreen.html'};
 let opened,releaseSnapshot,releaseMic=false,cancels=0,stopCalls=0;
 const environment=backgroundEnvironment({stopAll:async()=>{stopCalls++;return true;},
  cancelReply:jobId=>{cancels++;return {success:true,jobId,microphoneReleased:releaseMic};}});
 await environment.run('STT_LIVE_START',{jobId:'test-stop',editorDelivery:true});
 const snapshotStarted=new Promise(resolve=>{opened=resolve;});
 const resumed=backgroundEnvironment({sessionData:structuredClone(environment.sessionData),runtimeJobs:environment.runtimeJobs,
  stopAll:async()=>{stopCalls++;return true;},cancelReply:jobId=>{cancels++;return {success:true,jobId,microphoneReleased:releaseMic};},
  snapshotReply:()=>new Promise(resolve=>{releaseSnapshot=resolve;opened();})});
 const event=resumed.run('LIVE_OFFSCREEN_EVENT',{jobId:'test-stop',eventSeq:1,event:'stt-partial',text:'Texto'},sender);
 await snapshotStarted;
 const stopping=await resumed.run('HUD_GLOBAL_PANIC',{});
 assert.equal(stopCalls,1);
 assert.equal(stopping.state.jobs[0].status,'cancelling');
 assert.equal(stopping.pending,true);
 assert.equal(stopping.state.jobs[0].microphoneReleased,false);
 releaseSnapshot({success:true,jobs:[]});
 await event;
 const blocked=await resumed.run('STT_CAPTURE_RESERVE',{jobId:'blocked'});
 assert.equal(blocked.code,'STT_CAPTURE_BUSY');
 releaseMic=true;
 const until=Date.now()+3000;
 while(resumed.sessionData[GlobalJobs.STORAGE_KEY].jobs.find(job=>job.jobId==='test-stop').status!=='cancelled'){
  assert.ok(Date.now()<until);
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.ok(cancels>=2);
 assert.equal(stopCalls,1,'recuperação da origem não encerra o offscreen novamente');
 assert.equal((await resumed.run('STT_CAPTURE_RESERVE',{jobId:'new-after-stop'})).success,true);
});
