'use strict';
// Uses the real MV3 renderer, registry, offscreen player and AudioWorklet.
// Only the live synthesis provider is substituted by the controls harness.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = async function ({content, evaluate, worker, state, status, job, offscreen, waitFor, target, attach, locate, base, call, page}) {
    const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'falamermo-popup-glass-'));
    console.log('Evidências: ' + artifacts);
    const native = Boolean(process.env.FALAMERMO_HEADED);
    const legacy = {popupTransparency:100,popupContentTransparency:100};
    await evaluate(worker,'chrome.storage.local.set('+JSON.stringify({hudTransparency:65,hudContentTransparency:35,...legacy})+')');
    const originalUI = {theme:'dark', customPreference:'preservar', shortcuts:{readSelection:'Shift+Ctrl+K',customShortcut:'Alt+F9'}};
    await evaluate(worker,'chrome.storage.local.set('+JSON.stringify({ui:originalUI})+')');
    const nativeCommands = () => evaluate(worker,'chrome.commands.getAll()');
    const commandsBefore = await nativeCommands();
    const storedUI = () => evaluate(worker,'chrome.storage.local.get("ui").then(({ui})=>ui)');
    const ui = (type, payload = {}) => content('chrome.runtime.sendMessage(' + JSON.stringify({type, payload}) + ')');
    await ui('HUD_GLOBAL_UI_SET', {visible: true, minimized: false});
    const resize = (session,width) => call('Emulation.setDeviceMetricsOverride',
        {width,height:600,deviceScaleFactor:1,mobile:false},session);
    const open = async () => {
        if (!native) {
            const popup = await target(base + 'popup.html');
            await resize(popup.session,352);
            return popup;
        }
        await call('Target.activateTarget', {targetId: page.targetId});
        await evaluate(worker, 'chrome.action.openPopup()');
        const popup = await waitFor('Popup nativo', () => locate(base + 'popup.html'));
        return {targetId: popup.targetId, session: await attach(popup.targetId)};
    };
    let popup = await open();
    const view = expression => evaluate(popup.session, expression);
    const from = (view, selector, code) => view('((el)=>' + code + ')(document.querySelector(' + JSON.stringify(selector) + '))');
    const click = selector => from(view, selector, '{ if(!el || el.disabled) throw Error("Botão indisponível"); el.click(); }');
    const set = (window, selector, value, type = 'change') => from(window, selector,
        '{el.value=' + JSON.stringify(value) + ';el.dispatchEvent(new Event(' + JSON.stringify(type) + ',{bubbles:true}));}');
    const equals = (window, selector, value) => from(window, selector, 'el?.value === ' + JSON.stringify(value));
    const snapshot = name => call('Page.captureScreenshot', {format: 'png'}, popup.session).then(({data}) => {
        fs.writeFileSync(path.join(artifacts, name + '.png'), Buffer.from(data, 'base64'));
    });
    const hud = expression => content('((node)=>' + expression + ')(fixtureHud.querySelector(".ext-hud-card"))');
    const materials = () => view(`({
        body: getComputedStyle(document.querySelector('main')).backgroundImage,
        panel: getComputedStyle(document.querySelector('.popup-panel')).backgroundImage,
        transport: getComputedStyle(document.querySelector('[data-action=toggle]')).backgroundColor,
    })`);
    const setRangeKey = async (selector, key) => {
        await from(view, selector, 'el.focus()');
        for (const type of ['rawKeyDown', 'keyUp']) {
            await call('Input.dispatchKeyEvent', {type, key, code: key, windowsVirtualKeyCode: key === 'End' ? 35 : 36}, popup.session);
        }
    };
    const press = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
        for (const type of ['rawKeyDown','keyUp']) {
            await call('Input.dispatchKeyEvent', {type,key,code,windowsVirtualKeyCode,modifiers}, popup.session);
        }
    };
    const shortcut = key => '[data-shortcut="'+key+'"]';
    const shortcutValue = key => from(view,shortcut(key)+' .popup-shortcut-value','el?.textContent');
    const capture = async key => {
        await click(shortcut(key));
        assert.equal(await shortcutValue(key),'Pressione as teclas…');
    };

    const hudMaterials=()=>hud(`({
        structure:node.dataset.transparency,content:node.dataset.contentTransparency,
        panel:node.style.getPropertyValue('--hud-panel-alpha'),
        control:node.style.getPropertyValue('--hud-control-alpha'),
    })`);
    const persisted=()=>evaluate(worker,'chrome.storage.local.get(["hudTransparency","hudContentTransparency","popupTransparency","popupContentTransparency"])');
    await waitFor('valores existentes do HUD aparecem no Popup', async () =>
        await equals(view,'#hud-transparency','65') && await equals(view,'#hud-content-transparency','35'));
    assert.deepEqual(await persisted(), {hudTransparency:65,hudContentTransparency:35,...legacy});
    assert.deepEqual(await view('Array.from(document.querySelectorAll(".fm-global-player-buttons button"), b=>b.dataset.action)'), ['previous', 'toggle', 'next', 'panic']);
    assert.equal(await view('document.querySelectorAll(".fm-global-jobs,[data-action=create],[data-job-id],select").length'), 0);
    assert.deepEqual(await view('[...document.querySelectorAll("main section h2")].map(n=>n.textContent)'),['Agente ativo','Transparência do HUD','Reprodução global','Atalhos']);
    assert.deepEqual(await view('[...document.querySelectorAll(".popup-appearance input")].map(n=>n.id)'),['hud-transparency','hud-content-transparency']);
    assert.deepEqual(await view('[...document.querySelector("main").children].map(n=>n.id||n.className)'),
        ['popup-header','popup-panel popup-agents','popup-panel popup-appearance','popup-panel popup-playback','popup-shortcuts','status']);
    assert.doesNotMatch(await view('document.body.innerText'),/No Chrome|Configurar atalhos|páginas internas/i);
    assert.equal(await view('!!document.querySelector("#globalCommands,#openChromeShortcuts,#shortcutList input,[data-selection-action]")'),false);
    assert.deepEqual(await view('[...document.querySelectorAll("#shortcutList > button")].map(b=>b.dataset.shortcut)'),
        ['readSelection','interpretSelection','startDictation','togglePause','lensSelection','toggleHud']);
    assert.equal(await view('[...document.querySelectorAll(".popup-shortcut-label,.popup-shortcut-value")].every(el=>getComputedStyle(el).textAlign==="center")'),true);
    const visibility = '#popup-tools [aria-pressed]';
    const rounded = await view(`[...document.querySelectorAll('main,main *')].filter(node =>
        !node.matches('style,svg,svg *,.popup-agents,.popup-agents *,.popup-shortcuts,.popup-shortcuts *') && parseFloat(getComputedStyle(node).borderRadius)>0)
        .map(node => node.id || node.dataset.action || node.dataset.control || (node.matches(${JSON.stringify(visibility)}) ? 'HUD' : node.className))`);
    assert.deepEqual(rounded, ['HUD','settings','popup-panel popup-appearance','popup-panel popup-playback',
        'previous','toggle','next','panic','volume','playbackRate']);
    const audioFinishes = () => view(`[...document.querySelectorAll('.fm-global-player-buttons button, .fm-global-settings input')].map(node=>{
        const style=getComputedStyle(node);
        return [style.borderRadius, node.type==='range' ? style.accentColor : style.backgroundColor];
    })`);
    const blue = ['10px','rgba(20, 60, 88, 0.65)'];
    const slider = ['999px','rgb(96, 165, 250)'];
    const expectedFinishes = [blue,blue,blue,['10px','rgba(76, 25, 37, 0.7)'],slider,slider];
    assert.deepEqual(await audioFinishes(),expectedFinishes);
    const toolbarFill = selector => from(view,selector,'getComputedStyle(el).backgroundImage');
    const hudFill = await toolbarFill(visibility);
    const settingsFill = await toolbarFill('#settings');
    assert.match(hudFill,/linear-gradient.*rgb\(/);
    assert.match(settingsFill,/linear-gradient.*rgb\(/);
    assert.notEqual(hudFill, settingsFill);
    await waitFor('carrossel carregado',()=>view('document.querySelectorAll(".popup-agent-card[data-agent-id]").length===3'));
    const visual = await view(`[...document.querySelectorAll('.popup-agent-card')].map(card=>({
        pressed:card.getAttribute('aria-pressed'), width:card.offsetWidth, height:card.offsetHeight,
        border:getComputedStyle(card).getPropertyValue('--agent-color').trim(),
        animation:getComputedStyle(card,'::after').animationName,
        icon:!!card.querySelector('svg path'), name:card.textContent.trim(),
    }))`);
    assert.deepEqual(visual.map(card=>card.pressed), ['false','true','false']);
    assert.deepEqual(visual.map(card=>card.animation), ['none','popup-agent-border-turn','none']);
    assert.ok(visual.every(card=>card.icon&&card.name&&card.border==='#a78bfa'));
    assert.ok([visual[0],visual[2]].every(card=>card.width<visual[1].width&&card.height<visual[1].height));
    const layout = () => view(`(() => {
        const r=document.querySelector('main').getBoundingClientRect();
        const panels=[...document.querySelectorAll('main > section')].map(panel=>panel.getBoundingClientRect());
        const shortcuts=[...document.querySelectorAll('#shortcutList > button')].map(b=>b.getBoundingClientRect());
        const row=[...document.querySelectorAll('.fm-global-player-buttons button')].map(b=>b.getBoundingClientRect());
        const sliders=[...document.querySelectorAll('.popup-appearance input')].map(input=>input.getBoundingClientRect());
        const visible=[...document.querySelectorAll('.popup-header, .popup-panel, button, input, .fm-global-seek-note')].every(node=>{
            if(!node.getClientRects().length)return true;
            const box=node.getBoundingClientRect();
            return box.left>=0&&box.top>=0&&box.right<=innerWidth&&box.bottom<=innerHeight+.5;
        });
        window.scrollTo(0,1000);
        const root=document.scrollingElement;
        return {width:r.width,height:r.height,
            vertical:panels.every((panel,i)=>panel.left===panels[0].left&&panel.width===panels[0].width&&(!i||panels[i-1].bottom<panel.top)),
            shortcutColumns:shortcuts.length===6&&shortcuts.every((box,i)=>box.left===shortcuts[i%2].left&&box.top===shortcuts[i-i%2].top)
                &&shortcuts[0].right<shortcuts[1].left&&shortcuts[0].bottom<shortcuts[2].top&&shortcuts[2].bottom<shortcuts[4].top,
            overflow:root.scrollWidth>root.clientWidth||root.scrollHeight>root.clientHeight||scrollY!==0,
            clipping:[document.documentElement,document.body,...document.querySelectorAll('main,.popup-panel,#shortcutList')].some(
                node=>['hidden','clip'].includes(getComputedStyle(node).overflowY)),
            visible,scrollSize:[root.scrollWidth,root.scrollHeight],scrollOffset:scrollY,
            panelHeights:panels.map(panel=>panel.height),oneRow:row.every(b=>b.top===row[0].top&&b.height>=30),
            alignedSliders:sliders[0].top===sliders[1].top,viewport:[innerWidth,innerHeight]};
    })()`);
    async function visibleLayout() {
        const geometry = await layout();
        assert.equal(geometry.vertical && geometry.shortcutColumns,true,JSON.stringify(geometry));
        assert.equal(geometry.overflow || geometry.clipping,false,JSON.stringify(geometry));
        assert.equal(geometry.visible,true,JSON.stringify(geometry));
        return geometry;
    }
    const geometry = await visibleLayout();
    assert.equal(geometry.width, 352);
    assert.equal(geometry.oneRow, true);
    assert.equal(geometry.alignedSliders, true);
    assert.ok(geometry.height<600, JSON.stringify(geometry));
    console.log('PASS quatro cards empilhados e seis atalhos em duas colunas, sem rolagem ou recorte');
    await snapshot('popup-padrao');
    if (!native) {
        for (const width of [352,300,240]) {
            await resize(popup.session,width);
            assert.equal((await visibleLayout()).width,width);
        }
        await resize(popup.session,352);
    }

    await waitFor('combinações existentes carregadas', async () => await shortcutValue('readSelection')==='Shift+Ctrl+K');
    assert.equal(await shortcutValue('interpretSelection'),'Gravar');
    assert.equal(await shortcutValue('togglePause'),'Pause');
    await capture('interpretSelection');
    const frame = await from(view,shortcut('interpretSelection'),`{
        const ring=getComputedStyle(el,'::after');
        return {color:getComputedStyle(el).borderTopColor, gradient:ring.backgroundImage, animation:ring.animationName};
    }`);
    assert.equal(frame.color,'rgba(255, 255, 255, 0.44)');
    assert.match(frame.gradient,/conic-gradient.*rgb\(255, 255, 255\)/);
    assert.equal(frame.animation,'popup-agent-border-turn');
    await snapshot('popup-captura');
    await press('Escape','Escape',27);
    assert.equal(await shortcutValue('interpretSelection'),'Gravar');
    assert.equal(await from(view,shortcut('interpretSelection'),'getComputedStyle(el,"::after").animationName'),'none');
    assert.deepEqual(await storedUI(),originalUI);
    await capture('interpretSelection');
    await press('K','KeyK',75,10);
    await waitFor('conflito local exibido',()=>from(view,'#shortcutStatus','el.textContent.includes("Narrar seleção")'));
    assert.equal(await shortcutValue('interpretSelection'),'Gravar');
    assert.deepEqual(await storedUI(),originalUI);
    await visibleLayout();
    const nativeTranslation = commandsBefore.find(command=>command.name==='translate_selection');
    assert.equal(nativeTranslation.shortcut,'Alt+Shift+Y');
    await capture('interpretSelection');
    await press('Y','KeyY',89,9);
    await waitFor('conflito nativo exibido',()=>from(view,'#shortcutStatus','el.textContent.includes("Traduzir seleção")'));
    assert.deepEqual(await storedUI(),originalUI);
    await capture('interpretSelection');
    await press('J','KeyJ',74,10);
    await waitFor('gravação confirmada', async () => await shortcutValue('interpretSelection')==='Ctrl+Shift+J');
    await capture('interpretSelection');
    await press('Escape','Escape',27);
    assert.equal(await shortcutValue('interpretSelection'),'Ctrl+Shift+J');
    await capture('interpretSelection');
    await press('Q','KeyQ',81,10);
    await waitFor('regravação confirmada', async () => await shortcutValue('interpretSelection')==='Ctrl+Shift+Q');
    assert.deepEqual(await storedUI(),{...originalUI,shortcuts:{...originalUI.shortcuts,interpretSelection:'Ctrl+Shift+Q'}});
    assert.deepEqual(await nativeCommands(),commandsBefore);

    const initial = await materials();
    const hudBefore = await hudMaterials();
    await setRangeKey('#hud-transparency','End');
    await waitFor('estrutura do HUD chegou ao máximo',async()=>(await hudMaterials()).structure==='100');
    const hudTransparent = await hudMaterials();
    assert.notEqual(hudTransparent.panel,hudBefore.panel);
    assert.equal(hudTransparent.control,hudBefore.control);
    assert.deepEqual(await materials(),initial);

    await setRangeKey('#hud-content-transparency','Home');
    await waitFor('elementos do HUD chegaram à opacidade máxima',async()=>(await hudMaterials()).content==='0');
    const hudOpaqueElements = await hudMaterials();
    assert.equal(hudOpaqueElements.panel,hudTransparent.panel);
    assert.notEqual(hudOpaqueElements.control,hudTransparent.control);
    assert.deepEqual(await materials(),initial);
    const finalPrefs={hudTransparency:100,hudContentTransparency:0,...legacy};
    assert.deepEqual(await persisted(),finalPrefs);
    await call('Target.closeTarget',{targetId:popup.targetId});
    popup=await open();
    await waitFor('reabertura mantém as preferências do HUD',async()=>await equals(view,'#hud-transparency','100')
        &&await equals(view,'#hud-content-transparency','0'));
    await waitFor('reabertura mantém o atalho regravado',async()=>await shortcutValue('interpretSelection')==='Ctrl+Shift+Q');
    assert.deepEqual(await nativeCommands(),commandsBefore);
    console.log('PASS captura, regravação, Esc, conflitos local/nativo e persistência; comandos Chrome preservados');
    assert.deepEqual(await persisted(),finalPrefs);
    assert.deepEqual(await hudMaterials(),hudOpaqueElements);
    assert.deepEqual(await materials(),initial);
    console.log('PASS estrutura e elementos do HUD independentes, ao vivo e persistentes após reabrir');

    if (native) {
        await waitFor('botão reflete HUD visível', () => from(view,visibility,'el.getAttribute("aria-pressed")==="true"'));
        const visibleFill = await toolbarFill(visibility);
        await click(visibility);
        await waitFor('HUD oculto', () => hud('node.classList.contains("hidden")'));
        await waitFor('botão reflete HUD oculto', () => from(view,visibility,'el.getAttribute("aria-pressed")==="false"'));
        assert.notEqual(await toolbarFill(visibility),visibleFill);
        await snapshot('popup-hud-oculto');
        await click(visibility);
        await waitFor('HUD reaparece na aba de origem', () => hud('!node.classList.contains("hidden")'));
        console.log('PASS Popup nativo mostra/oculta o HUD na aba de origem');
    }

    const created = await ui('HUD_GLOBAL_CREATE');
    assert.equal(created.success, true);
    const id = created.state.activeTaskId;
    const act = (action, payload = {}) => ui('HUD_GLOBAL_COMMAND',{jobId:id,action,...payload});
    assert.equal((await act('edit',{text:'Áudio de teste do Popup.',expectedText:''})).success,true);
    assert.equal((await act('play')).success,true);
    const audio = await offscreen();
    await waitFor('turno de áudio', () => evaluate(audio,'fixtureTurns.length>0'));
    await evaluate(audio,'fixtureTurns[0].receive(fixturePcm(18))');
    await status(id,'playing');
    await waitFor('player Popup reproduzindo',()=>view('document.querySelector("[data-playback]").dataset.playback==="playing"'));
    const checkNote = async (singleLine = true) => {
        const note = await view(`(()=>{
            const element=document.querySelector('.popup-playback .fm-global-seek-note');
            const range=document.createRange();
            range.selectNodeContents(element);
            return {message:element.textContent,lines:range.getClientRects().length,
                fits:range.getBoundingClientRect().width<=element.clientWidth};
        })()`);
        assert.equal(note.message,'Saltos de 5 s, até 60 s atrás. Sem busca por palavra.');
        assert.ok(note.fits && (singleLine ? note.lines===1 : note.lines>0));
    };
    await checkNote();
    await visibleLayout();
    assert.deepEqual(await audioFinishes(),expectedFinishes);
    if (!native) {
        for (const width of [352,300,240]) {
            await resize(popup.session,width);
            await checkNote(false);
            await visibleLayout();
        }
        await resize(popup.session,352);
    }
    await snapshot('popup-reproduzindo');
    const currentAgent = (await job(id)).agentId;
    const wireVoice = session => evaluate(session,'fixtureTurns[0]?.fixtureSetup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName');
    const originalVoice = await wireVoice(audio);
    assert.equal(currentAgent,'narrator');
    await click('[data-agent-step="1"]');
    await waitFor('novo agente selecionado durante a narração',()=>view('document.querySelector(".popup-agent-card[aria-pressed=true]").dataset.agentId==="translator"'));
    assert.equal((await job(id)).agentId,currentAgent);
    assert.equal(await wireVoice(audio),originalVoice);
    assert.equal(await evaluate(audio,'fixtureTurns.length'),1);
    await click('[data-action=toggle]');
    await status(id,'paused');
    await waitFor('Popup renderiza pausa',()=>view('document.querySelector("[data-playback]").dataset.playback==="paused"'));
    const seek = async (direction, predicate) => {
        const previous = (await job(id)).progress.controlSeq;
        await click('[data-action='+direction+']');
        await waitFor('ACK '+direction,async()=>{
            const current=await job(id);
            return current.status==='paused'&&current.progress.controlSeq>previous&&predicate(current.progress.currentTime);
        });
    };
    await seek('next', position => position >= 5);
    await seek('previous', position => position < 3);
    await waitFor('controle de volume do Popup montado', () => view('!!document.querySelector(".fm-global-player [data-control=volume]")'));
    await set(view,'[data-control=volume]','.45','input');
    await waitFor('volume global confirmado',async()=>(await state()).playback.volume===.45);
    assert.equal(await content('fixtureHud.querySelector(".fm-global-player")'),null);
    await set(view,'[data-control=playbackRate]','1.4','input');
    await waitFor('velocidade confirmada no player e no cartão da tarefa',async()=>
        await evaluate(audio,'fixtureJobs.get('+JSON.stringify(id)+').player.status().playbackRate===1.4')
        && await content(`fixtureHud.querySelector('[data-job-id="${id}"] [data-card-control=playbackRate]')?.value==="1.4"`));
    const pausedGeometry = await visibleLayout();
    await snapshot('popup-pausado');
    await capture('interpretSelection');
    await press('K','KeyK',75,10);
    await waitFor('conflito durante pausa exibido',()=>from(view,'#shortcutStatus','el.textContent.includes("Narrar seleção")'));
    const conflictGeometry = await visibleLayout();
    await snapshot('popup-conflito');
    await click('[data-action=toggle]');
    await status(id,'playing');
    await click('[data-action=panic]');
    await status(id,'cancelled');
    await waitFor('Parar tudo concluiu',async()=>
        await view('document.querySelector("[data-action=panic]").getAttribute("aria-busy")==="false"')
        && !await locate(base+'offscreen.html'));
    console.log('PASS Play/Pause, seek ±5 com ACK, volume e velocidade compartilhados, Parar tudo encerra o offscreen');

    const fresh = await ui('TTS_REQUEST',{text:'Nova narração após trocar de agente.'});
    assert.equal(fresh.success,true);
    assert.equal((await job(fresh.data.jobId)).agentId,'translator');
    const freshAudio=await offscreen();
    assert.equal(await waitFor('voz Live do novo agente',()=>wireVoice(freshAudio)),'Charon');
    await click('[data-action=panic]');
    await status(fresh.data.jobId,'cancelled');
    console.log('PASS trocar agente preserva a narração em curso e muda a voz da próxima');

    if (native && !await locate(base+'popup.html')) popup = await open();
    await waitFor('editor pronto para restaurar padrões',()=>from(view,'#resetShortcuts','!el.disabled'));
    await click('#resetShortcuts');
    await waitFor('padrões exibidos',async()=>await shortcutValue('readSelection')==='Ctrl+B' &&
        await shortcutValue('interpretSelection')==='Gravar');
    const restored = await storedUI();
    assert.equal(restored.customPreference,originalUI.customPreference);
    assert.equal(restored.shortcuts.customShortcut,originalUI.shortcuts.customShortcut);
    assert.deepEqual(await nativeCommands(),commandsBefore);
    console.log('PASS restauração altera somente os seis atalhos da extensão');
    await click('#settings');
    assert.ok(await waitFor('atalho abre Opções reais',()=>locate(base+'options.html')));
    console.log('PASS atalho abre Opções');
    fs.writeFileSync(path.join(artifacts,'results.json'),JSON.stringify({native,geometry,pausedGeometry,conflictGeometry,rounded,hudFill,settingsFill,finalPrefs},null,2));
};
