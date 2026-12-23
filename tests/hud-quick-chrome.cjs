'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');

module.exports=async ({content,evaluate,worker,status,offscreen,waitFor,target,base,call,page,press,job})=>{
    const hud=expression=>content('((h)=>'+expression+')(fixtureHud)');
    const send=(type,payload)=>content('chrome.runtime.sendMessage('+JSON.stringify({type,payload})+')');
    const choice=key=>'[data-quick-setting="'+key+'"]';
    const value=(key,expected)=>hud('h.querySelector('+JSON.stringify(choice(key))+').dataset.value==='+JSON.stringify(expected));
    const custom=[['quick-persona-a','Agente personalizado A'],['quick-persona-b','Agente personalizado B']];
    await evaluate(worker,`chrome.storage.local.get("agents").then(({agents})=>chrome.storage.local.set({agents:{...agents,
        customAgents:${JSON.stringify(custom)}.map(([id,name])=>({metadata:{id,name}}))}}))`);
    const button='#ext-btn-quick-settings', panel='#ext-hud-quick-settings';
    const toggle=()=>hud('h.querySelector("'+button+'").click()');
    const opened=()=>hud('!h.querySelector("'+panel+'").hidden');
    await send('HUD_GLOBAL_UI_SET',{visible:true,minimized:true});
    assert.equal(await hud('h.querySelector("'+button+'").nextElementSibling.id'),'ext-global-emergency');
    assert.ok(await hud('!!h.querySelector("#ext-btn-options")'));
    assert.equal(await opened(),false);
    await toggle();
    await waitFor('cinco controles prontos',()=>hud('[...h.querySelectorAll("[data-quick-setting] button")].every(s=>!s.disabled)'));
    assert.deepEqual(await hud(`(()=>{const menu=h.querySelector('${panel}');return{gap:getComputedStyle(menu).gap,padding:getComputedStyle(menu).padding,cardPadding:[...menu.querySelectorAll('.fm-global-card')].map(card=>getComputedStyle(card).padding)}})()`),{gap:'3px',padding:'1px',cardPadding:['3px 5px','3px 5px','3px 5px','3px 5px','3px 5px']},'todos os cards rápidos usam margens e preenchimentos compactos');
    assert.deepEqual(await hud(`[...h.querySelectorAll("${panel} .fm-global-card")].map(card=>[
        card.dataset.taskType,
        [...card.querySelectorAll("[data-quick-setting]")].map(control=>control.dataset.quickSetting),
        getComputedStyle(card,"::before").backgroundImage.includes("conic-gradient"),
    ])`), [
        ['dictation',['dictationInsertion','mode'],true],
        ['narration',['activeAgentId'],true],
        ['lens',['lensOutputLanguage'],true],
        ['hud',['hudScrollSpeed'],false],
        ['hud',[],false],
    ]);
    assert.deepEqual(await hud(`[...h.querySelectorAll('${panel} [data-quick-transparency]')].map(input=>input.dataset.quickTransparency)`),['hudTransparency','hudContentTransparency']);
    assert.deepEqual(await hud(`[...h.querySelectorAll('${panel} .fm-hud-transparency .ext-quick-range')].map(row=>({columns:getComputedStyle(row).gridTemplateColumns.split(' ').length,label:row.querySelector('span').textContent}))`),[
        {columns:4,label:'Trans. Estr.'},{columns:4,label:'Trans. Elem.'}
    ]);
    assert.deepEqual(await hud(`[...h.querySelectorAll('${panel} .fm-hud-transparency [data-quick-color]')].map(input=>input.dataset.quickColor)`),['hudStructureColor','hudElementColor']);
    assert.equal(await hud('h.querySelector("#ext-btn-panic-all").nextElementSibling.id'),'ext-btn-quick-settings');
    assert.equal(await hud('h.querySelector("#ext-btn-panic-all").previousElementSibling.id'),'ext-global-compact');
    assert.equal(await hud(`(()=>{const panic=h.querySelector('#ext-btn-panic-all').getBoundingClientRect(),quick=h.querySelector('#ext-btn-quick-settings').getBoundingClientRect();return panic.bottom<=quick.top})()`),true,'parada total aparece acima dos ajustes rápidos');
    assert.deepEqual(await hud(`(()=>{const title=h.querySelector('.ext-hud-title'),badge=h.querySelector('.ext-hud-badge'),box=h.querySelector('${panel} .fm-hud-transparency');return{
        titleBackground:getComputedStyle(title).backgroundColor,badgeBackground:getComputedStyle(badge).backgroundColor,
        badgeTransform:getComputedStyle(badge).textTransform,outline:getComputedStyle(box,'::before').backgroundImage
    }})()`),{titleBackground:'rgba(0, 0, 0, 0)',badgeBackground:'rgba(0, 0, 0, 0)',badgeTransform:'uppercase',outline:await hud(`getComputedStyle(h.querySelector('${panel} .fm-hud-transparency'),'::before').backgroundImage`)});
    const out=fs.mkdtempSync(path.join(os.tmpdir(),'falamermo-hud-quick-'));
    const screenshot=async (name,clip)=>{
        const shot=await call('Page.captureScreenshot',{format:'png',...(clip?{clip}: {})},page.session);
        fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));
        return shot.data;
    };
    const borders=()=>hud(`[...h.querySelectorAll("${panel} .fm-global-card")]
        .filter(card=>['dictation','narration','lens'].includes(card.dataset.taskType)).map(card=>{
        const style=getComputedStyle(card,"::before"), glow=getComputedStyle(card,"::after"), rect=card.getBoundingClientRect();
        return {name:style.animationName, state:style.animationPlayState, duration:style.animationDuration,
            angle:parseFloat(style.getPropertyValue("--fm-border-angle")), gradient:style.backgroundImage,
            color:getComputedStyle(card).getPropertyValue("--task-main").trim().toLowerCase(),
            accent:getComputedStyle(card).getPropertyValue("--task-accent").trim().toLowerCase(),
            glow:glow.animationName, size:[rect.width,rect.height]};
    })`);
    await waitFor('HUD terminou a transição de abertura',()=>hud('getComputedStyle(h.querySelector(".ext-hud-card")).opacity==="1"'));
    const initialBorders=await borders();
    assert.deepEqual(initialBorders.map(row=>row.color),['#10a37f','#2563eb','#ea580c']);
    assert.deepEqual(initialBorders.map(row=>row.accent),['#34d399','#38bdf8','#fb923c']);
    assert.ok(initialBorders.every(row=>row.name==='fm-task-border-turn'&&row.state==='running'&&row.duration==='4s'&&row.glow==='none'));
    for(const row of initialBorders){
        const stops=[...row.gradient.matchAll(/rgb\(255, 255, 255\) ([\d.]+)deg(?: ([\d.]+)deg)?/g)]
            .flatMap(match=>[match[1],match[2]].filter(Boolean).map(Number));
        assert.deepEqual(stops,[146,148,326,328],'os mesmos reflexos estreitos do contorno das tarefas');
    }
    const clip=await hud(`(()=>{
        const rect=h.querySelector("${panel}").getBoundingClientRect();
        const x=Math.floor(rect.left), y=Math.floor(rect.top);
        return {x,y,width:Math.ceil(rect.right)-x,height:Math.ceil(rect.bottom)-y,scale:1};
    })()`);
    const frames=new Set(), totalAngles=initialBorders.map(()=>0), start=performance.now();
    let previous=initialBorders;
    for(let index=0;index<=32;index++){
        const wait=start+index*125-performance.now();
        if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
        frames.add(await screenshot('contorno-'+String(index).padStart(2,'0'),clip));
        const rows=await borders();
        assert.deepEqual(rows.map(row=>row.size),initialBorders.map(row=>row.size));
        rows.forEach((row,card)=>{
            const step=(row.angle-previous[card].angle+360)%360;
            assert.ok(step<90&&(!index||step>0),'o ângulo avança em passos ao longo do contorno');
            totalAngles[card]+=step;
        });
        previous=rows;
    }
    assert.ok(totalAngles.every(angle=>angle>=350),'os três brilhos percorrem uma volta completa');
    assert.ok(frames.size>=30,'o movimento aparece na renderização capturada');
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},page.session);
    await waitFor('preferência desativa as animações',async()=>(await borders()).every(row=>row.name==='none'&&row.glow==='none'));
    const still=await borders();
    assert.deepEqual(still.map(row=>row.size),initialBorders.map(row=>row.size));
    assert.ok(still.every(row=>row.gradient.includes('conic-gradient')));
    await screenshot('movimento-reduzido');
    const stillFrame=await screenshot('contorno-estatico',clip);
    assert.equal(await screenshot('contorno-estatico-confirmacao',clip),stillFrame);
    assert.deepEqual(await borders(),still);
    await call('Emulation.setEmulatedMedia',{features:[]},page.session);
    const layout=()=>hud(`[...h.querySelectorAll("${panel} [data-quick-setting]")].map(control=>{
        const r=control.getBoundingClientRect(), card=control.closest(".fm-global-card");
        const label=control.closest(".fm-global-card-header").querySelector(".fm-global-kind");
        const previous=control.firstElementChild.getBoundingClientRect(), next=control.lastElementChild.getBoundingClientRect();
        const value=control.querySelector(".ext-quick-value"), active=value.getBoundingClientRect();
        return {title:label.textContent,left:r.left,right:r.right-card.getBoundingClientRect().right,top:r.top,bottom:r.bottom,
            centered:Math.abs((previous.right+next.left)/2-(active.left+active.right)/2)<1,
            arrows:[previous.width,next.width], overflow:label.scrollWidth>label.clientWidth||value.scrollWidth>value.clientWidth,
            labels:[...control.querySelectorAll("button")].map(b=>b.getAttribute("aria-label"))};
    })`);
    const checkLayout=async()=>{
        const rows=await layout();
        assert.deepEqual(rows.map(row=>row.title),['Inserção STT','Modo STT','Agente TTS','Modo Lens','Velocidade da rolagem']);
        assert.ok(rows[1].top>=rows[0].bottom,'as duas linhas de STT ocupam alturas distintas');
        assert.equal(rows[0].left,rows[1].left,'as setas da esquerda de STT ficam alinhadas');
        for(const row of rows){
            assert.ok(Math.abs(row.right-rows[0].right)<1);
            assert.ok(row.right<0&&row.right>=-15);
            assert.equal(row.centered,true);
            assert.deepEqual(row.arrows,[24,24]);
            assert.equal(row.overflow,false);
            assert.equal(row.labels.length,2);
            assert.ok(row.labels.every(label=>label.endsWith(row.title)));
        }
    };
    const key=async (name,code)=>{
        for(const type of ['rawKeyDown','keyUp'])await call('Input.dispatchKeyEvent',{type,key:name,code:name,windowsVirtualKeyCode:code},page.session);
    };
    const clickPoint=async point=>{
        await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1},page.session);
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1},page.session);
    };
    const arrow=(setting,direction)=>choice(setting)+' button[data-direction="'+direction+'"]';
    const pointFor=async selector=>hud(`(()=>{
        const item=h.querySelector(${JSON.stringify(selector)});item.scrollIntoView({block:"nearest"});const r=item.getBoundingClientRect();
        return{x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    const saved=(setting,expected)=>evaluate(worker,`chrome.storage.local.get(["ui","agents","sttRecognition","hudScrollSpeed"]).then(({ui,agents,sttRecognition,hudScrollSpeed})=>{
        const values={dictationInsertion:ui?.dictationInsertion||"final",lensOutputLanguage:ui?.lensOutputLanguage||"original",
            activeAgentId:agents?.activeAgentId,mode:sttRecognition?.mode||"VERBATIM",hudScrollSpeed:String(hudScrollSpeed??0.7)};
        return String(values[${JSON.stringify(setting)}])===${JSON.stringify(expected)};
    })`);
    const confirm=(setting,expected)=>waitFor(setting+' = '+expected,async()=>await value(setting,expected)&&await saved(setting,expected));
    const step=async(setting,direction,expected)=>{
        await clickPoint(await pointFor(arrow(setting,direction)));
        await confirm(setting,expected);
    };
    const agentOrder=(await send('AGENT_SELECTION_GET')).agents.map(({id})=>id);
    assert.deepEqual(agentOrder.slice(-2),custom.map(([id])=>id));
    await checkLayout();
    assert.equal(await hud('h.querySelector("'+panel+'").offsetWidth'),296);
    assert.equal(await hud('h.querySelectorAll("'+panel+' select, '+panel+' [role=listbox], '+panel+' [role=menu]").length'),0);
    await screenshot('seletores-horizontais');
    const setTransparency=async(key,value)=>{
        const dataset=key==='hudTransparency'?'transparency':'contentTransparency';
        await hud(`(()=>{const input=h.querySelector('${panel} [data-quick-transparency="${key}"]');input.focus();input.value=${value};input.dispatchEvent(new Event('input',{bubbles:true}));return h.querySelector('.ext-hud-card').dataset.${dataset}})()`);
        assert.equal(await hud(`h.querySelector('.ext-hud-card').dataset.${dataset}`),String(value),'slider aplica durante o ajuste');
        const reply=await hud(`h.querySelector('${panel} [data-quick-transparency="${key}"]').onchange(new Event('change'))`);
        assert.equal(reply?.success,true,'serviço MV3 confirma transparência: '+JSON.stringify(reply));
        const stored=await evaluate(worker,`chrome.storage.local.get(${JSON.stringify(key)}).then(x=>x[${JSON.stringify(key)}])`);
        assert.equal(stored,value,key+' gravada no storage local');
    };
    const setColor=async(key,value)=>{
        await hud(`(()=>{const input=h.querySelector('${panel} [data-quick-color="${key}"]');input.click();const hex=h.querySelector('#ext-hud-color-value');hex.value=${JSON.stringify(value)};hex.dispatchEvent(new Event('input',{bubbles:true}));return h.querySelector('.ext-hud-card').dataset.${key==='hudStructureColor'?'structureColor':'elementColor'}})()`);
        assert.equal(await hud(`h.querySelector('.ext-hud-card').dataset.${key==='hudStructureColor'?'structureColor':'elementColor'}`),value.toLowerCase(),'seletor de cor aplica imediatamente');
        await hud('h.querySelector("#ext-hud-color-apply").click()');
        await waitFor('persistência da cor confirmada pelo serviço MV3',()=>evaluate(worker,`chrome.storage.local.get(${JSON.stringify(key)}).then(x=>x[${JSON.stringify(key)}]===${JSON.stringify(value.toLowerCase())})`));
        const stored=await evaluate(worker,`chrome.storage.local.get(${JSON.stringify(key)}).then(x=>x[${JSON.stringify(key)}])`);
        assert.equal(stored,value.toLowerCase(),key+' gravada no storage local: '+JSON.stringify({stored}));
    };
    await setTransparency('hudTransparency',35);
    await setTransparency('hudContentTransparency',70);
    const framePaint=()=>hud(`(()=>{const clean=value=>value.replace(/from -?[\\d.]+deg/g,'from <angle>'),nodes=[...h.querySelectorAll('${panel} .fm-global-card,.ext-hud-header,#ext-btn-quick-settings')];return nodes.map(node=>{const read=pseudo=>{const s=getComputedStyle(node,pseudo);return{borderColor:s.borderTopColor,borderWidth:s.borderTopWidth,boxShadow:s.boxShadow,opacity:s.opacity,filter:s.filter,backgroundImage:clean(s.backgroundImage),animation:s.animationName,duration:s.animationDuration,playState:s.animationPlayState}};return[read(null),read('::before'),read('::after')];})})()`);
    const framesBeforeColor=await framePaint();
    for(const paper of ['#f4f6fa','#101a2c']){
        await evaluate(page.session,'document.body.style.background='+JSON.stringify(paper));
        for(const level of [0,25,50,75,100]){
            await setTransparency('hudTransparency',level);
            await setTransparency('hudContentTransparency',level);
            assert.deepEqual(await framePaint(),framesBeforeColor,'molduras independentes em '+paper+' a '+level+'%');
            if(level===0||level===100)await screenshot('molduras-'+paper.slice(1)+'-'+level);
        }
    }
    await setTransparency('hudTransparency',35);
    await setTransparency('hudContentTransparency',70);
    await setColor('hudStructureColor','#e04a7a');
    await setColor('hudElementColor','#3478d4');
    assert.deepEqual(await framePaint(),framesBeforeColor,'seletores de cor alteram fundos sem mudar molduras ou brilhos');
    const structurePaint=await hud(`(()=>{const glass=h.querySelector('.ext-hud-panel>.ext-hud-glass'),card=h.querySelector('.ext-hud-card');return{background:getComputedStyle(glass).backgroundColor,rgb:card.style.getPropertyValue('--hud-structure-rgb')}})()`);
    assert.ok(structurePaint.background.includes('224, 74, 122')||structurePaint.background.startsWith('color(srgb'),'estrutura combina a cor escolhida com sua opacidade: '+JSON.stringify(structurePaint));
    const cssAlpha=background=>Number(background.match(/,\s*([\d.]+)\s*\)$/)?.[1]??background.match(/\/\s*([\d.]+)\s*\)$/)?.[1]);
    assert.ok(Math.abs(cssAlpha(structurePaint.background)-.343)<.02,'opacidade estrutural acompanha 35% sobre a cor selecionada: '+structurePaint.background);
    const elementPaint=await hud(`(()=>{const card=h.querySelector('${panel} .fm-global-card'),host=h.querySelector('.ext-hud-card');return{background:getComputedStyle(card).backgroundColor,rgb:host.style.getPropertyValue('--hud-element-rgb')}})()`);
    assert.ok(elementPaint.background.includes('52, 120, 212')||elementPaint.background.startsWith('color(srgb'),'elementos combinam a cor escolhida com sua opacidade: '+JSON.stringify(elementPaint));
    assert.ok(Math.abs(cssAlpha(elementPaint.background)-.856)<.02,'opacidade dos elementos acompanha 70% sobre a cor selecionada: '+elementPaint.background);
    await screenshot('cores-e-transparencias-aplicadas');
    await toggle();await toggle();
    await waitFor('valores persistidos aparecem ao reabrir configurações',()=>hud(`h.querySelector('${panel} [data-quick-transparency="hudTransparency"]').value==='35'&&h.querySelector('${panel} [data-quick-transparency="hudContentTransparency"]').value==='70'&&h.querySelector('${panel} [data-quick-color="hudStructureColor"]').dataset.value==='#e04a7a'&&h.querySelector('${panel} [data-quick-color="hudElementColor"]').dataset.value==='#3478d4'`));
    for(const [setting,options,initial] of [
        ['dictationInsertion',['realtime','final'],'final'],
        ['activeAgentId',agentOrder,'narrator'],
        ['mode',['VERBATIM','SMART'],'VERBATIM'],
        ['lensOutputLanguage',['original','pt-BR'],'original'],
        ['hudScrollSpeed',['0.5','0.7','1','1.25','1.5'],'0.7'],
    ]){
        assert.equal(await value(setting,initial),true);
        for(const direction of [1,-1]){
            const start=options.indexOf(initial);
            const point=await pointFor(arrow(setting,direction));
            for(let distance=1;distance<=options.length;distance++){
                const expected=options[(start+direction*distance+options.length)%options.length];
                await clickPoint(point);
                await confirm(setting,expected);
                assert.deepEqual(await pointFor(arrow(setting,direction)),point);
            }
        }
    }
    assert.equal(await opened(),true,'cliques dentro do painel mantêm as configurações abertas');
    const nextAgent=await pointFor(arrow('activeAgentId',1));
    for(let i=0;i<3;i++)await clickPoint(nextAgent);
    await confirm('activeAgentId',agentOrder[3]);
    const previousAgent=await pointFor(arrow('activeAgentId',-1));
    for(let i=0;i<3;i++)await clickPoint(previousAgent);
    await confirm('activeAgentId','narrator');
    await hud('h.querySelector('+JSON.stringify(arrow('activeAgentId',-1))+').focus()');
    await key('ArrowLeft',37);
    await confirm('activeAgentId',agentOrder.at(-1));
    await key('ArrowRight',39);
    await confirm('activeAgentId','narrator');
    await content(`globalThis.quickSend=chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage=message=>message.type==="HUD_QUICK_SETTING"&&message.payload.setting==="mode"
            ?Promise.resolve({success:false,error:"Alteração recusada no teste."}):quickSend(message);`);
    try{
        await clickPoint(await pointFor(arrow('mode',1)));
        await waitFor('preferência recusada volta ao valor salvo',async()=>await value('mode','VERBATIM')&&
            await hud('h.querySelector("'+panel+' .fm-global-message").textContent==="Alteração recusada no teste."'));
        assert.equal(await saved('mode','VERBATIM'),true);
    }finally{await content('chrome.runtime.sendMessage=quickSend');}
    await toggle();assert.equal(await opened(),false);
    await toggle();
    await hud('h.querySelector("'+panel+' button").focus()');
    await key('Escape',27);
    assert.equal(await opened(),false);
    assert.equal(await hud('h.activeElement===h.querySelector("'+button+'")'),true,'Escape devolve o foco ao botão de origem');
    await toggle();
    await clickPoint(await pointFor(arrow('hudScrollSpeed',1)));
    await confirm('hudScrollSpeed','1');
    assert.equal(await opened(),true,'clique interno não fecha o painel');
    await clickPoint(await pointFor(arrow('hudScrollSpeed',-1)));
    await confirm('hudScrollSpeed','0.7');
    const outside=await evaluate(page.session,'({x:20,y:20})');
    await clickPoint(outside);
    await waitFor('clique fora fecha configurações rápidas',async()=>!(await opened()));
    await toggle();
    const options=await target(base+'options.html');
    const optEval=expression=>evaluate(options.session,expression);
    await waitFor('Opções carregadas',()=>optEval('typeof currentAgent==="object"&&!!currentAgent'));
    await step('dictationInsertion',1,'realtime');
    await confirm('mode','VERBATIM');
    await waitFor('STT e Opções sincronizados',async()=>await content('fixtureStt.insertionMode==="realtime"')&&await optEval('document.querySelector("#dictationInsertion").value==="realtime"'));
    const activeCard=()=>optEval('document.querySelector(".agent-carousel-card[aria-pressed=true]").dataset.agentId');
    assert.equal(await activeCard(),'');
    await optEval(`document.querySelector('.agent-carousel-card[data-agent-id="narrator"]').click()`);
    await step('activeAgentId',1,'translator');
    await waitFor('agente sincronizado nas Opções',async()=>await activeCard()==='translator');
    await optEval(`document.querySelector('.agent-carousel-card[data-agent-id="narrator"]').click();
        document.querySelector('[data-lab=save]').click();document.querySelector('#makeDefault').click();`);
    await waitFor('agente padrão definido nas Opções aparece no HUD',()=>value('activeAgentId','narrator'));
    await step('mode',1,'SMART');
    await confirm('dictationInsertion','realtime');
    await step('lensOutputLanguage',1,'pt-BR');
    await waitFor('SMART persistido e mostrado nas Opções',async()=>await evaluate(worker,'chrome.storage.local.get("sttRecognition").then(x=>x.sttRecognition.mode==="SMART")')&&await optEval('document.querySelector("#sttRecognitionCompatibility").textContent.includes("Modo SMART")'));
    await toggle();await toggle();
    await waitFor('SMART sobrevive à reabertura',()=>value('mode','SMART'));
    assert.equal(await value('lensOutputLanguage','pt-BR'),true);
    await call('Page.bringToFront',{},page.session);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:480,deviceScaleFactor:1,mobile:false},page.session);
    await new Promise(resolve=>setTimeout(resolve,200));
    const narrowLayout=await hud(`(()=>{
        const rail=h.querySelector("#ext-drag-handle").getBoundingClientRect(), menu=h.querySelector("${panel}").getBoundingClientRect();
        return{rail:{top:rail.top,bottom:rail.bottom,left:rail.left,right:rail.right},menu:{top:menu.top,bottom:menu.bottom,left:menu.left,right:menu.right,height:menu.height},viewport:innerHeight};
    })()`);
    assert.ok(narrowLayout.menu.top>=0&&narrowLayout.menu.bottom<=narrowLayout.viewport,'menu na posição aprovada e dentro da janela');
    await checkLayout();
    await confirm('lensOutputLanguage','pt-BR');
    const colorControl=await pointFor(panel+' [data-quick-color="hudStructureColor"]');
    await clickPoint(colorControl);
    const pickerBounds=await hud(`(()=>{const pop=h.querySelector('#ext-hud-color-popover').getBoundingClientRect(),control=h.querySelector('${panel} [data-quick-color="hudStructureColor"]').getBoundingClientRect();return{pop:{left:pop.left,top:pop.top,right:pop.right,bottom:pop.bottom},control:{left:control.left,right:control.right},width:innerWidth,height:innerHeight}})()`);
    assert.ok(pickerBounds.pop.left>=0&&pickerBounds.pop.top>=0&&pickerBounds.pop.right<=pickerBounds.width&&pickerBounds.pop.bottom<=pickerBounds.height,'popover de cor fica inteiramente dentro da viewport estreita: '+JSON.stringify(pickerBounds));
    assert.ok(pickerBounds.pop.right<=pickerBounds.control.left+1,'popover prefere abrir à esquerda do controle quando cabe: '+JSON.stringify(pickerBounds));
    assert.deepEqual(await hud(`(()=>{const panel=h.querySelector('${panel}');return{gap:getComputedStyle(panel).gap,padding:getComputedStyle(panel).padding,cardPadding:[...panel.querySelectorAll('.fm-global-card')].map(card=>getComputedStyle(card).padding)}})()`),{gap:'3px',padding:'1px',cardPadding:['3px 5px','3px 5px','3px 5px','3px 5px','3px 5px']},'cards mantêm compactação no viewport estreito');
    await screenshot('seletor-cor-viewport-320');
    await key('Escape',27);
    assert.equal(await hud('h.querySelector("#ext-hud-color-popover").hidden'),true,'Escape fecha o seletor customizado');
    const lens=await hud('h.querySelector('+JSON.stringify(choice('lensOutputLanguage')+' .ext-quick-value')+').title');
    assert.equal(lens,'Tradução para português brasileiro');
    await screenshot('seletores-horizontais-320');
    assert.equal(await hud('(()=>{const menu=h.querySelector("#ext-hud-quick-settings"),fits=menu.scrollHeight<=menu.clientHeight;return fits||getComputedStyle(menu).overflowY==="auto"})()'),true,'as configurações cabem ou rolam dentro da janela compacta');
    await call('Emulation.clearDeviceMetricsOverride',{},page.session);
    await content('document.querySelector("textarea").focus();fixtureStt.startLiveRecording("narrator")');
    const id=await waitFor('captura iniciada',()=>content('fixtureStt.liveJobId'));
    await waitFor('SMART no WebSocket do primeiro bloco',async()=>await evaluate(await offscreen(),'fixtureSttSetups.some(setup=>setup.model==="models/gemini-3.5-transcribe-live"&&setup.inputAudioTranscription.mode==="SMART")'));
    await waitFor('ditado ativo para medir rolagem',()=>content('fixtureStt.isRecording===true'));
    for(let index=0;index<3;index++){const created=await send('HUD_GLOBAL_CREATE',{});assert.equal(created?.success,true,'tarefa de teste adicionada ao gerenciador');}
    const railGeometry=()=>hud(`(()=>{const r=h.querySelector('#ext-drag-handle').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const stableRail=await railGeometry();
    const dock=()=>hud(`(()=>{const rect=selector=>{const r=h.querySelector(selector).getBoundingClientRect();return {top:r.top,bottom:r.bottom,right:r.right,left:r.left}};return {rail:rect('#ext-drag-handle'),manager:rect('.ext-hud-panel'),quick:rect('#ext-hud-quick-settings')}})()`);
    const near=(a,b)=>Math.abs(a-b)<1;
    await send('HUD_GLOBAL_UI_SET',{visible:true,minimized:false});
    if(!await opened())await toggle();
    await waitFor('painéis separados e alinhados pela barra',async()=>{
        const {rail,manager,quick}=await dock();
        return near(manager.top,rail.top)&&near(quick.bottom,rail.bottom)&&manager.bottom<=quick.top;
    });
    assert.deepEqual(await railGeometry(),stableRail);
    await toggle();
    await waitFor('gerenciador volta à base da barra',async()=>{const {rail,manager}=await dock();return near(manager.bottom,rail.bottom);});
    assert.deepEqual(await railGeometry(),stableRail);
    await toggle();

    for(const minimized of [false,true,false,true]){
        await send('HUD_GLOBAL_UI_SET',{visible:true,minimized});
        await waitFor('barra fixa ao '+(minimized?'recolher':'abrir')+' o gerenciador',async()=>JSON.stringify(await railGeometry())===JSON.stringify(stableRail));
        assert.deepEqual(await railGeometry(),stableRail,'abrir/fechar tarefas mantém barra em coordenadas idênticas');
        if(!minimized){
            const manager=await hud(`(()=>{const r=h.querySelector('.ext-hud-panel').getBoundingClientRect(),rail=h.querySelector('#ext-drag-handle').getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,railLeft:rail.left}})()`);
            assert.ok(manager.right<=manager.railLeft+1,'gerenciador abre à esquerda da barra: '+JSON.stringify(manager));
            assert.ok(manager.left>=0&&manager.top>=0&&manager.right<=manager.width&&manager.bottom<=manager.height,'gerenciador adapta sua geometria à viewport: '+JSON.stringify(manager));
        }
    }
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:480,deviceScaleFactor:1,mobile:false},page.session);
    await content('fixtureHudController.moveHud(6,-100)');
    const edgeRail=await railGeometry();
    await send('HUD_GLOBAL_UI_SET',{visible:true,minimized:false});
    await waitFor('gerenciador adaptado com a barra próxima à borda',async()=>JSON.stringify(await railGeometry())===JSON.stringify(edgeRail));
    const edgeManager=await hud(`(()=>{const r=h.querySelector('.ext-hud-panel').getBoundingClientRect(),rail=h.querySelector('#ext-drag-handle').getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,railLeft:rail.left}})()`);
    assert.ok(edgeManager.right<=edgeManager.railLeft+1&&edgeManager.left>=0&&edgeManager.top>=0&&edgeManager.right<=edgeManager.width&&edgeManager.bottom<=edgeManager.height,'gerenciador permanece à esquerda e dentro do viewport estreito: '+JSON.stringify(edgeManager));
    assert.deepEqual(await railGeometry(),edgeRail,'abrir gerenciador próximo à borda não desloca a barra');
    await send('HUD_GLOBAL_UI_SET',{visible:true,minimized:true});
    assert.deepEqual(await railGeometry(),edgeRail,'fechar gerenciador próximo à borda não desloca a barra');
    await call('Emulation.clearDeviceMetricsOverride',{},page.session);
    await waitFor('viewport restaurada para os controles de velocidade',()=>hud('innerWidth>320'));
    if(!await opened())await toggle();
    await content('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const speeds=[['0.5',4],['0.7',8],['1',20],['1.25',40],['1.5',72]],observed=[];
    const pixelRate=()=>content(`new Promise(resolve=>{const badge=fixtureHudController.badgeElement,values=[];let previousY=null,previousTime=null,ended=false;
        const refresh=setInterval(()=>fixtureHudController.renderRailStatus(badge.dataset.label||badge.textContent,'recording'),80);
        const read=()=>{const track=badge.querySelector('.ext-hud-status-track'),raw=track?getComputedStyle(track).transform:'none';let y=0;if(raw.startsWith('matrix3d('))y=Number(raw.slice(9,-1).split(',')[13]);else if(raw.startsWith('matrix('))y=Number(raw.slice(7,-1).split(',')[5]);
            const now=performance.now();if(previousTime!==null&&now-previousTime>=8)values.push(Math.abs(y-previousY)*1000/(now-previousTime));previousY=y;previousTime=now;
            if(now-(values.start||now)>850&&!ended){ended=true;clearInterval(refresh);values.sort((a,b)=>a-b);resolve(values[Math.floor(values.length/2)]||0);return;}if(values.start===undefined)values.start=now;requestAnimationFrame(read);};requestAnimationFrame(read);
    })`);
    for(const [speed,expected] of speeds){
        if(!await value('hudScrollSpeed',speed)){
            const levels=speeds.map(([level])=>level),current=await hud('h.querySelector('+JSON.stringify(choice('hudScrollSpeed'))+').dataset.value');
            const currentIndex=levels.indexOf(current),nextIndex=levels.indexOf(speed);
            const direction=nextIndex>currentIndex?1:-1;
            await hud('h.querySelector('+JSON.stringify(arrow('hudScrollSpeed',direction))+').focus({preventScroll:true})');
            await key(direction>0?'ArrowRight':'ArrowLeft',direction>0?39:37);
            try{await confirm('hudScrollSpeed',speed);}catch(error){
                error.message+=' '+JSON.stringify({current,speed,open:await opened(),saved:await evaluate(worker,'chrome.storage.local.get("hudScrollSpeed")'),focus:await hud('h.activeElement?.outerHTML.slice(0,200)'),control:await hud('h.querySelector("[data-quick-setting=hudScrollSpeed]").dataset.value')});
                throw error;
            }
        }
        await waitFor('rolagem ativa no nível '+speed,()=>content('fixtureHudController.badgeElement.dataset.scroll==="true"'));
        const conveyor=await content(`(()=>{const badge=fixtureHudController.badgeElement,track=badge.querySelector('.ext-hud-status-track'),style=track&&getComputedStyle(track),a=track?.children[0],b=track?.children[1];return{copies:track?.children.length,matching:a?.textContent===b?.textContent,cycle:Math.round(a?.getBoundingClientRect().height+parseFloat(style?.gap||0)),distance:Math.round(parseFloat(getComputedStyle(badge).getPropertyValue('--fm-scroll-distance'))),iteration:style?.animationIterationCount,direction:style?.animationDirection,timing:style?.animationTimingFunction}})()`);
        assert.equal(conveyor.copies,2,'duas cópias sincronizadas');
        assert.equal(conveyor.matching,true,'cópias de status são iguais');
        assert.equal(conveyor.iteration,'infinite');assert.equal(conveyor.direction,'normal');assert.equal(conveyor.timing,'linear');
        assert.ok(conveyor.cycle>0&&Math.abs(conveyor.cycle-conveyor.distance)<=1,'a animação move exatamente um ciclo de texto: '+JSON.stringify(conveyor));
        const measured=await pixelRate();observed.push(measured);
        assert.ok(measured>expected*.45&&measured<expected*1.8,'velocidade renderizada '+speed+': '+measured+' px/s, esperado ~'+expected);
    }
    assert.ok(observed.at(-1)>observed[0]*4,'Muito rápida precisa percorrer claramente mais pixels por segundo: '+JSON.stringify(observed));
    const wrap=await content(`new Promise(resolve=>{const badge=fixtureHudController.badgeElement,track=badge.querySelector('.ext-hud-status-track'),animation=track?.getAnimations()[0];if(!animation){resolve({missing:true});return;}const duration=animation.effect.getTiming().duration;animation.currentTime=duration-30;const near=track.children[1].getBoundingClientRect().top-badge.getBoundingClientRect().top;setTimeout(()=>{const after=track.children[0].getBoundingClientRect().top-badge.getBoundingClientRect().top;resolve({near,after,duration});},70);})`);
    assert.ok(!wrap.missing&&Math.abs(wrap.near)<5&&Math.abs(wrap.after)<9,'na volta, a cópia seguinte entra pela borda inferior sem tela vazia ou retorno: '+JSON.stringify(wrap));
    await screenshot('esteira-status-rapida');
    await content('fixtureStt.stopLiveRecording()');
    await waitFor('microfone liberado após enviar SMART',()=>content('!fixtureStt.liveCapture&&!fixtureStt.isRecording'));
    assert.ok(await job(id));
    await call('Page.reload',{ignoreCache:true},page.session);
    const reloadedHud=()=>evaluate(page.session,`(()=>{const h=document.querySelector('#ext-tts-stt-host')?.shadowRoot,card=h?.querySelector('.ext-hud-card');return card&&{structure:card.dataset.transparency,elements:card.dataset.contentTransparency,structureColor:card.dataset.structureColor,elementColor:card.dataset.elementColor}})()`);
    await waitFor('preferências de transparência e cor reaplicadas após recarregar a página',async()=>{const saved=await reloadedHud();return saved?.structure==='35'&&saved?.elements==='70'&&saved?.structureColor==='#e04a7a'&&saved?.elementColor==='#3478d4';});
    await waitFor('posições calculadas da rolagem por nível',async()=>observed.length===5);
    console.log('PASS quatro grupos rápidos, duas linhas STT alinhadas e cinco seletores independentes nos dois sentidos, com persistência');
    console.log('PASS transparências e cores persistem ao reabrir/recarregar; barra fica fixa e rolagem ativa mediu '+observed.map(v=>v.toFixed(1)).join(', ')+' px/s');
    console.log('PASS bordas em movimento sem redimensionar, movimento reduzido e SMART no WebSocket com captura Chrome');
    console.log('Evidências: '+out);
};
