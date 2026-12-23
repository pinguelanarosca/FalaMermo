'use strict';
// Chrome MV3 real, perfil descartável, microfone virtual e respostas WebSocket controladas.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const http=require('node:http');
const root=path.resolve(__dirname,'..'),out=fs.mkdtempSync(path.join(os.tmpdir(),'falamermo-options-glass-')),checks=[],pending=new Map();let chrome,serial=0,buffer='';
const hudPageServer=http.createServer((_request,response)=>{
 response.setHeader('Content-Type','text/html; charset=utf-8');
 response.end('<!doctype html><title>HUD · Teste local</title><main>Transparência das Opções isolada do HUD</main>');
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function call(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},20000);pending.set(id,{resolve,reject,timer});chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');});}
async function evaluate(session,expression){const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true},session);if(r.exceptionDetails)throw Error(r.result.description||r.exceptionDetails.text);return r.result.value;}
async function until(label,fn){for(let i=0;i<250;i++){const r=await fn();if(r)return r;await sleep(30);}throw Error('Não observado: '+label);}
async function attach(id){return(await call('Target.attachToTarget',{targetId:id,flatten:true})).sessionId;}
function pass(label){checks.push(label);console.log('PASS '+label);}
function providerFixture() {
 const NativeAudioContext=globalThis.AudioContext;
 if(NativeAudioContext)globalThis.AudioContext=class extends NativeAudioContext{
  constructor(options){super({...options,sinkId:{type:'none'}});}
 };
 globalThis.fixtureWire={tts:[],stt:[],transform:[],lens:[]};
 const pcm=new Int16Array(4*24000);
 for(let i=0;i<pcm.length;i++)pcm[i]=Math.sin(i*Math.PI*440/24000)*3000;
 const bytes=new Uint8Array(pcm.buffer);
 let rawAudio='';
 for(let i=0;i<bytes.length;i+=8192)rawAudio+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const audio={inlineData:{mimeType:'audio/pcm;rate=24000',data:btoa(rawAudio)}};
 globalThis.WebSocket=class{
  readyState=0;bufferedAmount=0;
  constructor(){queueMicrotask(()=>{this.readyState=1;this.onopen?.();});}
  dispatch(packet){if(this.readyState===1)this.onmessage?.({data:JSON.stringify(packet)});}
  turn(content){this.dispatch({serverContent:{...content,turnComplete:true,interactionStatus:'IDLE'}});}
  send(raw){
   const packet=JSON.parse(raw);
   if(packet.setup){
    this.setup=packet.setup;
    if(this.setup.inputAudioTranscription)fixtureWire.stt.push({setup:this.setup,pcm:0});
    this.dispatch({setupComplete:{}});
    return;
   }
   if(this.setup.inputAudioTranscription){
    if(packet.realtimeInput?.audio)fixtureWire.stt.at(-1).pcm++;
    if(packet.realtimeInput?.activityEnd||packet.realtimeInput?.audioStreamEnd){
     queueMicrotask(()=>this.dispatch({serverContent:{inputTranscription:{text:'Resultado reconhecido.'}}}));
    }
    return;
   }
   const parts=packet.clientContent?.turns?.[0]?.parts;
   if(!parts)return;
   if(parts[0].inlineData){
    fixtureWire.lens.push({setup:this.setup,parts,socket:this});
   }else if(parts[0].text.startsWith('{"textToNarrate":')){
    fixtureWire.tts.push({setup:this.setup,parts});
    queueMicrotask(()=>this.turn({modelTurn:{parts:[audio]}}));
   }else{
    fixtureWire.transform.push({setup:this.setup,parts});
    queueMicrotask(()=>this.turn({outputTranscription:{text:'Resultado transformado.'}}));
   }
  }
  close(){this.readyState=3;}
 };
}
function fixtureExtension(){
 const extension=path.join(out,'extension');
 fs.mkdirSync(extension);
 for(const name of fs.readdirSync(root))if(/\.(js|html|css|json)$/.test(name))fs.copyFileSync(path.join(root,name),path.join(extension,name));
 for(const directory of ['icons','vad-assets'])fs.cpSync(path.join(root,directory),path.join(extension,directory),{recursive:true});
 fs.writeFileSync(path.join(extension,'options-provider-fixture.js'),'('+providerFixture.toString()+')();');
 const background=path.join(extension,'background.js'),offscreen=path.join(extension,'offscreen.html');
 const audioScript=path.join(extension,'offscreen.js');
 fs.writeFileSync(audioScript,fs.readFileSync(audioScript,'utf8').replace(
  'function startTts(payload){',
  `function startTts(payload){
   globalThis.fixturePlayerState=()=>[...jobs.values()].map(({player,payload})=>({
    pitch:payload.pitchMultiplier,rate:player.rate,bass:player.filters?.[0].gain.value,
    impulse:player.convolver?.buffer.duration,context:player.ctx.state,
   }));`,
 ));
 fs.writeFileSync(background,"import './options-provider-fixture.js';\n"+fs.readFileSync(background,'utf8'));
 fs.writeFileSync(offscreen,fs.readFileSync(offscreen,'utf8').replace('<body>','<body><script src="options-provider-fixture.js"></script>'));
 const manifestPath=path.join(extension,'manifest.json');
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 manifest.host_permissions.push('http://127.0.0.1/*');
 fs.writeFileSync(manifestPath,JSON.stringify(manifest));
 return extension;
}
function fixtureMicrophone(){
 const voice=fs.readFileSync(path.join(__dirname,'vad-go-sintetico.pcm'));
 const pcm=Buffer.concat([Buffer.alloc(16000),voice,Buffer.alloc(18000),voice,Buffer.alloc(16000)]);
 const header=Buffer.alloc(44);
 header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);
 header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
 header.writeUInt32LE(16000,24);header.writeUInt32LE(32000,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);
 header.write('data',36);header.writeUInt32LE(pcm.length,40);
 const file=path.join(out,'microphone.wav');
 fs.writeFileSync(file,Buffer.concat([header,pcm]));
 return file;
}
function startChrome(microphone){
 buffer='';
 chrome=spawn(process.env.FALAMERMO_CHROME||'/opt/google/chrome/chrome',[
  '--headless','--no-sandbox','--no-first-run','--disable-dev-shm-usage','--remote-debugging-pipe','--enable-unsafe-extension-debugging',
  '--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',
  '--use-file-for-fake-audio-capture='+microphone,'--user-data-dir='+path.join(out,'profile'),'about:blank',
 ],{stdio:['ignore','ignore','pipe','pipe','pipe']});
 chrome.stderr.pipe(fs.createWriteStream(path.join(out,'chrome.log'),{flags:'a'}));
 chrome.stdio[4].on('data',chunk=>{buffer+=chunk;let at;while((at=buffer.indexOf('\0'))>=0){const m=JSON.parse(buffer.slice(0,at));buffer=buffer.slice(at+1);const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}}});
}
async function stopChrome(){
 if(!chrome||chrome.exitCode!==null)return;
 const exit=new Promise(resolve=>chrome.once('exit',resolve));
 try{await call('Browser.close');}catch{chrome.kill();}
 await exit;
}
(async()=>{try{
 const extension=fixtureExtension(),microphone=fixtureMicrophone();
 await new Promise(resolve=>hudPageServer.listen(0,'127.0.0.1',resolve));
 const hudUrl='http://127.0.0.1:'+hudPageServer.address().port+'/';
 startChrome(microphone);
 const version=await call('Browser.getVersion');console.log(version.product);
 const loaded=await call('Extensions.loadUnpacked',{path:extension}),base='chrome-extension://'+loaded.id+'/';
 const targetFor=async(url)=>(await call('Target.getTargets')).targetInfos.find(t=>t.url===base+url);
 let worker=await attach((await until('worker',()=>targetFor('background.js'))).targetId);
 const service=expression=>evaluate(worker,expression);
 await until('worker inicializado',()=>service('typeof TaskArchive!=="undefined"'));
 await until('armazenamento inicializado',()=>service('chrome.storage.local.get("agents").then(s=>s.agents?.activeAgentId==="narrator")'));
 // Keep the document available for CDP inspection between completed operations.
 await service('chrome.offscreen.closeDocument=async()=>{}');
 await service(`(async()=>{
   const now=Date.now();
   await chrome.storage.local.set({
    api:{apiKey:'fixture-local',apiKeys:['fixture-local']},
    agents:{activeAgentId:'legacy',favoriteAgentIds:['legacy','translator'],customAgents:[{metadata:{id:'legacy',name:'Agente anterior',description:'Voz personalizada.',color:'#ea735e',icon:'AudioLines',isBuiltIn:false,extra:'preservar'},voice:{preferredVoice:'Kore',rateMultiplier:2.4},instructions:{ttsSystemInstruction:'Orientação anterior.',sttFormattingInstruction:'Preserve siglas.'},modelPreferences:{ttsModelId:'gemini-3.8-flash-tts'},ttsConfig:{modelSettings:{'gemini-3.8-flash-tts':{emotion:'Tom anterior',instruction:'Orientação específica do perfil.'},'gemini-2.5-flash-preview-tts':{instruction:'Perfil legado independente.'}}}}],futurePreference:true},
    ui:{theme:'dark',dictationInsertion:'final'},sttVadDetector:'hybrid',
    hudTransparency:55,hudContentTransparency:75,
    history:{enabled:true,maxEntries:50,retentionDays:365,recentItems:[
     {id:'tts-old',type:'tts',text:'Narração registrada com texto completo.',previewText:'Narração registrada',timestamp:now-20,status:'success',agentId:'legacy'},
     {id:'stt-old',type:'stt',text:'Uma transcrição anterior.',timestamp:now-10,agentId:'legacy',status:'success',sttMode:'SMART'},
     {id:'lens-old',type:'vision',previewText:'Uma análise anterior com apenas prévia.',timestamp:now-30,status:'success'}
    ]},
    logs:{enabled:true,items:[{level:'info',source:'TTS',operation:'fixture',message:'Evento local de teste',timestamp:now}]},
    personalUnknown:{preserved:true},
   });
   const archive=TaskArchive.getDefault();
   await archive.putTask({jobId:'11111111-1111-4111-8111-111111111111',type:'TTS',status:'completed',text:'Texto arquivado de teste.',origin:{tabId:0,frameId:0,page:'options.html'},createdAt:now-3024000000,updatedAt:now-3023999000,progress:{}});
   await archive.archiveRecovery({jobId:'fixture-recovery',state:'completed',bytes:320,createdAt:1,packetCount:1},[{jobId:'fixture-recovery',packetSequence:1,pcm:new Uint8Array(320).buffer}]);
 })()`);
 const target=await call('Target.createTarget',{url:base+'options.html'});
 let page=await attach(target.targetId);
 const view=expression=>evaluate(page,expression);
 const viewport=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false},page);
 await viewport(1440,1000);
 await until('Opções inicializadas',()=>view('document.querySelector("#storageBadge")?.textContent.startsWith("Armazenamento local")'));
 if(process.env.FALAMERMO_LAB_GLASS_ONLY){
  const read=()=>view(`(()=>{
   const read=selector=>{const style=getComputedStyle(document.querySelector(selector));return{
    background:style.backgroundImage,border:style.borderColor,shadow:style.boxShadow,color:style.color}};
   return {card:read('#labConfig .lab-inner-glass'),field:read('#ttsInstruction'),
    button:read('#lab-tab-tts'),step:document.querySelectorAll('#agentCarousel [data-agent-step]').length,
    panel:getComputedStyle(document.querySelector('#optionsGlassPanel .lab-glass-controls')).display};
  })()`);
  const slider=(id,value)=>view(`(()=>{const input=document.getElementById('${id}');input.value=${value};
   input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await view('document.querySelector("#optionsGlassToggle").click()');
  assert.equal((await read()).panel,'block');
  assert.equal((await read()).step,0);
  const center=()=>view('document.querySelector(".agent-carousel-card[aria-pressed=true]").dataset.agentId');
  await view('document.querySelector("#optionsGlassToggle").click();document.querySelector("#agentCarouselTrack").focus()');
  const initial=await center();
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39},page);
  await until('carrossel navegável sem setas laterais',async()=>await center()!==initial);
  const compareStyle=(a,b)=>{assert.equal(a.border,b.border);assert.equal(a.shadow,b.shadow);assert.equal(a.color,b.color);};
  await slider('labContainerTransparency',0);await slider('labElementTransparency',0);
  const opaque=await read();
  await slider('labContainerTransparency',100);
  const noCardFill=await read();
  assert.notEqual(noCardFill.card.background,opaque.card.background);
  assert.equal(noCardFill.field.background,opaque.field.background);
  assert.equal(noCardFill.button.background,opaque.button.background);
  compareStyle(noCardFill.card,opaque.card);
  await slider('labElementTransparency',100);
  const clear=await read();
  assert.equal(clear.card.background,noCardFill.card.background);
  assert.notEqual(clear.field.background,opaque.field.background);
  assert.notEqual(clear.button.background,opaque.button.background);
  compareStyle(clear.field,opaque.field);compareStyle(clear.button,opaque.button);
  const keys='["labContainerTransparency","labElementTransparency","hudTransparency","hudContentTransparency"]';
  await until('preferências independentes persistidas',async()=>await service('chrome.storage.local.get('+keys+').then(v=>v.labContainerTransparency===100&&v.labElementTransparency===100&&v.hudTransparency===55&&v.hudContentTransparency===75)'));
  await call('Page.reload',{},page);
  await until('transparências reaplicadas no reload',()=>view(`document.querySelector('#workspace-panel-agents')?.style.getPropertyValue('--lab-element-transparency')==='1'&&document.querySelector('#workspace-panel-agents')?.style.getPropertyValue('--lab-container-transparency')==='1'`));
  await viewport(360,700);
  await view('document.querySelector("#optionsGlassToggle").click()');
  assert.equal(await view(`(()=>{const r=document.querySelector('#optionsGlassPanel').getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth;})()`),true);
  const shot=await call('Page.captureScreenshot',{format:'png'},page);
  fs.writeFileSync(path.join(out,'agente-lab-360.png'),Buffer.from(shot.data,'base64'));
  await until('Central inicializada',()=>view('typeof document.querySelector("#refreshStorageOverview")?.onclick==="function"'));
  await view("showOptionsArea('history');document.querySelector('#refreshStorageOverview').click()");
  await until('Central apresenta o inventário',()=>view('document.querySelectorAll("#storageOverviewData dd").length===6||document.querySelector("#storageOverviewStatus").textContent.startsWith("Não")'));
  assert.equal(await view('document.querySelectorAll("#storageOverviewData dd").length'),6,await view('document.querySelector("#storageOverviewStatus").textContent'));
  const overview=await view('document.querySelector("#storageOverviewData").textContent');
  assert.match(overview,/1 arquivadas/);
  assert.match(overview,/Sem documento de áudio ativo/);
  assert.match(overview,/informados pelo Chrome/);
  assert.equal(await view('document.querySelector("#storageTtsCacheMiB").valueAsNumber'),64);
  await view('document.querySelector("#storageTtsCacheMiB").value=48;document.querySelector("#saveStorageTtsCache").click()');
  await until('limite configurável de TTS salvo',()=>service('chrome.storage.local.get("storageTtsCacheMiB").then(r=>r.storageTtsCacheMiB===48)'));
  pass('Central de Armazenamento leu inventário local sem iniciar offscreen e persistiu o limite de TTS');
  const inventory=await service(`(async()=>{
   const databases=[];
   for(const {name,version} of await indexedDB.databases()){
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,version);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    const stores=await Promise.all([...db.objectStoreNames].map(store=>new Promise((resolve,reject)=>{
     const r=db.transaction(store).objectStore(store).count();r.onsuccess=()=>resolve([store,r.result]);r.onerror=()=>reject(r.error);
    })));
    db.close();databases.push({name,version,stores:Object.fromEntries(stores)});
   }
   return {databases,cacheCount:(await caches.keys()).length,localBytes:await chrome.storage.local.getBytesInUse(null),sessionBytes:await chrome.storage.session.getBytesInUse(null)};
  })()`);
  fs.writeFileSync(path.join(out,'inventario-perfil-teste.json'),JSON.stringify(inventory,null,2));
  pass('Agente Lab: transparências 0 e 100 independentes, bordas estáveis, persistência e navegação por teclado');
  console.log('Artefatos: '+out);
  return;
 }

 await view('window.testPageErrors=[];window.addEventListener("error",event=>window.testPageErrors.push(event.error?.stack||event.message));');
 const slideInProgress=()=>view('document.getAnimations().some(animation=>animation.id==="agent-carousel-slide")');
 const waitForSlides=()=>until('transição do carrossel concluída',async()=>!await slideInProgress());
 const click=async selector=>{
  await waitForSlides();
  const point=await view(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('Controle ausente');
   e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect();
   if(!r.width||!r.height)throw Error('Controle oculto: '+e.id);return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1},page);
 };
 const set=(id,value,event='input')=>view(`(()=>{const e=document.getElementById(${JSON.stringify(id)});
   if(e.type==='checkbox')e.checked=${JSON.stringify(value)};else e.value=${JSON.stringify(value)};
   e.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`);
 const shot=async (name,full=false)=>{
  await view('scrollTo({top:0,behavior:"instant"})');await sleep(90);
  const layout=full?await call('Page.getLayoutMetrics',{},page):null;
  const clip=layout?{x:0,y:0,width:layout.cssLayoutViewport.clientWidth,height:layout.cssContentSize.height,scale:1}:undefined;
  const r=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:full,clip},page);
  fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));
 };
 const shotRegion=async (name,selector)=>{
  const clip=await view(`(()=>{
   const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
   return {x:r.x+scrollX-12,y:r.y+scrollY-6,width:r.width+24,height:r.height+12,scale:1};
  })()`);
  const r=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip},page);
  fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));
 };
 const workspace=area=>click('[data-workspace='+area+']');
 const technical=async area=>{await workspace('technical');await click('[data-tab='+area+']');};
 const content=id=>view('document.getElementById('+JSON.stringify(id)+').textContent');
 const waitText=(id,part)=>until(id+' · '+part,async()=>String(await content(id)).includes(part));
 const glassMaterial=selector=>view(`(()=>{
  const style=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
  const stops=[...style.backgroundImage.matchAll(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/g)];
  return {alphas:stops.map(stop=>Number(stop[4]??1)),neutral:stops.every(([,r,g,b])=>r===g&&g===b),
   blur:style.backdropFilter,opacity:style.opacity};
 })()`);
 const canvas=await glassMaterial('html');
 const shell=await glassMaterial('#labConfig');
 const inner=await glassMaterial('#agentNarration .lab-inner-glass');
 assert.deepEqual(await glassMaterial('.glass-header'),shell);
 const ambientAlphas=canvas.alphas.filter(alpha=>alpha>0);
 assert.ok(canvas.neutral&&ambientAlphas.length>=3&&ambientAlphas.every(alpha=>alpha<.2));
 assert.ok(shell.neutral&&inner.neutral);
 assert.equal(shell.blur,'blur(14px)');assert.equal(inner.blur,'none');
 assert.equal(shell.opacity,'1');assert.equal(inner.opacity,'1');
 assert.equal(shell.alphas.length,2);assert.equal(inner.alphas.length,2);
 assert.deepEqual(shell.alphas,[.19,.14]);
 assert.deepEqual(inner.alphas,[.34,.30]);
 for(const index of [0,1]){
  const outerAlpha=shell.alphas[index],innerAlpha=inner.alphas[index];
  assert.ok(outerAlpha>0&&outerAlpha<innerAlpha);
  const combined=outerAlpha+(1-outerAlpha)*innerAlpha;
  assert.ok(outerAlpha<=.28&&combined>innerAlpha&&combined<=.60);
 }
 pass('fundo grafite e dois vidros neutros, com desfoque externo e densidade interna por composição');
 assert.deepEqual(await view('[...document.querySelectorAll("[data-workspace]")].map(e=>e.textContent)'),['Agente Lab','Activity Center','Central Técnica']);
 await shot('agente-lab',true);
 const glassKeys=['optionsStructureTransparency','optionsInteriorTransparency'];
 const glassSettings=()=>view(`${JSON.stringify(glassKeys)}.map(id=>document.getElementById(id).valueAsNumber)`);
 const storedGlass=()=>service(`chrome.storage.local.get(${JSON.stringify(glassKeys)})`);
 assert.deepEqual(await glassSettings(),[81,66]);
 assert.deepEqual(await storedGlass(),{});
 const popupTarget=await call('Target.createTarget',{url:base+'popup.html'}),popup=await attach(popupTarget.targetId);
 const readPopup=(expression,session=popup)=>evaluate(session,expression);
 const popupAgent=(session=popup)=>readPopup('document.querySelector(".popup-agent-card[aria-pressed=true]")?.dataset.agentId',session);
 const popupStep=(direction,session=popup)=>readPopup(`document.querySelector('[data-agent-step="${direction}"]').click()`,session);
 await until('agente personalizado central no Popup',async()=>await popupAgent()==='legacy');
 const secondaryTarget=await call('Target.createTarget',{url:base+'popup.html',newWindow:true});
 const secondaryPopup=await attach(secondaryTarget.targetId);
 assert.notEqual((await call('Browser.getWindowForTarget',{targetId:secondaryTarget.targetId})).windowId,
  (await call('Browser.getWindowForTarget',{targetId:popupTarget.targetId})).windowId);
 await until('agente ativo na segunda janela',async()=>await popupAgent(secondaryPopup)==='legacy');
 const hudTarget=await call('Target.createTarget',{url:hudUrl}),hudPage=await attach(hudTarget.targetId);
 const hudMaterial=()=>evaluate(hudPage,`(()=>{
  const hud=document.querySelector('#ext-tts-stt-host')?.shadowRoot?.querySelector('.ext-hud-card');
  if(hud?.dataset.transparency!=='55'||hud.dataset.contentTransparency!=='75')return false;
  const computed=getComputedStyle(hud);
  return {structure:hud.dataset.transparency,interior:hud.dataset.contentTransparency,
   panel:computed.getPropertyValue('--hud-panel-alpha'),card:computed.getPropertyValue('--hud-card-alpha'),
   glass:getComputedStyle(hud.querySelector('.ext-hud-panel>.ext-hud-glass')).backgroundColor};
 })()`);
 const beforeHud=await until('materiais personalizados no HUD',hudMaterial);
 const popupMaterial=()=>evaluate(popup,`(()=>{
  const a=document.querySelector('#hud-transparency'),b=document.querySelector('#hud-content-transparency');
  if(!a||!b)return false;
  return {structure:a.value,interior:b.value,panel:getComputedStyle(document.querySelector('.popup-appearance')).backgroundImage,
   optionsPanel:!!document.querySelector('#optionsGlassPanel')};
 })()`);
 await until('valores do HUD no Popup',async()=>{const values=await popupMaterial();return values?.structure==='55'&&values.interior==='75';});
 const beforePopup=await popupMaterial();
 const beforeAgents=await service('chrome.storage.local.get("agents").then(s=>s.agents)');
 const hudSetting=expression=>evaluate(hudPage,`(()=>{const root=document.querySelector("#ext-tts-stt-host").shadowRoot;return ${expression}})()`);
 const hudAgent='root.querySelector("[data-quick-setting=activeAgentId]")';
 const hudTabId=await service(`chrome.tabs.query({url:${JSON.stringify(hudUrl)}}).then(tabs=>tabs[0].id)`);
 await service(`chrome.tabs.sendMessage(${hudTabId},{type:'TOGGLE_HUD'})`);
 await until('HUD visível antes de usar configurações rápidas',()=>hudSetting('!root.querySelector(".ext-hud-card").classList.contains("hidden")'));
 await hudSetting('root.querySelector("#ext-btn-quick-settings").click()');
 await until('agente no seletor do HUD',()=>hudSetting(hudAgent+'.dataset.value==="legacy"'));
 await popupStep(1,secondaryPopup);
 await until('Popup em outra janela atualiza o HUD e o primeiro Popup',async()=>await popupAgent()==='narrator'&&
  await hudSetting(hudAgent+'.dataset.value==="narrator"'));
 assert.equal(await view('selectedAgentId===newAgentDraftId'),true);
 await hudSetting(hudAgent+'.querySelector("[data-direction=\\"-1\\"]").click()');
 await until('HUD atualiza dois Popups em janelas distintas',async()=>await popupAgent()==='legacy'&&await popupAgent(secondaryPopup)==='legacy');
 await call('Page.bringToFront',{},popup);
 const point=await readPopup(`(()=>{const r=document.querySelector(".popup-agent-card[aria-pressed=true]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1},popup);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x-44,y:point.y,buttons:1},popup);
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x-44,y:point.y,button:'left',clickCount:1},popup);
 await until('arraste circula do último ao primeiro',async()=>await popupAgent()==='narrator'&&await popupAgent(secondaryPopup)==='narrator');
 await popupStep(-1);
 await until('estado original restaurado',async()=>await popupAgent(secondaryPopup)==='legacy');
 assert.deepEqual(await service('chrome.storage.local.get("agents").then(s=>s.agents)'),beforeAgents);
 await call('Target.closeTarget',{targetId:secondaryTarget.targetId});
 pass('Popup e HUD sincronizam entre janelas; setas e arraste circular preservam o rascunho e as preferências');
 await call('Page.bringToFront',{},page);
 const isGlassOpen=()=>view('document.querySelector("#optionsGlassPanel").matches(":popover-open")');
 const pageLayout=()=>view(`['.header-inner','#optionsContent','#labConfig'].map(selector=>{
  const r=document.querySelector(selector).getBoundingClientRect();
  return [r.x,r.y,r.width,r.height];
 })`);
 const closedLayout=await pageLayout();
 assert.equal(await isGlassOpen(),false);
 await click('#optionsGlassToggle');
 assert.equal(await isGlassOpen(),true);
 assert.deepEqual(await pageLayout(),closedLayout);
 await shot('transparencia-padrao');
 await click('#optionsGlassToggle');
 assert.equal(await isGlassOpen(),false);
 assert.deepEqual(await pageLayout(),closedLayout);
 await click('#optionsGlassToggle');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27},page);
 assert.equal(await isGlassOpen(),false);
 await click('#optionsGlassToggle');
 assert.equal(await isGlassOpen(),true);
 const rangeKey=async(id,key)=>{
  await view(`document.getElementById(${JSON.stringify(id)}).focus()`);
  for(const type of ['rawKeyDown','keyUp']){
   await call('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:key==='End'?35:36},page);
  }
 };
 await rangeKey(glassKeys[0],'Home');
 assert.equal(await content(glassKeys[0]+'Value'),'0%');
 assert.deepEqual((await glassMaterial('#labConfig')).alphas,[1,1]);
 assert.deepEqual(await glassMaterial('#agentNarration .lab-inner-glass'),inner);
 await rangeKey(glassKeys[1],'Home');
 assert.deepEqual((await glassMaterial('#agentNarration .lab-inner-glass')).alphas,[1,1]);
 await shot('transparencia-0');
 await set(glassKeys[0],50);
 assert.deepEqual(await glassSettings(),[50,0]);
 const middleShell=await glassMaterial('#labConfig');
 assert.equal(middleShell.alphas[0],.5);
 await set(glassKeys[1],50);
 assert.equal(await content(glassKeys[1]+'Value'),'50%');
 const middleInner=await glassMaterial('#agentNarration .lab-inner-glass');
 assert.equal(middleInner.alphas[0],.5);
 assert.deepEqual(await glassMaterial('#labConfig'),middleShell);
 assert.deepEqual(await glassMaterial('#panel-api > .card'),middleShell);
 assert.deepEqual(await glassMaterial('#liveEditor'),middleInner);
 assert.deepEqual(await glassMaterial('.activity-entry'),middleInner);
 await shot('transparencia-50');
 await rangeKey(glassKeys[0],'End');
 assert.deepEqual((await glassMaterial('#labConfig')).alphas,[0,0]);
 assert.deepEqual(await glassMaterial('#agentNarration .lab-inner-glass'),middleInner);
 await rangeKey(glassKeys[1],'End');
 assert.deepEqual((await glassMaterial('#agentNarration .lab-inner-glass')).alphas,[0,0]);
 await shot('transparencia-100');
 assert.deepEqual(await hudMaterial(),beforeHud);
 assert.deepEqual(await popupMaterial(),beforePopup);
 assert.deepEqual(await service('chrome.storage.local.get(["hudTransparency","hudContentTransparency"])'),{hudTransparency:55,hudContentTransparency:75});
 await call('Target.closeTarget',{targetId:hudTarget.targetId});
 await call('Page.bringToFront',{},page);
 if(!await isGlassOpen())await click('#optionsGlassToggle');
 await set(glassKeys[0],81);
 await set(glassKeys[1],66);
 await click('#optionsGlassToggle');
 assert.equal(await isGlassOpen(),false);
 assert.deepEqual(await glassMaterial('#labConfig'),shell);
 assert.deepEqual(await glassMaterial('#agentNarration .lab-inner-glass'),inner);
 pass('painel sobreposto, faixas 0–100 independentes e valores, fundos e desfoque de HUD/Popup preservados');
 await shotRegion('container-narracao','#agentNarration > .lab-inner-glass');
 await view('document.querySelector("[data-workspace=agents]").focus()');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39},page);
 assert.equal(await view('document.activeElement.dataset.workspace'),'activity');
 await workspace('agents');
 const agentSelector=id=>'.agent-carousel-card[data-agent-id='+JSON.stringify(id)+']';
 const center='.agent-carousel-card[aria-pressed=true]';
 const activeAgent=()=>view(`document.querySelector(${JSON.stringify(center)}).dataset.agentId`);
 const checkCarousel=async(id,count,reduced=false)=>{
  assert.deepEqual(await view('window.testPageErrors'),[]);
  if(reduced)assert.equal(await slideInProgress(),false);
  await waitForSlides();
  const cards=await view(`[...document.querySelectorAll('.agent-carousel-card')].map(card=>{
   const rect=card.getBoundingClientRect(),style=getComputedStyle(card),border=getComputedStyle(card,'::before');
   return {id:card.dataset.agentId,selected:card.getAttribute('aria-pressed')==='true',width:rect.width,x:rect.x,
    color:style.getPropertyValue('--agent-color'),animation:border.animationName};
  }).filter(card=>card.width>0)`);
  assert.equal(cards.length,count);
  assert.equal(cards[Math.floor(count/2)].id,id);
  assert.deepEqual(cards.filter(card=>card.selected).map(card=>card.id),[id]);
  assert.ok(cards.every(card=>card.animation===(card.selected&&!reduced?'fm-task-border-turn':'none')));
  const active=cards.find(card=>card.selected);
  assert.ok(cards.every(card=>card.selected||active.width>=card.width*1.13));
  assert.ok(cards.slice(1).every((card,index)=>card.x>cards[index].x+cards[index].width));
  assert.ok(Math.abs(active.x+active.width/2-(cards[0].x+cards.at(-1).x+cards.at(-1).width)/2)<2);
  return cards;
 };
 const actions=()=>view('["saveAgent","saveAsNew"].map(id=>!document.getElementById(id).disabled)');
 const first=await checkCarousel('',7);
 assert.equal(await view(`[...document.querySelectorAll('.agent-carousel-card')].every(card=>
  card.children.length===2&&card.querySelector('svg')&&card.textContent===card.title&&card.offsetHeight<=66)`),true);
 const newBorder=()=>view(`getComputedStyle(document.querySelector('.agent-carousel-card[data-agent-id=""]'),'::before').backgroundImage`);
 for(const color of ['52, 211, 153','248, 113, 113','96, 165, 250','250, 204, 21'])assert.ok((await newBorder()).includes(color));
 const angle=()=>view(`getComputedStyle(document.querySelector('${center}'),'::before').getPropertyValue('--fm-border-angle')`);
 const firstAngle=await angle();
 await until('brilho percorre o contorno do agente',async()=>await angle()!==firstAngle);
 assert.equal(await view('document.querySelectorAll("#agentCarousel [data-agent-step]").length'),0);
 const stepAgent=async direction=>{
  const key=direction>0?'ArrowRight':'ArrowLeft';
  await view('document.querySelector("#agentCarouselTrack").focus()');
  for(const type of ['keyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:direction>0?39:37},page);
 };
 assert.equal(first.find(card=>card.id==='narrator').color,'#a78bfa');
 assert.equal(first.find(card=>card.id==='legacy').color,'#ea735e');
 assert.equal(await view('document.querySelector("#agentCarousel").nextElementSibling.id'),'labConfig');
 assert.equal(await view('document.querySelector("#agentSelect, #createAgent, #duplicateAgent")'),null);
 assert.equal(await view('document.querySelector("#ttsInstruction").value'),'');
 assert.equal(await content('agentDirty'),'');
 assert.deepEqual(await actions(),[true,false]);
 const initialId=await view('selectedAgentId');
 await set('agentName','Meu rascunho');
 const mouse=await view(`(()=>{const r=document.querySelector('${center}').getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
 await call('Input.dispatchMouseEvent',{type:'mousePressed',...mouse,button:'left',buttons:1,clickCount:1},page);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',...mouse,x:mouse.x+70,buttons:1},page);
 assert.equal(await view('document.querySelector("#agentCarouselTrack").hasAttribute("data-dragging")'),true);
 assert.equal(await view('document.querySelector("#agentCarouselTrack").style.translate'),'56px');
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',...mouse,x:mouse.x+70,button:'left',clickCount:1},page);
 assert.ok(await view(`document.getAnimations().some(animation=>animation.id==='agent-carousel-slide'&&
  Math.abs(parseFloat(animation.effect.getKeyframes()[0].translate))>10)`));
 await checkCarousel('legacy',7);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39},page);
 await checkCarousel('',7);
 const trackPoint=await view(`(()=>{const r=document.querySelector('#agentCarouselTrack').getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+3};})()`);
 for(const type of ['mousePressed','mouseReleased'])await call('Input.dispatchMouseEvent',{type,...trackPoint,button:'left',clickCount:1},page);
 assert.equal(await view('document.activeElement.id'),'agentCarouselTrack');
 for(const [key,code] of [['ArrowRight',39],['ArrowRight',39],['ArrowLeft',37],['ArrowLeft',37]]){
  await call('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:code},page);
  await sleep(35);
 }
 assert.equal(await slideInProgress(),true);
 await checkCarousel('',7);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37},page);
 await checkCarousel('legacy',7);
 assert.equal(await view(`getComputedStyle(document.querySelector('.agent-carousel-card[data-agent-id=""]'),'::before').animationName`),'none');
 await stepAgent(1);
 await stepAgent(-1);await checkCarousel('legacy',7);
 assert.equal(await view('document.querySelector("#liveVoice").value'),'Kore');
 assert.match(await content('instruction-tts'),/Orientação específica do perfil/);
 assert.deepEqual(await actions(),[true,true]);
 await stepAgent(1);await checkCarousel('',7);
 assert.equal(await view('selectedAgentId'),initialId);
 assert.equal(await view('document.querySelector("#agentName").value'),'Meu rascunho');
 await view(`document.querySelector(${JSON.stringify(center)}).focus()`);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39},page);
 await checkCarousel('narrator',7);
 assert.deepEqual(await actions(),[false,true]);
 await click('[data-lab=save]');
 assert.equal(await activeAgent(),'narrator');
 const functions=await view(`[...document.querySelectorAll('[data-lab]')].map(card=>({
  visible:card.getBoundingClientRect().width>0,inside:card.closest('#labConfig')!==null,
  font:parseFloat(getComputedStyle(card).fontSize),animation:getComputedStyle(card,'::before').animationName,
  height:card.getBoundingClientRect().height,width:card.getBoundingClientRect().width
 }))`);
 assert.ok(functions.every(card=>card.visible&&card.inside&&card.font>13));
 assert.deepEqual(functions.map(card=>card.animation),['none','none','none','none','fm-task-border-turn']);
 assert.ok(functions.slice(0,4).every(card=>card.height<40&&functions[4].height>card.height*1.19&&functions[4].width>card.width*1.08));
 const forbidden=await view(`chrome.runtime.sendMessage({type:'OPTIONS_AGENT_WRITE',payload:{action:'save',
  id:'narrator',agent:currentAgent,expected:currentAgent}})`);
 assert.equal(forbidden.success,false);
 await click('#saveAsNew');await waitText('agentStatus','Agente salvo');
 const factoryCopy=await view('selectedAgentId');
 await view('window.confirm=()=>true');
 await click('#deleteAgent');await waitText('agentStatus','Agente excluído');
 assert.equal(await activeAgent(),'legacy');
 assert.equal(await service(`chrome.storage.local.get('agents').then(s=>s.agents.customAgents.some(a=>a.metadata.id===${JSON.stringify(factoryCopy)}))`),false);
 await click(agentSelector(''));
 await click('[data-lab=save]');
 await viewport(390,844);
 await checkCarousel('',3);
 await until('categoria selecionada visível após redimensionar',()=>view(`(()=>{
  const group=document.querySelector('#agentCategoryChoices').getBoundingClientRect();
  const item=document.querySelector('#agentCategory-choice').getBoundingClientRect();
  return item.left>=group.left&&item.right<=group.right;
 })()`));
 await shot('agente-lab-novo-mobile');
 await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1},page);
 const swipe=await view(`(()=>{
  const r=document.querySelector('#agentCarouselTrack').getBoundingClientRect();
  return {x:r.x+r.width/3,y:r.y+r.height/2};
 })()`);
 await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[swipe]},page);
 for(let step=1;step<=6;step++){
  await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:swipe.x+step*12,y:swipe.y}]},page);
  await sleep(30);
 }
 await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]},page);
 await until('gesto de toque seleciona agente anterior',async()=>await activeAgent()==='legacy');
 await call('Emulation.setTouchEmulationEnabled',{enabled:false},page);
 await waitForSlides();
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},page);
 await checkCarousel('legacy',3,true);
 await stepAgent(1);await checkCarousel('',3,true);
 await call('Emulation.setEmulatedMedia',{features:[]},page);
 await viewport(1440,1000);
 await click(agentSelector('legacy'));
 await click('[data-lab=tts]');
 pass('sete agentes centralizados no desktop, Novo na abertura, cores, navegação circular por clique, teclado e toque, movimento reduzido e função independente');
 const inventory=require('./options-controls-inventory.json')
  .filter(item=>!['removed','popup'].includes(item.newLocation)&&!['openChatGPT','agentSelect','agentAvatar','createAgent','duplicateAgent'].includes(item.id)).map(item=>item.id);
 assert.deepEqual(await view(`${JSON.stringify(inventory)}.filter(id=>!document.getElementById(id))`),[]);
 assert.equal(await view('Object.values(NARRATION_SUGGESTIONS).filter(values=>values.length===5).length'),12);
 const narration=await view(`(()=>{
  const choice=document.querySelector('#ttsPace-choice'),row=choice.closest('.choice-line');
  const voice=document.querySelector('.lab-voice .choice-line');
  const label=voice.querySelector('label').getBoundingClientRect(),selector=voice.querySelector('.choice-control').getBoundingClientRect();
  const section=voice.closest('.narration-heading').getBoundingClientRect();
  return {height:row.offsetHeight,font:parseFloat(getComputedStyle(choice).fontSize),
   voiceAbove:label.bottom<=selector.top,
   voiceCentered:Math.abs(label.x+label.width/2-selector.x-selector.width/2)<1&&
    Math.abs(selector.x+selector.width/2-section.x-section.width/2)<1};
 })()`);
 assert.ok(narration.height<=30&&narration.font===14.4&&narration.voiceAbove&&narration.voiceCentered);
 await click('#ttsPace-previous + output + button');
 assert.equal(await view('document.querySelector("#ttsPace").value'),'Lento');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft'},page);
 assert.equal(await view('document.querySelector("#ttsPace-choice").textContent'),'Sem preferência');
 const customBox=()=>view(`(()=>{
  const input=document.querySelector('#ttsPace'),extra=input.closest('.choice-extra'),field=input.closest('.field');
  return {inert:extra.inert,height:extra.offsetHeight,fieldHeight:field.offsetHeight,opacity:getComputedStyle(extra).opacity,
   font:parseFloat(getComputedStyle(input).fontSize)};
 })()`);
 const collapsed=await customBox();
 await click('#ttsPace-previous');
 assert.equal(await content('ttsPace-choice'),'Personalizado');
 await sleep(500);
 assert.deepEqual(await customBox(),collapsed);
 await click('#ttsPace-previous + output + button');
 await sleep(2550);
 assert.deepEqual(await customBox(),collapsed);
 const entry=await view('performance.now()');
 await click('#ttsPace-previous');
 await sleep(2600);
 assert.deepEqual(await customBox(),collapsed);
 await until('Personalizado abriu após o atraso',async()=>!(await customBox()).inert);
 assert.ok(await view('performance.now()')-entry>=3000);
 await until('entrada suave do campo',async()=>{const box=await customBox();return box.height>0&&box.opacity==='1';});
 assert.ok(Math.abs((await customBox()).font/narration.font-.95)<.01);
 await call('Input.insertText',{text:'Ritmo autoral com pausas breves'},page);
 assert.match(await content('instruction-tts'),/Orientação específica do perfil.*Ritmo autoral/s);
 await shot('agente-lab-personalizado',true);
 await click('#ttsPace-previous + output + button');
 assert.equal((await customBox()).inert,true);
 assert.ok((await customBox()).height>0);
 await until('campo recolhido sem ocupar espaço',async()=>{const box=await customBox();return box.height===0&&box.opacity==='0';});
 assert.deepEqual(await customBox(),collapsed);
 await shotRegion('personalizado-recolhido','#agentNarration .tts-direction-grid');
 await click('#ttsPace-previous');
 await until('texto personalizado retomado',async()=>!(await customBox()).inert);
 assert.equal(await view('document.querySelector("#ttsPace").value'),'Ritmo autoral com pausas breves');
 pass('voz central e tipografia; Personalizado abre em 3 s, cancela abertura, recolhe por completo e recupera o texto');
 await click('[data-lab=stt]');await set('sttInstruction','Transformação inicial.');
 await set('agentVocabulary','FalaMermo\nTEN');
 assert.ok(await view(`(()=>{
  const instruction=document.querySelector('#sttInstruction').getBoundingClientRect();
  const vocab=document.querySelector('#agentVocabulary').getBoundingClientRect();
  const text=document.querySelector('.stt-transform span').getBoundingClientRect();
  const box=document.querySelector('#liveSttTransform').getBoundingClientRect();
  return instruction.top===vocab.top&&instruction.height===vocab.height&&box.left>=text.right&&
   document.querySelector('#sttBuilder .choice-line').offsetHeight<=30;
 })()`));
 await click('[data-lab=interpret]');await set('lensInstruction','Interprete com contexto inicial.');
 assert.equal(await view('document.querySelector(\'[data-destination="lens"]\').contains(document.querySelector("#lensInstruction"))'),true);
 assert.equal(await view('getComputedStyle(document.querySelector(\'[data-destination="lens"]\')).getPropertyValue("--tone").trim()'),'#fb923c');
 await click('[data-lab=lens]');
 assert.ok(await view(`(()=>{
  const literal=document.querySelector('#lensReadingInstruction').getBoundingClientRect();
  const rows=[...document.querySelectorAll('.lens-grid .choice-line')];
  return literal.width>0&&rows.every(row=>row.offsetHeight<=30);
 })()`));
 const lensLine=()=>view(`(()=>{
  const line=document.querySelector('.lab-lens-output .choice-line');
  const r=line.getBoundingClientRect(),label=line.querySelector('label').getBoundingClientRect();
  const output=line.querySelector('output'),range=document.createRange();
  range.selectNodeContents(output);
  return {height:r.height,lines:range.getClientRects().length,inLine:label.right<=output.getBoundingClientRect().left,
   fits:line.scrollWidth<=line.clientWidth};
 })()`);
 const lensOriginal=await lensLine();
 assert.ok(lensOriginal.lines===1&&lensOriginal.inLine&&lensOriginal.fits);
 await click('#lensLiteralBuilder-order-previous + output + button');
 await click('#lensOutputLanguage-previous + output + button');
 await until('saída Lens compartilhada',()=>service('chrome.storage.local.get("ui").then(s=>s.ui.lensOutputLanguage==="pt-BR")'));
 assert.equal(await content('lensOutputLanguage-choice'),'Tradução PT-BR');
 assert.deepEqual(await lensLine(),lensOriginal);
 await shot('agente-lab-lens');
 assert.match(await content('instruction-lens'),/cada coluna/);
 await click('[data-lab=save]');
 assert.equal(await view('document.querySelector(".lab-bottom").getBoundingClientRect().height>0'),true);
 await click('#saveAsNew');
 await waitText('agentStatus','Agente salvo');
 const id=await view('currentAgent.metadata.id');
 assert.notEqual(id,'legacy');
 await click('#makeDefault');await waitText('agentStatus','definido como padrão');
 assert.equal(await service('chrome.storage.local.get("agents").then(s=>s.agents.activeAgentId)'),id);
 await until('Opções atualizam agente central do Popup',async()=>await popupAgent()===id);
 await set('agentDescription','Descrição atualizada');
 await click('#saveAgent');await waitText('agentStatus','Alterações salvas');
 await click('#saveAsNew');await waitText('agentStatus','Agente salvo');
 const duplicate=await view('currentAgent.metadata.id');
 assert.notEqual(duplicate,id);
 const popupCard=id=>`document.querySelector(${JSON.stringify('.popup-agent-card[data-agent-id='+JSON.stringify(id)+']')})`;
 await until('agente criado incluído no carrossel do Popup',()=>readPopup('!!'+popupCard(duplicate)));
 await set('agentName','Cópia visual renomeada');
 await click('#saveAgent');await waitText('agentStatus','Alterações salvas');
 await until('nome salvo exibido sem reabrir Popup',()=>readPopup(popupCard(duplicate)+'?.textContent==="Cópia visual renomeada"'));
 await popupStep(1);
 await until('cópia ativa no Popup',async()=>await popupAgent()===duplicate);
 await view('window.confirm=()=>false');await click('#deleteAgent');assert.equal(await view('currentAgent.metadata.id'),duplicate);
 await view('window.confirm=()=>true');await click('#deleteAgent');await waitText('agentStatus','Agente excluído');
 await until('exclusão do ativo volta ao narrador',async()=>await popupAgent()==='narrator');
 assert.equal(await readPopup('!!'+popupCard(duplicate)),false);
 await click(agentSelector(id));await click('[data-lab=save]');
 await click('#makeDefault');await waitText('agentStatus','definido como padrão');
 pass('criação, renomeação, seleção pelas Opções e exclusão do agente ativo refletem no Popup');
 await click(agentSelector(''));assert.equal(await view('document.querySelector("#agentKind").textContent'),'Rascunho');
 await click('[data-lab=save]');
 assert.equal(await view('document.querySelector("#agentName").value'),'Meu rascunho');
 assert.deepEqual(await actions(),[true,false]);
 const forgedCopy=await view(`chrome.runtime.sendMessage({type:'OPTIONS_AGENT_WRITE',payload:{action:'copy',
  id:selectedAgentId,agent:{...currentAgent,metadata:{...currentAgent.metadata,id:'custom-'+crypto.randomUUID()}}}})`);
 assert.equal(forgedCopy.success,false);
 await set('agentName','Nome novo');
 await set('agentDescription','Agente para revisar narrações.');
 const saveLayout=await view(`(()=>{
  const category=document.querySelector('#agentCategoryChoices'),palette=document.querySelector('#colorPresets');
  const description=document.querySelector('#agentDescription').closest('.field').getBoundingClientRect();
  const icons=document.querySelector('#agentIconChoices').closest('.field').getBoundingClientRect();
  const panel=document.querySelector('#agentIdentity .identity-fields').getBoundingClientRect();
  return {horizontal:category.querySelector('.choice-control')!==null&&document.querySelector('#agentCategory').hidden,
   categoryBelow:category.getBoundingClientRect().top>=description.bottom,
   hiddenColor:document.querySelector('#agentColor').type==='hidden',clipped:getComputedStyle(palette.parentElement).overflowX==='clip',
   paired:description.top>=icons.top&&description.bottom<=icons.bottom&&description.right<icons.left,span:palette.closest('.agent-palette-carousel').clientWidth/panel.width,
   spheres:[...palette.children].every(button=>getComputedStyle(button).borderRadius==='50%'),count:palette.children.length};
 })()`);
 assert.ok(saveLayout.horizontal&&saveLayout.categoryBelow&&saveLayout.hiddenColor&&saveLayout.paired&&
  saveLayout.span>.98&&saveLayout.spheres&&saveLayout.count>=28&&saveLayout.clipped);
 await click('#agentCategory-previous');
 assert.equal(await view('document.querySelector("#agentCategory").value'),'editorial');
 assert.equal(await content('agentCategory-choice'),'Editorial & Redação');
 const geometry=`(()=>{
  const p=document.querySelector('#colorPresets');
  const windowRect=p.parentElement.getBoundingClientRect();
  const items=[...p.children].map(button=>{
   const r=button.getBoundingClientRect();
   return {color:button.dataset.value,x:r.x+r.width/2,width:r.width,alpha:Number(getComputedStyle(button).opacity),
    fits:r.left>=windowRect.left&&r.right<=windowRect.right,selected:button.getAttribute('aria-pressed')==='true',y:r.y+r.height/2};
  });
  return {center:windowRect.x+windowRect.width/2,items};
 })()`;
 const palette=()=>view(geometry);
 const chosen=layout=>layout.items.find(item=>item.selected);
 const verifySpheres=(layout,settled=true)=>{
  const visible=layout.items.filter(item=>item.alpha>0);
  assert.ok(visible.length>=3&&visible.length<layout.items.length&&visible.every(item=>item.fits));
  if(settled){
   const active=chosen(layout);
   assert.ok(Math.abs(active.x-layout.center)<1);
   assert.ok(visible.every(item=>item===active||active.width>item.width*1.2));
  }
 };
 await view('document.querySelector("#colorPresets").scrollIntoView({block:"center",behavior:"instant"})');
 const startPalette=await palette(),startSwatch=chosen(startPalette);
 verifySpheres(startPalette);
 await shotRegion('paleta-1-antes','.agent-palette-carousel');
 await call('Input.dispatchMouseEvent',{type:'mousePressed',x:startSwatch.x,y:startSwatch.y,button:'left',buttons:1,clickCount:1},page);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:startSwatch.x-63,y:startSwatch.y,buttons:1},page);
 const duringDrag=await palette();
 verifySpheres(duringDrag,false);
 assert.ok(startPalette.items.every((item,index)=>Math.abs(duringDrag.items[index].x-item.x+50.4)<1));
 assert.equal(chosen(duringDrag).color,startSwatch.color);
 await shotRegion('paleta-2-arraste','.agent-palette-carousel');
 await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:startSwatch.x-63,y:startSwatch.y,button:'left',clickCount:1},page);
 assert.notEqual(chosen(await palette()).color,startSwatch.color);
 await waitForSlides();
 verifySpheres(await palette());
 await shotRegion('paleta-3-solta','.agent-palette-carousel');
 await click('[data-palette-step="1"]');
 assert.ok(await view(`document.getAnimations().some(a=>a.id==='agent-carousel-slide'&&a.effect.target.closest('#colorPresets')&&
  Math.abs(parseFloat(a.effect.getKeyframes()[0]['--swatch-shift']))>20)`));
 await view(`window.paletteFrames=[];
  const samplePalette=()=>{
   window.paletteFrames.push(${geometry});
   if(window.paletteFrames.length<24)requestAnimationFrame(samplePalette);
  };
  requestAnimationFrame(samplePalette)`);
 for(let i=0;i<5;i++){
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'},page);
  await sleep(38);
 }
 await until('quadros da paleta',()=>view('window.paletteFrames.length===24'));
 for(const frame of await view('window.paletteFrames'))verifySpheres(frame,false);
 await waitForSlides();
 verifySpheres(await palette());
 const lastColor=await view(`document.querySelector('#colorPresets').lastElementChild.dataset.value`);
 await click(`#colorPresets [data-value="${chosen(await palette()).color}"]`); // Give the carousel keyboard focus.
 for(let i=0;i<startPalette.items.length;i++){
  if(chosen(await palette()).color===lastColor)break;
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'},page);
 }
 assert.equal(chosen(await palette()).color,lastColor);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'},page);
 assert.equal(chosen(await palette()).color,startPalette.items[0].color);
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft'},page);
 assert.equal(chosen(await palette()).color,lastColor);
 await waitForSlides();
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},page);
 await click('[data-palette-step="1"]');
 assert.equal(await slideInProgress(),false);
 verifySpheres(await palette());
 await call('Emulation.setEmulatedMedia',{features:[]},page);
 await click('#colorPresets [data-value="#d946ef"]');
 await waitForSlides();
 assert.equal(await view('document.querySelector("#colorPresets [aria-pressed=true]").dataset.value'),'#d946ef');
 assert.ok(await view(`(()=>{
  const group=document.querySelector('#colorPresets').getBoundingClientRect();
  const item=document.querySelector('#colorPresets [aria-pressed=true]').getBoundingClientRect();
  return Math.abs(item.x+item.width/2-group.x-group.width/2)<3;
 })()`));
 await click('#agentIconChoices [data-icon=Headphones]');
 assert.equal(await view('document.querySelectorAll("#agentIconChoices button").length'),40);
 assert.equal(await view('document.querySelector("#agentIconChoices [aria-pressed=true]").dataset.icon'),'Headphones');
 assert.equal(await view('getComputedStyle(document.querySelector("#agentIconChoices svg")).fill'),'none');
 await click('#saveAgent');await waitText('agentStatus','Agente salvo');
 const fresh=await view('currentAgent.metadata.id');
 assert.equal(await activeAgent(),fresh);
 assert.equal(await view(`document.querySelector('${center}').style.getPropertyValue('--agent-color')`),'#d946ef');
 assert.equal(await view(`document.querySelector('${center} .agent-carousel-icon').dataset.renderedIcon`),'Headphones');
 await shot('agente-lab-salvar');
 await shotRegion('container-salvar','#lab-panel-save');
 await click(agentSelector(id));
 const stored=await service('chrome.storage.local.get("agents").then(s=>s.agents)');
 assert.equal(stored.customAgents.find(item=>item.metadata.id==='legacy').metadata.extra,'preservar');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===id).instructions.ttsSystemInstruction,'Orientação anterior.');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===id).voice.rateMultiplier,2.4);
 assert.equal(stored.customAgents.find(item=>item.metadata.id===fresh).metadata.name,'Nome novo');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===fresh).metadata.icon,'Headphones');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===fresh).metadata.color,'#d946ef');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===fresh).metadata.category,'editorial');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===id).metadata.description,'Descrição atualizada');
 assert.equal(stored.customAgents.find(item=>item.metadata.id===id).ttsConfig.modelSettings['gemini-2.5-flash-preview-tts'].instruction,'Perfil legado independente.');
 assert.equal(stored.futurePreference,true);
 pass('paleta circular por clique, setas, teclado e arraste, sem esferas cortadas em 24 quadros, com cor persistida no agente');
 await technical('stt');
 assert.equal(await view('!!document.querySelector("#panel-stt #sttRecognitionForm")'),false);
 await click('#panel-stt [data-options-area="sttRecognition"]');
 assert.equal(await view('document.querySelector("#lab-tab-stt").getAttribute("aria-selected")'),'true');
 const recognitionChoice=async(id,alternative)=>{
  await click('#'+id+'-previous');
  assert.equal(await content(id+'-choice'),alternative);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft'},page);
  assert.notEqual(await content(id+'-choice'),alternative);
  await click('#'+id+'-previous + output + button');
  assert.equal(await content(id+'-choice'),alternative);
  assert.equal(await view(`document.getElementById(${JSON.stringify(id)}).hidden`),true);
 };
 await recognitionChoice('sttRecognitionMode','SMART');
 await recognitionChoice('sttRecognitionLanguage','Detecção automática');
 await set('sttRecognitionVocabulary','FalaMermo\nTranscribe Live');
 await set('sttRecognitionInstructions','Instruções locais de reconhecimento.');
 await click('#saveSttRecognition');await waitText('sttRecognitionStatus','salvas');
 const recognition=await service('chrome.storage.local.get("sttRecognition").then(s=>s.sttRecognition)');
 assert.deepEqual(recognition,{mode:'SMART',language:'auto',instructions:'Instruções locais de reconhecimento.',customVocabulary:['FalaMermo','Transcribe Live']});
 await shot('agente-lab-ditado',true);
 await shotRegion('container-ditado','#lab-panel-stt');
 assert.match(await content('sttTestConfig'),/SMART.*com transformação/);
 await click('#recordStt');await waitText('recordStt','Parar e transcrever');
 await set('sttInstruction','Transformação alterada durante captura.');
 await until('captura PCM',()=>view('liveMic?.metrics?.capturedBytes>32000'));
 await sleep(1400);
 await click('#recordStt');
 await waitText('sttResult','Resultado transformado.');
 const offscreen=await until('offscreen',()=>targetFor('offscreen.html'));
 const audio=await attach(offscreen.targetId),wire=expr=>evaluate(audio,expr);
 const transcribe=await wire('fixtureWire.stt[0].setup');
 assert.deepEqual(transcribe.inputAudioTranscription,{
  mode:'SMART',languageCodes:[],customVocabulary:['FalaMermo','Transcribe Live'],
 });
 assert.equal(transcribe.systemInstruction,undefined);
 assert.doesNotMatch(JSON.stringify(transcribe),/Instruções locais de reconhecimento/);
 assert.equal(await wire('fixtureWire.stt.some(run=>run.pcm>0)'),true);
 const transform=await wire('fixtureWire.transform[0].setup.systemInstruction.parts[0].text');
 assert.match(transform,/Transformação inicial.*FalaMermo/s);
 assert.doesNotMatch(transform,/alterada durante/);
 pass('microfone virtual, VAD, PCM e transformação posterior no Chrome; snapshot preservado durante captura');
 await click('[data-lab=tts]');
 await set('liveVoice','Kore');await set('rate','1.2');await set('pitch','1.1');await set('bass','4');await set('ambience','room');
 await set('ttsInstruction','Narração de teste anterior à edição.');
 const expected=await view('JSON.parse(document.querySelector("#liveSetupPreview").textContent).setup.systemInstruction');
 await click('#liveTest');await waitText('liveTestStatus','Reproduzindo PCM');
 assert.equal(await view('getComputedStyle(document.querySelector("#labTest"),"::after").animationName'),'fm-task-border-turn');
 await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},page);
 assert.equal(await view('getComputedStyle(document.querySelector("#labTest"),"::after").animationName'),'none');
 await call('Emulation.setEmulatedMedia',{features:[]},page);
 await click('#livePause');await waitText('livePause','Retomar');
 await set('ttsInstruction','Narração alterada durante o teste.');
 const tts=await wire('fixtureWire.tts.at(-1)');
 assert.deepEqual(tts.setup.systemInstruction,expected);
 assert.doesNotMatch(JSON.stringify(tts.setup),/pitchMultiplier|ambience|playbackRate/);
 const effects=await wire('fixturePlayerState()');
 assert.ok(effects.some(item=>item.pitch===1.1&&item.rate===1.2&&item.impulse===.75&&item.bass===4&&item.context==='suspended'));
 await click('#livePause');await waitText('livePause','Pausar');
 await click('#liveStop');await waitText('liveTestStatus','Parado');
 pass('TTS PCM real com play, pausa, retomada e parada; efeitos locais e setup iguais ao snapshot');
 await click('[data-lab=lens]');
 await view(`(async()=>{
  const canvas=document.createElement('canvas');canvas.width=100;canvas.height=60;canvas.getContext('2d').fillText('RECIBO',5,15);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),dt=new DataTransfer();
  dt.items.add(new File([blob],'recibo.png',{type:'image/png'}));document.querySelector('#lensTestImage').files=dt.files;
 })()`);
 await set('lensTestMode','interpret');await click('#lensTest');
 await until('turno Lens',()=>service('fixtureWire.lens.length===1'));
 const sent=await service('fixtureWire.lens[0].parts[1].text');
 assert.match(sent,/contexto inicial.*português brasileiro/s);
 await click('[data-lab=interpret]');await set('lensInstruction','Interpretação posterior.');await click('[data-lab=lens]');
 await service('fixtureWire.lens[0].socket.turn({outputTranscription:{text:"Análise completa do recibo."}})');
 await waitText('lensTestResult','Análise completa do recibo.');
 await set('lensTestMode','literal');await click('#lensTest');
 await until('turno Lens literal',()=>service('fixtureWire.lens.length===2'));
 assert.match(await service('fixtureWire.lens[1].parts[1].text'),/cada coluna/);
 assert.equal(await service('fixtureWire.lens[1].setup.model'),'models/gemini-3.8-live-extended-thinking');
 await service('fixtureWire.lens[1].socket.turn({outputTranscription:{text:"RECIBO\\nTOTAL R$ 42,50"}})');
 await waitText('lensTestResult','TOTAL R$ 42,50');
 await click('#lensTest');
 await until('novo teste Lens',()=>service('fixtureWire.lens.length===3'));
 await click('#lensCancel');await waitText('lensTestStatus','cancelada');
 await until('cancelamento no motor',()=>service('fixtureWire.lens[2].socket.readyState===3'));
 pass('upload de imagem, prompt de interpretação, OCR com ordem de leitura e cancelamento no único modelo Lens');
 await workspace('activity');await waitText('historyList','Texto arquivado');
 assert.deepEqual(await glassMaterial('.activity-card'),shell);
 assert.deepEqual(await glassMaterial('.activity-entry'),inner);
 await shot('activity-center');
 const targets=(await call('Target.getTargets')).targetInfos.filter(item=>item.type==='page').length;
 await click('#historyList [data-activity-id=tts-old]');await waitText('activityDetailsBody','Narração registrada com texto completo.');
 assert.equal(await view('document.querySelector("#activityDetails").open'),true);await shot('activity-detalhe');
 await click('#activityDetails button[value=close]');
 for(const [mode,list,expectedText] of [['stt','dictationHistory','Uma transcrição anterior.'],['lens','lensHistory','Análise completa do recibo.']]){
  await click('[data-activity='+mode+']');await waitText(list,expectedText);
 }
 await click('#lensHistory [data-activity-id=lens-old]');await waitText('activityDetailsBody','apenas a prévia');
 await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27},page);
 await until('diálogo fechado pelo teclado',()=>view('!document.querySelector("#activityDetails").open'));
 assert.equal((await call('Target.getTargets')).targetInfos.filter(item=>item.type==='page').length,targets);
 pass('histórico recente e arquivado nas três abas; diálogo local, texto integral e prévias antigas');
 await technical('api');
 assert.deepEqual(await glassMaterial('#panel-api > .card'),shell);
 await shot('central-tecnica');
 await set('apiKey','fixture-local');await set('apiKeys','fixture-local;fixture-backup;fixture-local');
 await click('#saveApi');
 await until('lista de chaves persistida',()=>service('chrome.storage.local.get("api").then(s=>s.api.apiKeys.length===2)'));
 await technical('history');await waitText('recoveryList','fixture-recovery');
 await view(`[...document.querySelectorAll('#recoveryList button')].find(button=>button.textContent==='Preparar áudio').id='fixturePrepareAudio'`);
 await click('#fixturePrepareAudio');
 await until('recuperação em WAV',()=>view('!!document.querySelector("#recoveryList audio[src^=blob]")'));
 await set('historyLimit','75');await click('#saveHistoryRetention');
 await until('retenção salva',()=>service('chrome.storage.local.get("history").then(s=>s.history.maxEntries===75)'));
 await technical('diagnostics');await waitText('logsList','Evento local de teste');
 await click('#ttsRankingRefresh');await until('ranking',async()=>Boolean((await content('ttsRankingStatus')).trim()));
 assert.equal(await service('chrome.storage.local.get("personalUnknown").then(s=>s.personalUnknown.preserved)'),true);
 for(const [width,height] of [[1440,1000],[1024,850],[768,900],[390,844],[320,700]]){
  await viewport(width,height);
  await click('#optionsGlassToggle');
  assert.ok(await view(`(()=>{
   const panel=document.querySelector('#optionsGlassPanel'),r=panel.getBoundingClientRect();
   return panel.matches(':popover-open')&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
  })()`),width+' px');
  if(width===390)await shot('transparencia-mobile');
  await click('#optionsGlassToggle');
  assert.equal(await isGlassOpen(),false);
  for(const area of ['agents','activity','technical']){
   await workspace(area);
   assert.equal(await view('document.documentElement.scrollWidth<=innerWidth'),true,area+' '+width);
  }
  for(const area of ['api','tts','stt','lens','history','diagnostics']){
   await click('[data-tab='+area+']');
   assert.equal(await view('document.documentElement.scrollWidth<=innerWidth'),true,area+' '+width);
  }
  await workspace('agents');
  await click('[data-lab=interpret]');
  assert.equal(await view('document.documentElement.scrollWidth<=innerWidth'),true,'interpret '+width);
  const groups=await view(`[...document.querySelectorAll('.interpretation-group')].map(group=>({
   visible:group.getBoundingClientRect().width>0,tone:getComputedStyle(group).getPropertyValue('--tone').trim(),
   inside:(()=>{const r=group.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;})()
  }))`);
  assert.deepEqual(groups.map(group=>group.tone),['#38bdf8','#a78bfa','#fb923c']);
  assert.ok(groups.every(group=>group.visible&&group.inside),`grupos interpret ${width}`);
  if(width===1440){await view('document.querySelector("#notice").classList.add("hidden")');await shotRegion('agente-lab-interprete','.interpretation-groups');}
  await click('[data-lab=lens]');
  const responsiveLens=await lensLine();
  assert.ok(responsiveLens.lines===1&&responsiveLens.inLine&&responsiveLens.fits,width);
  await click('[data-lab=save]');
  verifySpheres(await palette());
  for(const [mode,selector,color] of [
   ['tts','#agentNarration > .lab-inner-glass, #agentLocalPlayback','#38bdf8'],
   ['stt','#agentDictation, #sttRecognition','#34d399'],
   ['save','#agentIdentity > .lab-inner-glass','#a5b4fc'],
  ]){
   await click('[data-lab='+mode+']');
   const frames=await view(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(element=>{
    const r=element.getBoundingClientRect(),s=getComputedStyle(element);
    return {width:r.width,inside:r.left>=0&&r.right<=innerWidth,tone:s.getPropertyValue('--tone').trim(),
     glow:s.boxShadow!=='none',border:s.borderTopWidth==='1px'};
   })`);
   assert.equal(frames.length,{tts:2,stt:2,save:1}[mode]);
   assert.ok(frames.every(frame=>frame.width>0&&frame.inside&&frame.tone===color&&frame.glow&&frame.border));
   assert.equal(await view('document.documentElement.scrollWidth<=innerWidth'),true,mode+' '+width);
  }
  if(width===390){
   await view('document.querySelector("#notice").classList.add("hidden")');
   await shotRegion('paleta-mobile','.agent-palette-carousel');
  }
  if(width===320){await click('[data-lab=lens]');await shot('lens-mobile');}
  if(width===390){await click('[data-lab=tts]');await view('document.querySelector("#notice").classList.add("hidden")');await shot('agente-lab-mobile');}
 }
 pass('inventário preservado, diagnóstico e recuperação acessíveis, cinco resoluções sem rolagem lateral');
 await viewport(1440,1000);
 const tab=()=>view('document.querySelector("#labConfig").dataset.tone');
 const values=(...ids)=>view(`${JSON.stringify(ids)}.map(id=>document.getElementById(id).value)`);
 const dirty=()=>view('document.querySelector("#agentDirty").dataset.dirty==="true"');
 const draftKey=value=>'agentLabDraft:'+value;
 const readDraft=key=>service(`chrome.storage.local.get(${JSON.stringify(draftKey(key))}).then(data=>data[${JSON.stringify(draftKey(key))}])`);
 const savedDescription=stored.customAgents.find(item=>item.metadata.id===id).metadata.description;
 await click(agentSelector(''));
 await click('[data-lab=save]');
 await set('agentName','  Novo após reiniciar  ');
 await set('agentDescription','Descrição do rascunho novo. ');
 await click('#agentIconChoices [data-icon=Camera]');
 await click('[data-palette-step="1"]');
 const [newColor]=await values('agentColor');
 await click('[data-lab=tts]');
 await click('#liveVoice-previous + output + button');
 const [newVoice]=await values('liveVoice');
 await set('rate','1.45');
 await click('#ttsPace-previous');
 await set('ttsPace','Ritmo lembrado ao voltar ');
 await click('#ttsPace-previous + output + button');
 await click('[data-lab=interpret]');
 await set('lensInstruction','Lens do rascunho novo');
 await set('pageInterpretationDirection','Instrução própria para o rascunho de página.');
 await click(agentSelector('legacy'));
 await click('[data-lab=tts]');
 await set('ttsInstruction','Primeiro rascunho existente');
 await click(agentSelector(id));
 await click('[data-lab=stt]');
 await set('sttInstruction','Segundo rascunho existente');
 await set('agentDescription','Descrição provisória');
 await click(agentSelector(''));
 const verifyNew=async()=>{
  assert.equal(await tab(),'interpret');
  assert.deepEqual(await values('agentName','agentDescription','agentIcon','agentColor','liveVoice','rate','lensInstruction','pageInterpretationDirection'),
   ['  Novo após reiniciar  ','Descrição do rascunho novo. ','Camera',newColor,newVoice,'1.45','Lens do rascunho novo','Instrução própria para o rascunho de página.']);
 };
 await verifyNew();
 await click(agentSelector('legacy'));
 assert.equal(await tab(),'tts');assert.deepEqual(await values('ttsInstruction'),['Primeiro rascunho existente']);
 await click(agentSelector(id));
 assert.equal(await tab(),'stt');assert.deepEqual(await values('sttInstruction'),['Segundo rascunho existente']);
 await until('três rascunhos gravados separadamente',async()=>{
  const drafts=await Promise.all([readDraft('new'),readDraft('legacy'),readDraft(id)]);
  return drafts.every(draft=>draft?.agent);
 });
 await click(agentSelector(''));
 await click('#optionsGlassToggle');
 await set(glassKeys[0],73);
 await set(glassKeys[1],24);
 await until('transparências gravadas antes de reiniciar',async()=>{
  const saved=await storedGlass();
  return saved[glassKeys[0]]===73&&saved[glassKeys[1]]===24;
 });
 await set('lensInstruction','Último texto antes de fechar');
 await set('pageInterpretationDirection','Orientação de página antes de fechar.');
 await stopChrome();
 startChrome(microphone);
 await call('Browser.getVersion');
 if(!await targetFor('background.js'))assert.equal((await call('Extensions.loadUnpacked',{path:extension})).id,loaded.id);
 worker=await attach((await until('worker após reiniciar o Chrome',()=>targetFor('background.js'))).targetId);
 page=await attach((await call('Target.createTarget',{url:base+'options.html'})).targetId);
 await viewport(1440,1000);
 await until('Opções reabertas após reiniciar o Chrome',()=>view('document.querySelector("#storageBadge")?.textContent.startsWith("Armazenamento local")'));
 const reopenedPopup=await attach((await call('Target.createTarget',{url:base+'popup.html'})).targetId);
 await until('agente central persistido após reiniciar Chrome',async()=>await popupAgent(reopenedPopup)===id);
 assert.equal(await activeAgent(),'');
 assert.deepEqual(await glassSettings(),[73,24]);
 assert.equal(await isGlassOpen(),false);
 assert.equal((await glassMaterial('#labConfig')).alphas[0],.27);
 assert.equal((await glassMaterial('#agentNarration .lab-inner-glass')).alphas[0],.76);
 assert.deepEqual(await service('chrome.storage.local.get(["hudTransparency","hudContentTransparency"])'),{hudTransparency:55,hudContentTransparency:75});
 pass('transparências independentes restauradas após reiniciar o Chrome, com painel recolhido');
 assert.equal(await tab(),'interpret');
 assert.deepEqual(await values('agentName','agentDescription','agentIcon','agentColor','liveVoice','rate','lensInstruction','pageInterpretationDirection'),
  ['  Novo após reiniciar  ','Descrição do rascunho novo. ','Camera',newColor,newVoice,'1.45','Último texto antes de fechar','Orientação de página antes de fechar.']);
 await click('[data-lab=tts]');
 await click('#ttsPace-previous');
 assert.deepEqual(await values('ttsPace'),['Ritmo lembrado ao voltar ']);
 await click('[data-lab=save]');
 await view('window.confirm=()=>false');
 await click('#discardAgentDraft');
 assert.equal(await dirty(),true);
 await view('window.confirm=()=>true');
 await click('#discardAgentDraft');
 await until('Novo descartado',async()=>await tab()==='tts'&&!await dirty());
 await waitText('agentStatus','Rascunho descartado');
 assert.deepEqual(await values('agentName','agentDescription','agentIcon','agentColor','lensInstruction','pageInterpretationDirection'),['Novo agente','','Bot','#3b82f6','','']);
 assert.equal(await readDraft('new'),undefined);
 await click(agentSelector('legacy'));
 assert.equal(await tab(),'tts');assert.deepEqual(await values('ttsInstruction'),['Primeiro rascunho existente']);
 await click('[data-lab=save]');
 await click('#saveAsNew');await waitText('agentStatus','Agente salvo');
 const copied=await activeAgent();
 assert.notEqual(copied,'legacy');assert.equal(await dirty(),false);
 assert.equal((await readDraft('legacy'))?.agent,undefined);
 await click(agentSelector('legacy'));
 assert.deepEqual(await values('ttsInstruction'),['Orientação específica do perfil.']);
 await click(agentSelector(id));
 assert.equal(await tab(),'stt');assert.deepEqual(await values('sttInstruction'),['Segundo rascunho existente']);
 await click('[data-lab=save]');
 await click('#discardAgentDraft');await waitText('agentStatus','Rascunho descartado');
 assert.equal(await dirty(),false);
 assert.deepEqual(await values('agentDescription','sttInstruction'),[savedDescription,'Transformação inicial.']);
 const tabOnly=await readDraft(id);
 assert.equal(tabOnly?.agent,undefined);
 await set('agentDescription','Descrição salva após reiniciar');
 await click('#saveAgent');await waitText('agentStatus','Alterações salvas');
 assert.equal(await dirty(),false);
 assert.equal((await readDraft(id))?.agent,undefined);
 assert.equal(await service(`chrome.storage.local.get("agents").then(s=>s.agents.customAgents.find(a=>a.metadata.id===${JSON.stringify(id)}).metadata.description)`),'Descrição salva após reiniciar');
 pass('Chrome fechado e reiniciado no mesmo perfil; Novo e dois agentes retomados, com descarte independente e reconciliação após salvar');
 const reopenedTab=(await call('Target.getTargets')).targetInfos.find(target=>target.type==='page'&&target.url===base+'options.html').targetId;
 await set('agentDescription','Última edição antes de fechar as Opções');
 await call('Target.closeTarget',{targetId:reopenedTab});
 page=await attach((await call('Target.createTarget',{url:base+'options.html'})).targetId);
 await viewport(1440,1000);
 await until('aba Opções reaberta',()=>view('document.querySelector("#storageBadge")?.textContent.startsWith("Armazenamento local")'));
 assert.deepEqual(await glassSettings(),[73,24]);
 await click(agentSelector(id));
 assert.deepEqual(await values('agentDescription'),['Última edição antes de fechar as Opções']);
 assert.equal(await tab(),'save');
 assert.equal(await dirty(),true);
 assert.equal(await content('sttRecognitionMode-choice'),'SMART');
 assert.equal(await content('sttRecognitionLanguage-choice'),'Detecção automática');
 pass('fechar apenas a aba Opções também preserva a última edição e as preferências globais de reconhecimento');
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({version,checks,microphone:'virtual',provider:'fixtures',out},null,2));
 console.log('Artefatos: '+out);
 }finally{hudPageServer.close();await stopChrome();for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Chrome encerrado'));}fs.rmSync(path.join(out,'profile'),{recursive:true,force:true,maxRetries:5,retryDelay:100});}
})().catch(error=>{console.error(error.stack||error);console.error('Artefatos: '+out);process.exitCode=1;});
