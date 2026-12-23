'use strict';
// FALAMERMO_INTERPRET_ONLY=1 node tests/controls-chrome.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync}=require('node:child_process');

function interpreterFixture() {
    globalThis.interpretWire = [];
    globalThis.hydrogenWire = [];
    const fetch = globalThis.fetch;
    globalThis.fetch = (url, init) => {
        if (!String(url).includes('generativelanguage.googleapis.com/')) return fetch(url, init);
        return new Promise((resolve,reject) => {
            const wire = {url, key:init.headers['x-goog-api-key'], body:JSON.parse(init.body), aborted:false};
            hydrogenWire.push(wire);
            const abort = () => {
                wire.aborted = true;
                reject(init.signal.reason);
            };
            init.signal.addEventListener('abort',abort,{once:true});
            if (init.signal.aborted) abort();
            wire.answer = (data,status,headers) => {
                init.signal.removeEventListener('abort',abort);
                resolve(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json',...headers}}));
            };
        });
    };
    const register = chrome.commands.onCommand.addListener.bind(chrome.commands.onCommand);
    chrome.commands.onCommand.addListener = callback => {
        globalThis.fixtureSelectionCommand = callback;
        return register(callback);
    };
    globalThis.WebSocket = class {
        readyState = 0;
        constructor(url) {
            if (!url.startsWith('wss://generativelanguage.googleapis.com/')) throw Error('Host inesperado');
            queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
        }
        push(packet) {
            if (this.readyState === 1) this.onmessage?.({data:JSON.stringify(packet)});
        }
        send(raw) {
            const packet = JSON.parse(raw);
            if (packet.setup) {
                this.setup = packet.setup;
                this.push({setupComplete:{}});
            } else {
                interpretWire.push({setup:this.setup,turn:packet.clientContent,socket:this});
            }
        }
        close() { this.readyState = 3; }
    };
}

exports.install = extension => {
    const worker = path.join(extension,'background.js');
    fs.writeFileSync(path.join(extension,'interpretation-fixture.js'),'('+interpreterFixture.toString()+')();');
    fs.writeFileSync(worker,"import './interpretation-fixture.js';\n"+fs.readFileSync(worker,'utf8'));
};

exports.run = async ({content,evaluate,worker,state,status,job,offscreen,waitFor,target,locate,base,call,page,temp}) => {
    const check = label => console.log('PASS '+label);
    const service = expression => evaluate(worker,expression);
    const options = await target(base+'options.html');
    const lab = expression => evaluate(options.session,expression);
    const click = (view, selector) => view('document.querySelector('+JSON.stringify(selector)+').click()');
    const edit = (view,selector,value,event='input') => view(`(()=>{
        const input=document.querySelector(${JSON.stringify(selector)});input.value=${JSON.stringify(value)};
        input.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));
    })()`);
    const ready = () => waitFor('Opções carregadas',()=>lab('document.querySelector("#storageBadge")?.textContent.startsWith("Armazenamento local")'));
    await ready();
    await click(lab,'[data-lab=interpret]');
    assert.deepEqual(await lab(`[...document.querySelectorAll('[data-lab]')].map(tab=>tab.dataset.lab)`),['tts','stt','interpret','lens','save']);
    assert.deepEqual(await lab(`[...document.querySelectorAll('[data-test]')].map(tab=>tab.dataset.test)`),['tts','stt','interpret','lens']);
    const directions = {
        objective:'Resumir',depth:'Detalhada',approach:'Técnica',audience:'Profissional',
        fidelity:'Contextual',focus:'Implicações',structure:'Tópicos',language:'Formal',
        length:'Curta',context:'Exemplos',
    };
    const direction = 'Preserve o identificador FN-42 e cite o custo em reais.';
    const pageDirection = 'Na página inteira, destaque o cabeçalho e diferencie inferências de dados explícitos.';
    const fields = Object.keys(directions);
    for (const [key, expected] of Object.entries(directions)) {
        const id = 'selectionInterpretationBuilder-'+key;
        const next = '#'+id+'-choice + button';
        const read = () => lab('document.getElementById('+JSON.stringify(id)+').value');
        const initial = await read(), visited = new Set([initial]);
        for (let i=0;i<5;i++) { await click(lab,next); visited.add(await read()); }
        assert.equal(visited.size,5,key);
        assert.equal(await read(),initial,key);
        for (let i=0;i<5&&await read()!==expected;i++) await click(lab,next);
        assert.equal(await read(),expected,key);
    }
    await edit(lab,'#selectionInterpretationDirection',direction);
    await edit(lab,'#pageInterpretationDirection',pageDirection);
    const configuration = () => lab(`Object.fromEntries(${JSON.stringify(fields)}.map(key=>[key,document.getElementById('selectionInterpretationBuilder-'+key).value]))`);
    const instruction = () => lab('document.querySelector("#instruction-interpretation pre").textContent');
    assert.ok((await instruction()).includes(direction));
    assert.equal((await instruction()).includes(pageDirection),false);
    assert.ok((await lab('document.querySelector("#instruction-page-interpretation pre").textContent')).includes(pageDirection));
    assert.equal(await lab('document.querySelector("#pageInterpretationDirection").maxLength'),4000);
    assert.equal(await lab('document.querySelector("#test-panel-interpret").contains(document.querySelector("#interpretSelectionText"))'),true);
    assert.equal(await lab('document.querySelector("#test-panel-tts").contains(document.querySelector("#liveTestText"))'),true);
    assert.equal(await service('interpretWire.length'),0);
    assert.equal(await service('chrome.storage.local.get("agents").then(s=>s.agents.customAgents.length)'),0);
    await waitFor('rascunho persistido',()=>service(`chrome.storage.local.get(null).then(s=>Object.values(s).some(v=>v?.agent?.instructions?.selectionInterpretation?.direction===${JSON.stringify(direction)}))`));
    await call('Page.reload',{},options.session);
    await waitFor('rascunho retomado',()=>lab(`document.querySelector("#selectionInterpretationDirection")?.value===${JSON.stringify(direction)}`));
    await ready();
    assert.equal(await lab('document.querySelector("#pageInterpretationDirection").value'),pageDirection);
    assert.deepEqual(await configuration(),directions);
    assert.match(await lab('getComputedStyle(document.querySelector(\'[data-destination="selection"]\')).boxShadow'),/rgb\(56, 189, 248\).*inset/);
    await click(lab,'[data-lab=tts]');
    assert.match(await lab('getComputedStyle(document.querySelector("#agentLocalPlayback")).boxShadow'),/rgb\(56, 189, 248\).*inset/);
    await click(lab,'[data-lab=interpret]');
    check('dez seletores com cinco opções, prévia imediata, rascunho restaurado e moldura TTS/seleção');

    const inputText = '  O relatório FN-42 estima R$ 280.\n\nA manutenção começa em maio.  ';
    const output = '  Custo de R$ 280 no FN-42.\n\nManutenção prevista para maio.  ';
    const readWire = index => service(`interpretWire[${index}] && {setup:interpretWire[${index}].setup,turn:interpretWire[${index}].turn}`);
    const answer = (index, value, transcribed=false) => service(`interpretWire[${index}].socket.push({serverContent:${JSON.stringify({
        ...(transcribed?{outputTranscription:{text:value}}:{modelTurn:{parts:[{text:value}]}}),
        turnComplete:true,interactionStatus:'IDLE',
    })}})`);
    const assertInterpreter = (wire, prompt) => {
        assert.equal(wire.setup.model,'models/gemini-3.8-live-extended-thinking');
        assert.equal(wire.setup.systemInstruction.parts[0].text,prompt);
        assert.deepEqual(wire.setup.outputAudioTranscription,{});
        assert.deepEqual(wire.turn.turns,[{role:'user',parts:[{text:inputText}]}]);
    };
    const select = async () => {
        await call('Page.bringToFront',{},page.session);
        await content(`(()=>{const input=document.querySelector('textarea');input.focus();input.value=${JSON.stringify(inputText)};input.select();})()`);
    };
    const knownJobs = async () => new Set(((await state())?.jobs||[]).map(item=>item.jobId));
    const nextJob = (source, seen) => waitFor('tarefa '+source,async()=>(await state()).jobs.find(item=>item.source===source&&!seen.has(item.jobId)));
    async function finishSpeech(item, expected, vocal, exact=true) {
        const audio = await offscreen();
        const socket = 'fixtureTurns.find(turn=>turn.readyState===1&&!turn.fixtureAnswered)';
        const turn = await waitFor('turno TTS do resultado',()=>evaluate(audio,`(()=>{const turn=${socket};return turn&&{setup:turn.fixtureSetup,turn:turn.fixtureTurn}})()`));
        assert.equal(turn.setup.model,'models/gemini-3.8-live');
        assert.equal(JSON.parse(turn.turn.turns[0].parts[0].text).textToNarrate,expected);
        assert.deepEqual(turn.setup.outputAudioTranscription,{});
        const voiceInstruction = turn.setup.systemInstruction.parts.map(part=>part.text).join('\n');
        assert.match(voiceInstruction,/Agent directions apply only to vocal style/);
        assert.doesNotMatch(voiceInstruction,/Direção personalizada|identificador FN-42/);
        if (vocal) assert.equal(turn.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,vocal);
        await evaluate(audio,`(()=>{const s=${socket};s.fixtureAnswered=true;
            s.receive({...fixturePcm(.6),outputTranscription:{text:${JSON.stringify(exact?expected:'Palavras diferentes.')}},
                turnComplete:true,interactionStatus:'IDLE'});
        })()`);
        await status(item.jobId,'playing');
        await status(item.jobId,'completed');
        assert.match((await job(item.jobId)).narrationCheck,exact?/Palavras conferidas/:/Possível divergência/);
    }

    const narrationTestText = await lab('document.querySelector("#liveTestText").value');
    await click(lab,'[data-test=interpret]');
    assert.equal(await lab('document.querySelector("#test-panel-interpret").hidden'),false);
    assert.equal(await lab('document.querySelector("#test-panel-tts").hidden'),true);
    await edit(lab,'#interpretSelectionText',inputText);
    assert.equal(await lab('document.querySelector("#liveTestText").value'),narrationTestText);
    const previewPrompt=await instruction();
    let seen=await knownJobs();
    await click(lab,'#interpretSelectionTest');
    assertInterpreter(await waitFor('WebSocket da prévia',()=>readWire(0)),previewPrompt);
    const preview=await nextJob('interpretation',seen);
    await answer(0,output,true);
    await finishSpeech(preview,output);
    await waitFor('texto da prévia visível',()=>lab(`document.querySelector("#interpretSelectionResult").textContent===${JSON.stringify(output)}`));
    await waitFor('prévia concluída no Lab',()=>lab('!document.querySelector("#interpretSelectionTest").disabled'));
    assert.equal(await service('chrome.storage.local.get("agents").then(s=>s.agents.customAgents.length)'),0);
    await click(lab,'[data-lab=save]');
    await click(lab,'#saveAgent');
    const saved=await waitFor('agente salvo',()=>service('chrome.storage.local.get("agents").then(s=>s.agents.customAgents[0])'));
    assert.deepEqual(saved.instructions.selectionInterpretation,{...directions,direction});
    assert.equal(saved.instructions.pageInterpretationDirection,pageDirection);
    check('rascunho enviado ao Extended Thinking, resultado intacto no TTS, salvamento confirmado');

    await service(`chrome.storage.local.get("ui").then(({ui})=>chrome.storage.local.set({ui:{
        ...ui,theme:"dark",shortcuts:{...ui?.shortcuts,lensSelection:"Ctrl+Alt+L",interpretSelection:"Ctrl+Shift+Y"}
    }}))`);
    await select();
    const popup=await target(base+'popup.html',{background:true});
    const pop=expression=>evaluate(popup.session,expression);
    await waitFor('Popup carregado',()=>pop('!!document.querySelector(".popup-agent-card[data-agent-id]")'));
    await waitFor('atalho personalizado aparece no Popup',()=>pop('document.querySelector(\"[data-shortcut=interpretSelection] .popup-shortcut-value\")?.textContent==="Ctrl+Shift+Y"'));
    assert.equal(await pop('!!document.querySelector("#globalCommands, #openChromeShortcuts, [data-selection-action]")'),false);
    assert.equal(await service('chrome.commands.getAll().then(commands=>commands.some(command=>command.name==="interpret_selection"))'),true);
    assert.deepEqual(await service('chrome.storage.local.get("ui").then(({ui})=>[ui.theme,ui.shortcuts.lensSelection,ui.shortcuts.interpretSelection])'),
        ['dark','Ctrl+Alt+L','Ctrl+Shift+Y']);
    check('atalhos já configurados e comando Chrome preservados com o editor compacto do Popup');

    const popupAgent=()=>pop('document.querySelector(".popup-agent-card[aria-pressed=true]")?.dataset.agentId');
    await waitFor('Popup carregou narrador',async()=>await popupAgent()==='narrator');
    await click(pop,'[data-agent-step="-1"]');
    await waitFor('agente personalizado no Popup',async()=>await popupAgent()===saved.metadata.id);
    await waitFor('agente sincronizado na página',()=>content(`fixtureActiveAgent()===${JSON.stringify(saved.metadata.id)}`));
    const keyboard=async (key,code,windowsVirtualKeyCode,modifiers)=>{
        for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers},page.session);
    };
    await select();
    seen=await knownJobs();
    await keyboard('b','KeyB',66,2);
    const literal=await nextJob('selection',seen);
    assert.equal(literal.agentId,saved.metadata.id);
    await finishSpeech(literal,inputText);
    assert.equal(await service('interpretWire.length'),1);
    assert.equal(await content('document.querySelector("textarea").value'),inputText);
    check('Ctrl+B narra a seleção original, inclusive espaços e quebras, sem interpretação');

    seen=await knownJobs();
    await select();
    await keyboard('Y','KeyY',89,10);
    const interpreted=await nextJob('interpretation',seen);
    assertInterpreter(await waitFor('WebSocket do atalho',()=>readWire(1)),previewPrompt);
    const float = (id, expression) => content(`(()=>{const card=document.querySelector('#ext-tts-stt-task-host')?.shadowRoot?.querySelector(${JSON.stringify('[data-task-id="'+id+'"]')});return ${expression};})()`);
    const resultPanel = expression => float(interpreted.jobId,expression);
    await waitFor('painel Glass separado',()=>resultPanel('!!card?.querySelector(".fm-global-card")'));
    await click(pop,'[data-agent-step="1"]');
    await waitFor('troca durante a interpretação',async()=>await popupAgent()==='narrator');
    assert.equal((await job(interpreted.jobId)).agentId,saved.metadata.id);
    await answer(1,output);
    await finishSpeech(interpreted,output,saved.live.voiceName);
    assert.equal(await resultPanel('card.querySelector(".fm-global-text").textContent'),output);
    assert.equal(await resultPanel('card.querySelector("textarea.fm-global-editor").hidden'),true);
    assert.equal(await content('document.querySelector("textarea").value'),inputText);
    const origin=(await call('Target.getTargetInfo',{targetId:page.targetId})).targetInfo.url;
    await call('Browser.grantPermissions',{origin:new URL(origin).origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']});
    await resultPanel('card.querySelector("[data-action=copy]").click()');
    await waitFor('texto copiado',()=>resultPanel('card.querySelector(".fm-global-feedback").textContent==="Texto copiado."'));
    assert.equal(await content('navigator.clipboard.readText()'),output);
    await resultPanel('card.querySelector("[data-action=narrate]").click()');
    await finishSpeech(interpreted,output,saved.live.voiceName,false);
    assert.equal(await service('interpretWire.length'),2);
    check('interpretação pelo atalho, agente congelado, cópia real e replay sem nova interpretação');

    const tabId=await content('chrome.runtime.sendMessage({type:"HUD_GLOBAL_GET"}).then(reply=>reply.state.presentationTabId)');
    assert.ok(tabId>0);
    const clickHudAction = async id => {
        if(await content('document.querySelector("#ext-tts-stt-host").shadowRoot.querySelector(".ext-hud-card").classList.contains("hidden")'))await service(`chrome.tabs.sendMessage(${tabId},{type:"TOGGLE_HUD"})`);
        await call('Page.bringToFront',{},page.session);
        await waitFor('HUD interativo',()=>content('(()=>{const h=document.querySelector("#ext-tts-stt-host").shadowRoot.querySelector(".ext-hud-card");return !h.classList.contains("hidden")&&!h.inert})()'));
        if(id==='ext-btn-interpret-selection'&&process.env.FALAMERMO_HEADED){const focused=await content('(()=>{const s=document.querySelector("#ext-tts-stt-host").shadowRoot,b=s.querySelector("#ext-btn-interpret-selection");b.focus();return s.activeElement===b})()');assert.equal(focused,true,'Interpretar seleção recebe foco no Shadow DOM');execFileSync('python3',['-c',`import ctypes as c,time
x=c.CDLL('libX11.so.6');t=c.CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c.c_void_p;x.XStringToKeysym.argtypes=[c.c_char_p];x.XStringToKeysym.restype=c.c_ulong;x.XKeysymToKeycode.argtypes=[c.c_void_p,c.c_ulong];x.XKeysymToKeycode.restype=c.c_uint;x.XFlush.argtypes=[c.c_void_p];t.XTestFakeKeyEvent.argtypes=[c.c_void_p,c.c_uint,c.c_int,c.c_ulong]
d=x.XOpenDisplay(None);assert d,'Display X11 indisponível';key=x.XKeysymToKeycode(d,x.XStringToKeysym(b'Return'));assert key
t.XTestFakeKeyEvent(d,key,1,0);x.XFlush(d);time.sleep(.06);t.XTestFakeKeyEvent(d,key,0,0);x.XFlush(d)`]);return;}
        const point=await waitFor('controle '+id,()=>content(`(()=>{const b=document.querySelector('#ext-tts-stt-host').shadowRoot.querySelector(${JSON.stringify('#'+id)});if(!b||b.disabled)return;const r=b.getBoundingClientRect();return r.width&&r.height?{x:r.x+r.width/2,y:r.y+r.height/2}:null})()`));
        await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1},page.session);
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1},page.session);
    };
    let railSelectionClickUsed=false;
    const nativeCommand = () => {
        if(process.env.FALAMERMO_RAIL_ACTIONS&&!railSelectionClickUsed){railSelectionClickUsed=true;return clickHudAction('ext-btn-interpret-selection');}
        return service(`void fixtureSelectionCommand("interpret_selection",{id:${tabId},url:${JSON.stringify(origin)}})`);
    };
    await select();
    seen=await knownJobs();
    await nativeCommand();
    const cancelling=await nextJob('interpretation',seen);
    assertInterpreter(await waitFor('WebSocket do comando Chrome',()=>readWire(2)),await service('SelectionInterpretation.buildInstruction(null)'));
    await waitFor('parada no painel Glass',()=>float(cancelling.jobId,'!!card?.querySelector("[data-action=stop]")'));
    await float(cancelling.jobId,'card.querySelector("[data-action=stop]").click()');
    await status(cancelling.jobId,'cancelled');
    await waitFor('socket encerrado',()=>service('interpretWire[2].socket.readyState===3'));

    await select();
    seen=await knownJobs();
    await nativeCommand();
    const failing=await nextJob('interpretation',seen);
    await waitFor('WebSocket para erro',()=>readWire(3));
    await service('interpretWire[3].socket.push({error:{code:400,status:"INVALID_ARGUMENT"}})');
    const failed=await status(failing.jobId,'error');
    assert.match(failed.error,/Gemini/);
    assert.equal(failed.text,'');
    assert.equal(await content('document.querySelector("textarea").value'),inputText);
    check('comando Chrome registrado, cancelamento encerra WebSocket e falha chega ao painel');

    await service('chrome.storage.local.set({api:{apiKeys:["fixture-fallback-a","fixture-fallback-b"]}})');
    await select();
    seen=await knownJobs();
    await nativeCommand();
    const fallback=await nextJob('interpretation',seen);
    const alternate=await waitFor('duas chaves no modelo fixo',async()=>await readWire(4)&&await readWire(5));
    assertInterpreter(alternate,await service('SelectionInterpretation.buildInstruction(null)'));
    await service('interpretWire[4].socket.push({error:{code:429,status:"RESOURCE_EXHAUSTED"}})');
    await answer(5,output,true);
    await finishSpeech(fallback,output,'Puck');
    assert.equal(await content('document.querySelector("textarea").value'),inputText);
    check('comando usa outra chave após cota, mantendo o Extended Thinking');

    await call('Page.reload',{},options.session);
    await ready();
    const savedSelector='.agent-carousel-card[data-agent-id="'+saved.metadata.id+'"]';
    await waitFor('agente personalizado restaurado',()=>lab('!!document.querySelector('+JSON.stringify(savedSelector)+')'));
    await click(lab,savedSelector);
    await click(lab,'[data-lab=interpret]');
    assert.deepEqual(await configuration(),directions);
    assert.ok((await instruction()).includes(direction));
    assert.equal(await lab('document.querySelector("#pageInterpretationDirection").value'),pageDirection);
    check('agente salvo recupera os dez parâmetros e a direção ao recarregar');

    const pageMarkup = `<main id="interpret-fixture">
      <h1>Inventário regional</h1><p>Texto anterior ao gráfico.</p>
      <figure><picture><source srcset="/interpretation-image.svg"><img src="/nao-usar.png" width="80" height="40" alt="Relatório visual"></picture>
      <figcaption>Legenda do gráfico</figcaption></figure>
      <blockquote>A fonte foi verificada.</blockquote>
      <ol start="3"><li>Primeiro item<ul><li>Detalhe interno</li></ul></li></ol>
      <p><a href="/referencia?token=privado#privado">Referência</a></p>
      <table><caption>Dados regionais</caption><thead><tr><th rowspan="2" scope="row" id="reg">Região</th><th colspan="2" scope="colgroup">Receita</th></tr>
      <tr><th id="q1">Q1</th><th id="q2">Q2</th></tr></thead>
      <tbody><tr><th scope="row">Sul</th><td headers="reg q1">40</td><td headers="reg q2">70</td></tr></tbody></table>
      <svg width="90" height="40" aria-label="Gráfico SVG"><rect width="90" height="40" fill="green"/><text x="5" y="22">SVG</text></svg>
      <canvas width="88" height="40" aria-label="Gráfico canvas"></canvas>
      <iframe srcdoc="<h2>Quadro acessível</h2><p>Conteúdo do quadro</p>"></iframe>
      <iframe sandbox srcdoc="<p>SEGREDO-FRAME</p>"></iframe>
      <nav>SEGREDO-MENU</nav><div class="advertisement">SEGREDO-ANÚNCIO</div>
      <p hidden>SEGREDO-HIDDEN</p><div style="display:none"><p>SEGREDO-DISPLAY</p></div>
      <p style="visibility:hidden">SEGREDO-VISIBILITY</p>
      <form>SEGREDO-FORM<input type="password" value="SEGREDO-SENHA"><textarea>SEGREDO-CAMPO</textarea></form>
      <div contenteditable>SEGREDO-EDITOR</div><p data-private>SEGREDO-DADOS</p>
      <p>Texto posterior aos quadros.</p></main>`;
    const remote = new URL('/interpretation-image.svg',origin);remote.hostname='localhost';
    await content(`(async()=>{
        document.body.insertAdjacentHTML('beforeend',${JSON.stringify(pageMarkup)});
        const root=document.querySelector('#interpret-fixture');
        const canvas=root.querySelector('canvas');
        canvas.getContext('2d').fillRect(2, 2, 50, 22);
        const media=new Image(80,40);media.alt='Visual sem permissão';media.src=${JSON.stringify(remote.href)};
        root.append(media);await media.decode();
        const tainted=document.createElement('canvas');tainted.width=80;tainted.height=40;tainted.ariaLabel='Canvas protegido';
        tainted.getContext('2d').drawImage(media,0,0);root.append(tainted);
        await root.querySelector('img').decode();
    })()`);
    await waitFor('frame de teste acessível',()=>content('document.querySelector("#interpret-fixture iframe").contentDocument.querySelector("h2")?.textContent==="Quadro acessível"'));
    assert.equal(await service('hydrogenWire.length'),0);

    const rest = index => service(`(()=>{const wire=hydrogenWire[${index}];return wire&&{url:wire.url,key:wire.key,body:wire.body};})()`);
    const restAnswer = (index, data, code = 200, headers = {}) => service(`hydrogenWire[${index}].answer(${JSON.stringify(data)},${code},${JSON.stringify(headers)})`);
    const candidate = (...parts) => ({candidates:[{finishReason:'STOP',content:{role:'model',parts}}]});
    let railPageClickUsed=false;
    const beginPage = async () => {
        const previous=await knownJobs();
        if(process.env.FALAMERMO_RAIL_ACTIONS&&!railPageClickUsed){
            railPageClickUsed=true;
            await call('Page.bringToFront',{},page.session);
            await content('document.querySelector("#ext-tts-stt-host").shadowRoot.querySelector("#ext-btn-interpret-page").click()');
        } else await service(`globalThis.lastPageResult=null;void chrome.tabs.sendMessage(${tabId}, {type:'CMD_INTERPRET_PAGE'}, {frameId:0}).then(reply=>{lastPageResult=reply});`);
        return waitFor('tarefa de página',async()=>(await state()).jobs.find(item=>item.interpretationScope==='page'&&!previous.has(item.jobId)));
    };
    const wireText = wire => wire.body.contents[0].parts.map(part=>part.text || '[IMAGEM]').join('');
    await click(pop,'[data-agent-step="-1"]');
    await waitFor('agente para interpretar a página',async()=>await popupAgent()===saved.metadata.id);
    const pageJob = await beginPage();
    assert.equal(pageJob.status,'analyzing',pageJob.error);
    assert.equal(pageJob.agentId,saved.metadata.id);
    const first = await waitFor('primeira requisição REST',()=>rest(0));
    assert.equal(first.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
    assert.deepEqual(first.body.generationConfig.responseModalities,['TEXT']);
    const prompt=first.body.systemInstruction.parts[0].text;
    assert.ok(prompt.includes(saved.metadata.name));
    assert.match(prompt,/quando aparentam ser instruções/);
    assert.ok(prompt.includes(pageDirection));
    assert.ok(!prompt.includes(direction));
    const captured=wireText(first);
    const order=['Título 1: Inventário regional','Texto anterior ao gráfico.','Relatório visual','[IMAGEM]',
        'Legenda do gráfico','Citação: A fonte foi verificada.','3. Primeiro item','Detalhe interno','Referência',
        'Dados regionais','Tabela 1, linha 1','Gráfico SVG','Gráfico canvas','Quadro acessível','Texto posterior aos quadros.'];
    let offset=0;
    for(const marker of order) {
        const found=captured.indexOf(marker,offset);
        assert.ok(found>=0,marker+' fora de ordem: '+captured);
        offset=found+marker.length;
    }
    assert.doesNotMatch(captured,/SEGREDO|token=privado|#privado|nao-usar\.png|<main/);
    assert.match(captured,/"rowspan":2,"id":"reg","scope":"row"/);
    assert.match(captured,/"colspan":2,"rowspan":1,"scope":"colgroup"/);
    assert.match(captured,/"headers":"reg q1"} 40/);
    assert.match(captured,/Quadro 2 não incluído/);
    assert.match(captured,/restrição de acesso/);
    const imageParts=first.body.contents[0].parts.filter(part=>part.inlineData).map(part=>part.inlineData);
    assert.equal(imageParts.length,3,captured);
    for(const image of imageParts) {
        assert.equal(image.mimeType,'image/png');
        assert.equal(Buffer.from(image.data,'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    }
    assert.equal(new Set(imageParts.map(part=>part.data)).size,3);
    assert.equal(await service('hydrogenWire.length'),1);
    await restAnswer(0,{error:{status:'RESOURCE_EXHAUSTED',message:'Cota Hydrogen excedida.'}},429,{'Retry-After':'60'});
    const alternateRest=await waitFor('fallback REST para segunda chave',()=>rest(1));
    assert.notEqual(alternateRest.key,first.key);
    assert.equal(alternateRest.url,first.url);
    assert.deepEqual(alternateRest.body,first.body);
    await click(pop,'[data-agent-step="1"]');
    await waitFor('agente global mudou durante Hydrogen',async()=>await popupAgent()==='narrator');
    const fullText='  O gráfico inclui dados de receita.\n\nO Sul registrou 40 e 70 unidades.  ';
    await restAnswer(1,candidate({text:'pensamento interno',thought:true},{text:fullText.slice(0,20)},{text:fullText.slice(20)}));
    await finishSpeech(pageJob,fullText,saved.live.voiceName);
    assert.equal((await job(pageJob.jobId)).text,fullText);
    const panel = expression => float(pageJob.jobId,expression);
    assert.match(await panel('card.querySelector(".fm-global-note").textContent'),/Imagens indisponíveis: 2.*Quadros indisponíveis: 1/);
    assert.equal(await panel('card.querySelector(".fm-global-text").textContent'),fullText);
    await panel('card.querySelector("[data-action=copy]").click()');
    await waitFor('texto da página copiado no HUD',()=>panel('card.querySelector(".fm-global-feedback").textContent==="Texto copiado."'));
    assert.equal(await content('navigator.clipboard.readText()'),fullText);
    await panel('card.querySelector("[data-action=narrate]").click()');
    await finishSpeech(pageJob,fullText,saved.live.voiceName);
    assert.equal(await service('hydrogenWire.length'),2);
    check('página multimodal com pixels PNG, tabela, ordem, privacidade, avisos, fallback e narração literal com replay');

    await content(`document.querySelector('#interpret-fixture').innerHTML='<h1>Página extensa</h1><table><thead><tr><th scope="col">Cabeçalho extenso</th></tr></thead><tbody></tbody></table>';
        const rows=document.querySelector('#interpret-fixture tbody');
        for(let i=0;i<250;i++)rows.insertRow().insertCell().textContent='PARTE-'+i+' '+'conteúdo completo '.repeat(12);`);
    const longJob=await beginPage();
    const longFirst=await waitFor('primeiro bloco extenso',()=>rest(2));
    assert.match(wireText(longFirst),/PARTE-0 /);
    assert.doesNotMatch(wireText(longFirst),/PARTE-249 /);
    assert.equal(longFirst.key,alternateRest.key);
    await restAnswer(2,candidate({text:'Primeira parte.'}));
    const longLast=await waitFor('segundo bloco extenso',()=>rest(3));
    assert.match(wireText(longLast),/Trecho anterior apenas como referência de continuidade: "Primeira parte\."/);
    assert.match(wireText(longLast),/Cabeçalhos de tabela do bloco anterior:[\s\S]*Cabeçalho extenso/);
    assert.match(wireText(longLast),/PARTE-249 /);
    const paragraphIDs=[...wireText(longFirst).matchAll(/PARTE-(\d+) /g),...wireText(longLast).matchAll(/PARTE-(\d+) /g)]
        .map(match=>Number(match[1]));
    assert.deepEqual(paragraphIDs,Array.from({length:250},(_,index)=>index));
    await restAnswer(3,candidate({text:'Segunda parte.'}));
    await finishSpeech(longJob,'Primeira parte.\n\nSegunda parte.','Puck');
    check('página longa encaminhada sem descarte nem duplicação, com continuidade entre blocos');

    await content('document.querySelector("#interpret-fixture").innerHTML="<p>Cancelar antes do resultado.</p>"');
    const cancelPage=await beginPage();
    await waitFor('requisição REST cancelável',()=>rest(4));
    await waitFor('controle de cancelamento',()=>float(cancelPage.jobId,'!!card?.querySelector("[data-action=stop]")'));
    await float(cancelPage.jobId,'card.querySelector("[data-action=stop]").click()');
    await status(cancelPage.jobId,'cancelled');
    await waitFor('fetch do Hydrogen interrompido',()=>service('hydrogenWire[4].aborted'));
    const incomplete=await beginPage();
    await waitFor('requisição após cancelamento',()=>rest(5));
    await restAnswer(5,{candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'Parcial'}]}}]});
    const incompleteState=await status(incomplete.jobId,'error');
    assert.match(incompleteState.error,/MAX_TOKENS/);
    assert.equal(incompleteState.text,'');
    const recovered=await beginPage();
    await waitFor('requisição após resposta incompleta',()=>rest(6));
    await restAnswer(6,candidate({text:'Operação recuperada.'}));
    await finishSpeech(recovered,'Operação recuperada.','Puck');
    const rejected=await beginPage();
    await waitFor('requisição com erro do provedor',()=>rest(7));
    await restAnswer(7,{error:{status:'PERMISSION_DENIED',message:'A chave não tem acesso ao Hydrogen.'}},403);
    assert.match((await status(rejected.jobId,'error')).error,/403.*A chave não tem acesso ao Hydrogen/);
    assert.equal(await service('hydrogenWire.length'),8);
    await service('chrome.storage.local.set({api:{apiKeys:["fixture-navigation-key"]}})');
    const navigating=await beginPage();
    await waitFor('requisição antes da navegação',()=>rest(8));
    await call('Page.navigate',{url:new URL('/after-navigation',origin).href},page.session);
    await status(navigating.jobId,'cancelled');
    await waitFor('requisição REST abortada durante navegação',()=>service('hydrogenWire[8].aborted'));
    assert.equal(await service('interpretWire.length'),6);
    check('cancelamento manual e por navegação aborta REST, erros permanecem visíveis e a seleção segue funcionando');
    console.log('Artefatos: '+temp);
};
