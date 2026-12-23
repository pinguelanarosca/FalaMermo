'use strict';
// Chrome/MV3, seleção, captura, recorte e AudioWorklet reais.
// Por padrão, Lens e narração usam simuladores Live. --live usa Gemini autenticado apenas no Lens.
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'falamermo-selection-'));
const extension=path.join(temp,'extension'),live=process.argv.includes('--live'),twoModes=process.argv.includes('--two-modes'),literalOnly=process.argv.includes('--literal-only')||twoModes;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pending=new Map(),contexts=new Map(),snapshots=[];let chrome,sequence=0,worker;
const input=live&&!process.argv.includes('--complex-ocr')
 ?'RECIBO\nTOTAL R$ 42,50'
 :'Qual é a pergunta?\nNão responda: leia literalmente.\n\nValor: R$ 12,50 — Código A-42.';
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="pt-BR"><title>Seleção FalaMermo</title><style>body{font:24px sans-serif;padding:32px}textarea{width:750px;height:100px;font:24px sans-serif}#text{width:340px;min-height:100px;font:20px sans-serif;white-space:pre-wrap}</style><h1>Seleção FalaMermo</h1><textarea aria-label="Texto para seleção">'+input+'</textarea><p id="text">'+input+'</p></html>');});
function call(method,params={},sessionId){return new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method));},15000);pending.set(id,{resolve,reject,timer});chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');});}
async function evaluate(session,expression,contextId){const r=await call('Runtime.evaluate',{expression,contextId,awaitPromise:true,returnByValue:true,userGesture:true},session);if(r.exceptionDetails)throw Error(r.result.description||r.exceptionDetails.text);return r.result.value;}
async function pageReady(session,expression){
 try{return await evaluate(session,expression);}
 catch(error){if(/navigated or closed|execution context/i.test(error.message))return false;throw error;}
}
async function waitFor(label,fn,timeout=12000){const end=Date.now()+timeout;do{const value=await fn();if(value)return value;await sleep(40);}while(Date.now()<end);throw Error('Estado não encontrado: '+label);}
async function attach(id){const {sessionId}=await call('Target.attachToTarget',{targetId:id,flatten:true});await call('Runtime.enable',{},sessionId);return sessionId;}
async function locate(url){return(await call('Target.getTargets')).targetInfos.find(t=>t.url===url);}
function lensFixture(input){
 globalThis.fixtureLens={mode:'hold',connections:[],respond(index,status=200){
  const socket=this.connections[index];
  if(!socket||socket.readyState!==1)return;
  if(status!==200){socket.receive({error:{code:status,...(status===429?{details:[{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'60s'}]}:{})}});return;}
  const result=this.mode==='empty'?'FalaMermo: nenhum texto legível no recorte.':socket.literal?input:socket.text.includes('Análise B:')?'Análise B: Explicação objetiva da pergunta e do valor.':'Análise A: A pergunta pede esclarecimento; o valor é uma quantia monetária.';
  socket.receive({serverContent:{outputTranscription:{text:'Estou analisando.'},turnComplete:true,interactionStatus:'IN_PROGRESS'}});
  socket.receive({serverContent:{outputTranscription:{text:result},turnComplete:true,interactionStatus:'IDLE'}});
 }};
 globalThis.WebSocket=class{
  readyState=0;
  constructor(url){
   this.key=new URL(url).searchParams.get('key');
   this.index=fixtureLens.connections.push(this)-1;
   queueMicrotask(()=>{this.readyState=1;this.onopen?.();});
  }
  receive(packet){this.onmessage?.({data:JSON.stringify(packet)});}
  send(raw){
   const packet=JSON.parse(raw);
   if(packet.setup){
    if(packet.setup.model!=='models/gemini-3.8-live-extended-thinking'||packet.setup.generationConfig.thinkingConfig.thinkingLevel!=='LOW')throw Error('Modelo ou nível fora do contrato Lens.');
    this.receive({setupComplete:{}});return;
   }
   const [image,instruction]=packet.clientContent.turns[0].parts;
   if(image.inlineData.mimeType!=='image/jpeg'||image.inlineData.data.length<100)throw Error('JPEG inválido');
   this.image=image.inlineData.data;
   this.text=instruction.text;
   this.literal=this.text.startsWith('Faça a transcrição literal');
   if(fixtureLens.mode!=='hold')fixtureLens.respond(this.index,fixtureLens.mode==='error'?503:200);
  }
  close(){this.readyState=3;}
 };
}
function providerFixture(){
 const Native=globalThis.AudioContext;
 globalThis.AudioContext=class extends Native{constructor(opts){super({...opts,sinkId:{type:'none'}});}};
 globalThis.fixtureTexts=[];globalThis.fixtureSockets=[];
 globalThis.WebSocket=class{
  readyState=0;bufferedAmount=0;
  constructor(){fixtureSockets.push(this);queueMicrotask(()=>{this.readyState=1;this.onopen();});}
  send(raw){const p=JSON.parse(raw);if(p.setup){this.fixtureSetup=p.setup;this.onmessage({data:JSON.stringify({setupComplete:{}})});return;}if(p.clientContent){fixtureTexts.push(p.clientContent);const frames=new Int16Array(24000);for(let i=0;i<frames.length;i++)frames[i]=Math.sin(i*Math.PI*440/24000)*1000;const bytes=new Uint8Array(frames.buffer);let data='';for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));setTimeout(()=>this.onmessage?.({data:JSON.stringify({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:btoa(data)}}]},turnComplete:true,interactionStatus:'IDLE'}})}),150);}}
  close(code,reason){this.readyState=3;queueMicrotask(()=>this.onclose?.({code,reason}));}
 };
}
(async()=>{
 fs.mkdirSync(extension);
 for(const name of fs.readdirSync(root))if(/\.(js|html|css|json)$/.test(name))fs.copyFileSync(path.join(root,name),path.join(extension,name));
 const manifestFile=path.join(extension,'manifest.json'),manifest=JSON.parse(fs.readFileSync(manifestFile,'utf8'));manifest.host_permissions.push('<all_urls>');fs.writeFileSync(manifestFile,JSON.stringify(manifest));
 fs.cpSync(path.join(root,'icons'),path.join(extension,'icons'),{recursive:true});
 fs.writeFileSync(path.join(extension,'selection-provider-fixture.js'),'('+providerFixture.toString()+')();');
 const offscreen=path.join(extension,'offscreen.html');
 fs.writeFileSync(offscreen,fs.readFileSync(offscreen,'utf8').replace('<body>','<body><script src="selection-provider-fixture.js"></script>'));
 if(!live){
  fs.writeFileSync(path.join(extension,'lens-provider-fixture.js'),'('+lensFixture.toString()+')('+JSON.stringify(input)+');');
  const background=path.join(extension,'background.js');
  fs.writeFileSync(background,"import './lens-provider-fixture.js';\n"+fs.readFileSync(background,'utf8'));
 }
 const profile=path.join(temp,'profile');
 if(live&&process.env.FALAMERMO_SELECTION_LEVELDB){
  const id=createHash('sha256').update(extension).digest('hex').slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  const data=path.join(profile,'Default','Local Extension Settings',id);
  fs.mkdirSync(data,{recursive:true});
  const source=process.env.FALAMERMO_SELECTION_LEVELDB;
  for(const name of fs.readdirSync(source)){
   if(/^(?:CURRENT|MANIFEST-\d+|\d+\.(?:log|ldb|sst))$/.test(name))fs.copyFileSync(path.join(source,name),path.join(data,name));
  }
 }
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 chrome=spawn(process.env.FALAMERMO_CHROME||'google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--enable-unsafe-extension-debugging','--autoplay-policy=no-user-gesture-required','--user-data-dir='+path.join(temp,'profile'),'about:blank'],{stdio:['ignore','ignore','pipe','pipe','pipe']});
 chrome.stderr.pipe(fs.createWriteStream(path.join(temp,'chrome.log')));let buffer='';
 chrome.stdio[4].on('data',chunk=>{buffer+=chunk;let end;while((end=buffer.indexOf('\0'))>=0){const m=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);if(m.method==='Runtime.executionContextCreated'){const list=contexts.get(m.sessionId)||[];list.push(m.params.context);contexts.set(m.sessionId,list);}const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}}});
 console.log((await call('Browser.getVersion')).product);
 const {id}=await call('Extensions.loadUnpacked',{path:extension}),base='chrome-extension://'+id+'/';
 worker=await attach((await waitFor('service worker',()=>locate(base+'background.js'))).targetId);
 await waitFor('worker inicializado',()=>evaluate(worker,'typeof chrome !== "undefined" && typeof GlobalJobs !== "undefined"'));
 await waitFor('storage instalado',()=>evaluate(worker,'chrome.storage.local.get("agents").then(s=>!!s.agents)'));
 const config=live?(process.env.FALAMERMO_SELECTION_CONFIG?JSON.parse(fs.readFileSync(process.env.FALAMERMO_SELECTION_CONFIG,'utf8')):{}):{api:{apiKey:'fixture-initial-1',apiKeys:Array.from({length:9},(_,i)=>'fixture-initial-'+(i+1))}};
 // Usa a persona de desenvolvimento no perfil isolado; preferências pessoais não são gravadas.
 config.agents={...(config.agents||{}),activeAgentId:'developer'};
 config.ui={...(config.ui||{}),shortcuts:{...(config.ui?.shortcuts||{}),lensSelection:'Ctrl+Shift+L',readSelection:'Ctrl+B'}};
 if(twoModes){config.agents.customAgents=[...(config.agents.customAgents||[]),...['a','b'].map(id=>({metadata:{id:'lens-mode-'+id,name:'Persona Lens '+id,isBuiltIn:false},voice:{preferredVoice:'Puck',volume:1,rateMultiplier:1,pitchMultiplier:1},instructions:{ttsSystemInstruction:'Explique tecnicamente.',sttFormattingInstruction:'Preserve o ditado.',lensInspectionInstruction:'Instrução legada '+id},modelPreferences:{visionModelId:config.models?.visionModelId||'gemini-3.5-flash-lite'}}))];config.agents.activeAgentId='lens-mode-a';}
 await evaluate(worker,'chrome.storage.local.set('+JSON.stringify(config)+')');
 let optionsSession;
 const reading=id=>'Leia com naturalidade, '+(id==='a'?'ritmo calmo e pausas claras.':'entonação expressiva e fluidez.');
 if(live)assert.ok(await evaluate(worker,'chrome.storage.local.get("api").then(({api})=>!!(api?.apiKeys?.length||api?.apiKey))'),'Perfil temporário sem chave Gemini');
 const interpretation=id=>'Interprete o conteúdo da imagem em português em duas frases. Comece exatamente com "Análise '+id.toUpperCase()+':". Explique o tipo de documento e os valores presentes; não transcreva integralmente.';
 async function chooseAgent(id){await evaluate(optionsSession,'selectAgent('+JSON.stringify('lens-mode-'+id)+')');}
 if(twoModes){
  const {targetId:optionsId}=await call('Target.createTarget',{url:base+'options.html'});optionsSession=await attach(optionsId);
  await waitFor('editor de agentes',()=>pageReady(optionsSession,'typeof currentAgent!=="undefined"&&!!currentAgent'));
  for(const id of ['a','b']){
   await chooseAgent(id);
   assert.equal(await evaluate(optionsSession,'document.querySelector("#lensInstruction").value'),'Instrução legada '+id);
   assert.equal(await evaluate(optionsSession,'document.querySelector("#lensReadingInstruction").value'),await evaluate(worker,'LiveConfig.DEFAULT_LENS_READING'));
   await evaluate(optionsSession,'(()=>{for(const [selector,value] of '+JSON.stringify([['#lensReadingInstruction',reading(id)],['#lensInstruction',interpretation(id)]])+'){const f=document.querySelector(selector);f.value=value;f.dispatchEvent(new Event("input",{bubbles:true}));}document.querySelector("#saveAgent").click();})()');
   await waitFor('personas salvas '+id,()=>evaluate(worker,'chrome.storage.local.get("agents").then(s=>s.agents.customAgents.find(a=>a.metadata.id==='+JSON.stringify('lens-mode-'+id)+').instructions.lensReadingInstruction==='+JSON.stringify(reading(id))+')'));
  }
  await evaluate(optionsSession,'globalThis.fixtureBeforeReload=true');await call('Page.reload',{},optionsSession);await waitFor('editor recarregado',()=>pageReady(optionsSession,'typeof fixtureBeforeReload==="undefined"&&typeof selectAgent==="function"&&typeof currentAgent!=="undefined"&&!!currentAgent'));
  for(const id of ['a','b']){await chooseAgent(id);assert.equal(await evaluate(optionsSession,'document.querySelector("#lensReadingInstruction").value'),reading(id));assert.equal(await evaluate(optionsSession,'document.querySelector("#lensInstruction").value'),interpretation(id));}
  await evaluate(optionsSession,'document.querySelector("#saveAsNew").click()');
  await waitFor('duplicação preserva instruções',()=>evaluate(worker,'chrome.storage.local.get("agents").then(s=>s.agents.customAgents.some(a=>a.metadata.id.startsWith("custom-")&&a.instructions.lensReadingInstruction==='+JSON.stringify(reading('b'))+'&&a.instructions.lensInspectionInstruction==='+JSON.stringify(interpretation('b'))+'))'));
  await chooseAgent('a');console.log('Opções: migração, edição, salvamento, recarga, alternância e duplicação preservam ambas as instruções.');
 }

 const setMode=mode=>live?Promise.resolve():evaluate(worker,'fixtureLens.mode='+JSON.stringify(mode));
 const active=()=>evaluate(worker,'fixtureLens.connections.filter(s=>s.readyState===1&&s.image).map(s=>({index:s.index,key:s.key}))');
 const waitActive=count=>waitFor(count+' chaves ativas',async()=>{const sockets=await active();return sockets.length===count&&sockets;});
 const respond=(socket,status=200)=>evaluate(worker,'fixtureLens.respond('+socket.index+','+status+')');
 const {targetId}=await call('Target.createTarget',{url:'http://127.0.0.1:'+server.address().port});
 const page=await attach(targetId);
 const isolated=await waitFor('content script',async()=>{for(const c of contexts.get(page)||[])if(!c.auxData?.isDefault&&await evaluate(page,'chrome.runtime?.id === '+JSON.stringify(id),c.id))return c.id;});
 const content=expression=>evaluate(page,expression,isolated);
 const state=()=>evaluate(worker,'chrome.storage.session.get("falamermo.globalJobs.v1").then(r=>r["falamermo.globalJobs.v1"])');
 const latest=async()=>{const s=await state();snapshots.push(s);return s.jobs[0];};
 const hud=expression=>content('(()=>{const hud=document.querySelector("#ext-tts-stt-host").shadowRoot;return '+expression+'})()');
 await waitFor('HUD',()=>hud('!!hud.querySelector(".fm-global-jobs")'));
 // O perfil descartável já autoriza a captura; a UI de permissão tem testes próprios.
 await call('Page.bringToFront',{},page);
 let lastCapture=0;
 async function selectArea(direct=false,mode='literal'){
  // O Chrome permite somente duas capturas por segundo, inclusive no perfil de teste.
  await sleep(Math.max(0,650-(Date.now()-lastCapture)));lastCapture=Date.now();
  const rect=await content('(()=>{const r=document.querySelector("#text").getBoundingClientRect();return{x:r.x,y:r.y,width:Math.min(760,r.width),height:r.height}})()');
  if(!direct){for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'L',code:'KeyL',windowsVirtualKeyCode:76,modifiers:10},page);await waitFor('overlay Lens',()=>hud('hud.textContent.includes("Clique e arraste")'));}
  const modifiers=direct?(mode==='interpret'?9:10):0;
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:rect.x-3,y:rect.y-3,button:'left',clickCount:1,modifiers},page);
  await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x+rect.width,y:rect.y+rect.height+4,buttons:1,modifiers},page);
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x+rect.width,y:rect.y+rect.height+4,button:'left',clickCount:1,modifiers},page);
 }
 await selectArea(twoModes);
 const first=await waitFor('tarefa da seleção',async()=>{const j=await latest();return j?.source==='lens'&&j;});
 const firstId=first.jobId;if(!live)assert.equal(first.status,'analyzing');
 assert.equal(await hud('hud.querySelector(`[data-job-id="'+firstId+'"]`).textContent.includes("Analisando seleção")'),true);
 if(!live){
  const [firstSocket,secondSocket]=await waitActive(2);
  assert.notEqual(firstSocket.key,secondSocket.key);
  assert.equal(await evaluate(worker,'fixtureLens.connections[0].image===fixtureLens.connections[1].image'),true);
  await respond(secondSocket);
  await waitActive(0);
 }


 let played=false;
 await waitFor('seleção narrada e concluída',async()=>{const j=(await state()).jobs.find(j=>j.jobId===firstId);snapshots.push({jobs:[j]});if(j.status==='playing')played=true;if(j.status==='error')throw Error('Seleção terminou com erro: '+j.error);return j.status==='completed';},live?90000:15000);
 assert.equal(played,true);assert.ok(snapshots.some(s=>s.jobs.some(j=>j.jobId===firstId&&j.status==='connecting')),'Conectando deve ser observado antes da reprodução');const completed=(await state()).jobs.find(j=>j.jobId===firstId);assert.equal(completed.text,input,'OCR deve preservar a fonte literal, inclusive pontuação e quebras');
 assert.equal(await hud('hud.querySelector(`[data-job-id="'+firstId+'"]`).textContent.includes("Concluído")'),true);
 assert.equal(await content('document.querySelector("textarea").value'),input,'Lens deve narrar sem substituir o campo');
 assert.equal((await state()).jobs.length,1,'Análise e narração devem usar uma tarefa');
 assert.ok(await evaluate(worker,'chrome.storage.local.get("history").then(s=>s.history.recentItems.some(j=>j.jobId==='+JSON.stringify(firstId)+'&&j.text))'));
 console.log('Seleção por atalho: analyzing → connecting → playing → completed; uma tarefa, texto no HUD, narração e destino preservado.');
 if(!live&&!literalOnly){
  const fixturePool=async(label,count=9)=>evaluate(worker,'chrome.storage.local.set('+JSON.stringify({api:{apiKeys:Array.from({length:count},(_,i)=>'fixture-'+label+'-'+(i+1))}})+')');
  assert.equal((await state()).jobs.length,1);
  console.log('Conta #2 vence com o mesmo recorte; o socket perdedor fecha.');
  await fixturePool('replacement');await selectArea();
  const [unavailable,limited]=await waitActive(2);
  await respond(unavailable,503);
  assert.ok((await waitActive(2)).some(socket=>socket.key==='fixture-replacement-3'));
  await respond(limited,429);
  const substitutes=await waitActive(2);
  assert.ok(substitutes.some(socket=>socket.key==='fixture-replacement-4'));
  await respond(substitutes[0]);
  await waitFor('substituta conclui',async()=>{const j=await latest();return j.jobId!==firstId&&j.status==='completed';});
  console.log('503 e 429: duas chaves substituídas progressivamente.');
  await fixturePool('all-errors');await setMode('error');await selectArea(true);
  const failed=await waitFor('erro do Lens no HUD',async()=>{const j=await latest();return j.status==='error'&&j;});
  assert.match(failed.error,/falhou em todas as chaves/);
  assert.equal(await hud('hud.querySelector(`[data-job-id="'+failed.jobId+'"]`).textContent.includes("falhou em todas")'),true);
  console.log('Todas as chaves indisponíveis: erro no card.');
  await fixturePool('stop');await setMode('hold');await selectArea();
  const cancel=await waitFor('nova análise',async()=>{const j=await latest();return j.jobId!==failed.jobId&&j.status==='analyzing'&&j;});
  const inflight=await waitActive(2);
  await content('document.querySelector("#ext-tts-stt-host").shadowRoot.querySelector(`[data-job-id="'+cancel.jobId+'"] [data-action="stop"]`).click()');
  await waitFor('Stop confirmado',async()=>(await latest()).status==='cancelled');
  await waitActive(0);
  for(const socket of inflight)await respond(socket);
  assert.equal((await latest()).text,'');
  console.log('Stop no HUD fecha as duas conexões e mantém o card cancelado.');
  await fixturePool('global');const globalIds=[];
  for(let i=0;i<3;i++){
   const previous=(await latest()).jobId;await selectArea();
   const j=await waitFor('seleção concorrente '+i,async()=>{const j=await latest();return j.jobId!==previous&&j.status==='analyzing'&&j;});
   globalIds.push(j.jobId);
  }
  const inflightGlobal=await waitActive(4);
  assert.equal(new Set(inflightGlobal.map(socket=>socket.key)).size,4);
  const stopped=await content('chrome.runtime.sendMessage({type:"HUD_GLOBAL_PANIC",payload:{}})');
  assert.ok(stopped.success);
  await waitActive(0);
  await waitFor('três seleções canceladas',async()=>{
   const jobs=(await state()).jobs;
   return globalIds.every(id=>jobs.find(j=>j.jobId===id)?.status==='cancelled');
  });
  console.log('Três seleções: quatro conexões distintas no máximo e Parar tudo cancela as seleções, inclusive a que aguardava vaga.');
  await fixturePool('deadline',1);const beforeDeadline=(await latest()).jobId;await selectArea();
  const timedOut=await waitFor('timeout por chave',async()=>{const j=await latest();return j.jobId!==beforeDeadline&&j.status==='error'&&j;},35000);
  assert.match(timedOut.error,/Timeout ao aguardar a análise desta chave/);
  await waitActive(0);
  console.log('Timeout por chave fecha o socket e registra falha no card.');
  await fixturePool('after-timeout');

  // A seleção de texto existente continua independente do Lens.
  const ctrlBText='Texto de regressão do Ctrl+B.';
  await content('document.querySelector("textarea").value='+JSON.stringify(ctrlBText)+';document.querySelector("textarea").focus();document.querySelector("textarea").select()');
  for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:'b',code:'KeyB',windowsVirtualKeyCode:66,modifiers:2},page);
  await waitFor('leitura de texto concluída',async()=>{const j=await latest();return j.source==='selection'&&j.status==='completed';});
  assert.equal((await latest()).text,ctrlBText);console.log('Ctrl+B continua narrando a seleção de texto.');
 }
 const modeResults=[{agent:'a',mode:'literal',text:completed.text,status:completed.status}];
 if(twoModes){
  const artifact=process.env.FALAMERMO_SELECTION_ARTIFACTS||temp;fs.mkdirSync(artifact,{recursive:true});
  const shot=await call('Page.captureScreenshot',{format:'png'},page);fs.writeFileSync(path.join(artifact,'two-modes-literal.png'),Buffer.from(shot.data,'base64'));
  const popup=await attach((await call('Target.createTarget',{url:base+'popup.html'})).targetId);
  const popupActive=()=>evaluate(popup,'document.querySelector(".popup-agent-card[aria-pressed=true]")?.dataset.agentId');
  await waitFor('Popup reflete agente A',async()=>await popupActive()==='lens-mode-a');
  for(const [id,mode] of [['a','interpret'],['b','interpret'],['b','literal']]){
   const wanted='lens-mode-'+id;
   if(await popupActive()!==wanted){
    await evaluate(popup,`document.querySelector(${JSON.stringify('.popup-agent-card[data-agent-id="'+wanted+'"]')}).click()`);
    await waitFor('agente ativo pelo Popup '+id,async()=>await popupActive()===wanted);
   }
   await call('Page.bringToFront',{},page);await setMode('success');const previous=(await latest()).jobId;
   await selectArea(true,mode);
   const result=await waitFor('resultado '+id+' '+mode,async()=>{const j=await latest();if(j.jobId===previous)return false;if(j.status==='error')throw Error(j.error);return j.status==='completed'&&j;},live?90000:15000);
   assert.equal(result.lensMode,mode);assert.equal(result.lensReadingInstruction,reading(id));
   if(mode==='literal')assert.equal(result.text,input);else{assert.ok(result.text.startsWith('Análise '+id.toUpperCase()+':'));assert.notEqual(result.text,input);}
   assert.equal(await hud('hud.querySelector(`[data-job-id="'+result.jobId+'"]`).textContent.includes('+JSON.stringify(mode==='literal'?'Leitura':'Análise')+')'),true);
   modeResults.push({agent:id,mode,text:result.text,status:result.status});
   const shot=await call('Page.captureScreenshot',{format:'png'},page);fs.writeFileSync(path.join(artifact,'two-modes-'+mode+'-'+id+'.png'),Buffer.from(shot.data,'base64'));
  }
  console.log('Mesma região e duas personas: Ctrl+Shift retorna OCR literal; Alt+Shift aplica interpretação A/B; quatro tarefas independentes concluídas.');
 }
 let noText;
 {
  await setMode('empty');const previousCount=(await state()).jobs.length,previous=(await latest()).jobId;
  await content('document.querySelector("#text").textContent=""');await selectArea();
  noText=await waitFor('ausência de texto sem narração',async()=>{const j=await latest();if(j.jobId===previous)return false;if(j.status==='error')throw Error(j.error);return j.status==='completed'&&j;},live?40000:12000);
  assert.equal(noText.text,'');assert.equal(noText.warning,await evaluate(worker,'LiveConfig.SELECTION_NO_TEXT'));
  assert.equal(await hud('hud.querySelector(`[data-job-id="'+noText.jobId+'"]`).textContent.includes("Nenhum texto legível")'),true);
  assert.equal((await state()).jobs.length,previousCount+1);
  await content('document.querySelector("#text").textContent='+JSON.stringify(input));
  console.log('Região vazia: tarefa concluída com aviso e sem narração.');
 }
 const screenshot=await call('Page.captureScreenshot',{format:'png'},page);
 const proof=path.join(process.env.FALAMERMO_SELECTION_ARTIFACTS||temp,live?'selection-live.png':'selection-chrome.png');fs.mkdirSync(path.dirname(proof),{recursive:true});fs.writeFileSync(proof,Buffer.from(screenshot.data,'base64'));
 if(!live&&!literalOnly){
  await evaluate(worker,'chrome.storage.local.set('+JSON.stringify({api:{apiKeys:Array.from({length:9},(_,i)=>'fixture-detached-'+i)}})+')');
  await setMode('hold');const previous=(await latest()).jobId;await selectArea();
  const detached=await waitFor('análise antes de fechar origem',async()=>{const j=await latest();return j.jobId!==previous&&j.status==='analyzing'&&j;});
  const [socket]=await waitActive(2);
  await call('Target.closeTarget',{targetId});await respond(socket);
  await waitFor('narração concluída sem callback da página',async()=>{const j=(await state()).jobs.find(j=>j.jobId===detached.jobId);if(j.status==='error')throw Error(j.error);return j.status==='completed';});
  assert.equal((await state()).jobs.find(j=>j.jobId===detached.jobId).text,input);
  console.log('Fechar a aba após enviar a imagem conserva resultado e conclui narração no background.');
 }
 const evidence={mode:live?'live':'fixture',twoModes,modeResults,literalOnly,noText:noText?{status:noText.status,text:noText.text,warning:noText.warning}:undefined,jobId:firstId,statuses:[...new Set(snapshots.flatMap(s=>s.jobs.filter(j=>j.jobId===firstId).map(j=>j.status)))],result:completed.text,originalField:input,visionRequests:live?undefined:await evaluate(worker,'fixtureLens.connections.length')};
 fs.writeFileSync(proof.replace(/\.png$/,'.json'),JSON.stringify(evidence,null,2));
 console.log('VERIFICADO; captura: '+proof);
})().catch(error=>{console.error(error.stack||error);console.error('Artefatos: '+temp);process.exitCode=1;}).finally(async()=>{server.close();if(chrome){const exited=chrome.exitCode===null&&chrome.signalCode===null?new Promise(resolve=>chrome.once('exit',resolve)):Promise.resolve();try{await call('Browser.close');}catch{chrome.kill();}await exited;}fs.rmSync(path.join(temp,'profile'),{recursive:true,force:true});for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Chrome encerrado'));}pending.clear();});
