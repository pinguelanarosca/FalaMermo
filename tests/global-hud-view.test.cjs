const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const GlobalHud=require('../global-hud.js');

function dom(){
  const doc={activeElement:null,defaultView:{navigator:{}}};
  class Element{
    constructor(tag){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];this.dataset={};this.attributes={};this.textContent='';this.hidden=false;this.disabled=false;this.value='';this.classList={
      add:(...names)=>{this.className=[...new Set([...String(this.className||'').split(/\s+/).filter(Boolean),...names])].join(' ');},
      toggle:(name,visible)=>{if(visible)this.classList.add(name);else this.className=String(this.className||'').split(/\s+/).filter(value=>value!==name).join(' ');}
    };}
    get firstChild(){return this.children[0]||null;}
    append(...nodes){for(const node of nodes){if(node.parentNode)node.remove();this.children.push(node);node.parentNode=this;}}
    replaceChildren(...nodes){for(const child of this.children)child.parentNode=null;this.children=[];this.append(...nodes);}
    querySelector(selector){return selector.startsWith('#')?all(this).slice(1).find(node=>node.id===selector.slice(1))||null:null;}
    setAttribute(name,value){this.attributes[name]=value;}
    getAttribute(name){return this.attributes[name]??null;}
    insertBefore(node,before){if(node===before)return;if(node.parentNode)node.remove();const index=this.children.indexOf(before);this.children.splice(index<0?this.children.length:index,0,node);node.parentNode=this;}
    focus(){doc.activeElement=this;}
    click(){return this.onclick?.();}
    remove(){if(this.parentNode){this.parentNode.children=this.parentNode.children.filter(node=>node!==this);this.parentNode=null;}}
  }
  doc.createElement=tag=>new Element(tag);
  const container=new Element('div');
  function all(node=container){return[node,...node.children.flatMap(child=>all(child))];}
  return{doc,container,all,find:predicate=>all().find(predicate),card:id=>all().find(node=>node.dataset.jobId===id),button:(id,action)=>all(all().find(node=>node.dataset.jobId===id)).find(node=>node.dataset.action===action)};
}
function state(revision=1){return{revision,visible:true,minimized:false,activeTaskId:'tts-one',jobs:[
  {jobId:'tts-one',type:'TTS',origin:{tabId:4,frameId:0},status:'playing',text:'Texto público da narração.',progress:{currentTime:2,duration:20},controls:{stop:true,pause:true,volume:true,playbackRate:true,copy:true}},
  {jobId:'stt-two',type:'STT',origin:{tabId:9,frameId:2},status:'recording',text:'Segmento confirmado.',partialText:'Palavra provisória',controls:{stop:true,copy:true}},
  {jobId:'tts-three',type:'TTS',origin:{tabId:12,frameId:0},status:'paused',text:'Outra narração.',controls:{stop:true,resume:true,copy:true}},
]};}
function fixture({initial=state(),clipboard={writeText:async()=>{}},send,jobId,embedded=false,taskOverlay=false}={}){
  const d=dom(),requests=[];const transport=async message=>{requests.push(message);return send?send(message):{success:true,state:initial};};
  const view=GlobalHud.mount(d.container,{send:transport,clipboard,jobId,embedded,taskOverlay,panel:taskOverlay});return{...d,view,requests};
}

test('HUD limita a quatro cards, prioriza tarefa ativa antiga e mantém lista completa nas Opções',async()=>{
 const initial={revision:1,visible:true,hudTaskId:'job-1',activeTaskId:'job-7',jobs:Array.from({length:7},(_,i)=>({jobId:'job-'+(i+1),type:'TTS',createdAt:i+1,status:i===0?'playing':'completed',collapsed:i!==0,text:'Texto '+i,controls:{copy:true}}))};
 const e=fixture({initial});await e.view.ready;
 const ids=()=>e.find(n=>n.className==='fm-global-jobs').children.filter(n=>!n.hidden).map(n=>n.dataset.jobId);
 assert.deepEqual(ids(),['job-1','job-7','job-6','job-5']);assert.equal(e.card('job-1').dataset.active,'true');assert.equal(e.card('job-1').dataset.collapsed,'false');assert.ok(['job-7','job-6','job-5'].every(id=>e.card(id).dataset.collapsed==='true'));
 e.view.update({...initial,revision:2,hudTaskId:null,jobs:initial.jobs.map(j=>({...j,status:'completed',collapsed:true}))});assert.deepEqual(ids(),['job-7','job-6','job-5','job-4']);
 const d=dom(),options=GlobalHud.mount(d.container,{surface:'options',panel:true,send:async()=>({success:true,state:initial})});await options.ready;assert.equal(d.all().filter(n=>n.dataset.jobId).length,7);assert.equal(initial.jobs.length,7);options.destroy();e.view.destroy();
});

test('card manual fora do limite fica oculto e preserva edição não salva',async()=>{
 const initial={revision:1,visible:true,jobs:[{jobId:'draft',type:'TTS',manual:true,status:'ready',createdAt:1,text:'Original.',collapsed:false,controls:{edit:true}}]},e=fixture({initial,send:async m=>m.type==='HUD_GLOBAL_GET'?{success:true,state:initial}:{success:false,error:'Falha ao salvar.'}});await e.view.ready;
 const editor=e.find(n=>n.tagName==='TEXTAREA');editor.value='Edição pendente.';await editor.oninput();
 const jobs=[...initial.jobs,...Array.from({length:5},(_,i)=>({jobId:'new-'+i,type:'TTS',status:'completed',collapsed:true,createdAt:2+i,text:'Resultado.'}))];e.view.update({...initial,revision:2,jobs});
 assert.equal(e.all().filter(n=>n.dataset.jobId&&!n.hidden).length,4);assert.equal(e.card('draft').hidden,true);assert.equal(editor.value,'Edição pendente.');
 e.view.update({...initial,revision:3});assert.equal(e.card('draft').hidden,false);assert.equal(editor.value,'Edição pendente.');
});

test('HUD recupera todos os jobs sem iniciar sessões, usa cartões independentes e comandos isolados',async()=>{
  let current=state();const e=fixture({send:async message=>{
    if(message.type==='HUD_GLOBAL_COMMAND'){current={...current,revision:current.revision+1,jobs:current.jobs.map(job=>job.jobId===message.payload.jobId?{...job,status:'cancelled',controls:{copy:true,remove:true}}:job)};}
    return{success:true,state:current};
  }});await e.view.ready;
  assert.deepEqual(e.requests.map(m=>m.type),['HUD_GLOBAL_GET']);assert.equal(e.all().filter(n=>n.dataset.jobId).length,3);
  const tts=e.card('tts-one'),third=e.card('tts-three');await e.button('stt-two','stop').onclick();
  assert.equal(e.requests[1].type,'HUD_GLOBAL_COMMAND');assert.deepEqual(e.requests[1].payload,{jobId:'stt-two',action:'stop'});
  assert.equal(e.card('tts-one'),tts);assert.equal(e.card('tts-three'),third);assert.equal(e.button('tts-one','pause'),undefined);assert.equal(e.button('tts-three','resume'),undefined);assert.equal(e.find(n=>n.dataset.action==='toggle').textContent,'⏸');assert.equal(e.button('stt-two','stop').disabled,true);
});

test('duas representações recebem o mesmo estado sem inserir texto na aba visualizadora',async()=>{
  let current=state();const a=fixture({initial:current}),b=fixture({initial:current});await Promise.all([a.view.ready,b.view.ready]);
  current={...current,revision:2,jobs:current.jobs.map(job=>job.jobId==='stt-two'?{...job,status:'completed',text:'Transcrição final.',partialText:'',controls:{copy:true,remove:true}}:job)};
  a.view.update(current);b.view.update(current);
  assert.equal(a.all(a.card('stt-two')).find(n=>n.className==='fm-global-text').textContent,'Transcrição final.');assert.equal(b.all(b.card('stt-two')).find(n=>n.className==='fm-global-text').textContent,'Transcrição final.');
  assert.equal(a.requests.length,1);assert.equal(b.requests.length,1);
  const commands=fs.readFileSync(require.resolve('../global-hud.js'),'utf8');assert.doesNotMatch(commands,/injectTranscribedText|STT_LIVE_START|TTS_LIVE_START/);assert.deepEqual([...commands.matchAll(/execCommand\(([^)]*)\)/g)].map(m=>m[1]),["'copy'"],'renderização não injeta texto: o único comando de compatibilidade é cópia explícita');
});

test('revisões antigas e duplicadas não apagam progresso nem texto; GET tardio não vence broadcast',async()=>{
  let resolve;const initial=new Promise(r=>resolve=r);const e=fixture({send:()=>initial});
  e.view.update({...state(9),jobs:[{jobId:'new',type:'STT',status:'completed',text:'Recebido agora.',controls:{copy:true}}]});
  resolve({success:true,state:state(1)});await e.view.ready;
  assert.equal(e.card('tts-one'),undefined);assert.ok(e.card('new'));assert.equal(e.view.update(state(9)),false);assert.equal(e.view.update(state(8)),false);assert.ok(e.card('new'));
});

test('cópia exige clique, copia somente texto e mantém provisório explicitamente rotulado',async()=>{
  const copied=[],e=fixture({jobId:'tts-one',clipboard:{writeText:async value=>copied.push(value)}}),s=fixture({jobId:'stt-two',clipboard:{writeText:async value=>copied.push(value)}});await s.view.ready;await e.view.ready;
  assert.deepEqual(copied,[]);await e.button('tts-one','copy').onclick();await s.button('stt-two','copy').onclick();
  assert.deepEqual(copied,['Texto público da narração.','Segmento confirmado. Palavra provisória']);assert.ok(s.all(s.card('stt-two')).some(node=>node.textContent==='Transcrição provisória'));
  assert.ok(s.all(s.card('stt-two')).some(node=>node.textContent==='Texto copiado.'));
  assert.ok(e.all().find(node=>node.tagName==='STYLE').textContent.includes('user-select:text!important'));
  assert.ok(e.all().every(node=>!node.onpointerdown&&!node.onmousedown));
});

test('falha de clipboard preserva texto e orienta seleção; parcial sozinho continua recuperável',async()=>{
  const initial={...state(),jobs:[{jobId:'partial',type:'STT',status:'error',text:'',partialText:'Só o resultado realmente recebido.',incomplete:true,originAvailable:false,controls:{copy:true,remove:true}}]},e=fixture({initial,jobId:'partial',clipboard:{writeText:async()=>{throw Error('negado');}}});await e.view.ready;
  await assert.doesNotReject(e.button('partial','copy').onclick());assert.equal(e.button('partial','copy').disabled,false);
  assert.ok(e.all().some(node=>node.textContent.includes('Selecione o texto e use Ctrl+C')));assert.ok(e.all().some(node=>node.textContent==='Só o resultado realmente recebido.'));assert.ok(e.all().some(node=>node.textContent.includes('nenhum texto será inserido nesta aba')));
  assert.equal(e.button('partial','copyPartial'),undefined);
});

test('minimização esconde o corpo; painel continua acessível e cópia fica só na janela',async()=>{
  let current=state();const e=fixture({send:async message=>{if(message.type==='HUD_GLOBAL_UI_SET')current={...current,...message.payload,...(message.payload.toggleVisible?{visible:!current.visible}:{}),revision:current.revision+1};return{success:true,state:current};}});await e.view.ready;
  await e.find(node=>node.textContent==='Minimizar').onclick();const root=e.find(node=>node.className==='fm-global-hud');
  assert.equal(root.dataset.minimized,'true');assert.equal(e.button('stt-two','stop').hidden,false);assert.equal(e.button('tts-one','copy'),undefined);assert.equal(root.hidden,false);
  await e.find(node=>node.textContent==='Ocultar HUD').onclick();assert.equal(root.hidden,true);assert.deepEqual(e.requests.at(-1).payload,{toggleVisible:true});
  const d=dom(),panel=GlobalHud.mount(d.container,{panel:true,send:async()=>({success:true,state:current})});await panel.ready;assert.equal(d.find(node=>node.className==='fm-global-hud').hidden,false);assert.equal(d.button('stt-two','stop').hidden,false);
});

test('atualizações preservam DOM selecionável, removem só job indicado e controles TTS não cruzam tarefas',async()=>{
  let current=state();const e=fixture({send:async message=>{if(message.type==='HUD_GLOBAL_COMMAND')current={...current,revision:current.revision+1};return{success:true,state:current};}});await e.view.ready;
  const first=e.card('tts-one'),body=e.all(first).find(n=>n.className==='fm-global-text'),volume=e.find(n=>n.dataset.control==='volume');volume.value='.35';await volume.oninput();assert.equal(e.requests.at(-1).type,'HUD_GLOBAL_SET');assert.deepEqual(e.requests.at(-1).payload,{volume:.35});
  current={...current,revision:3,jobs:current.jobs.map(job=>({...job,progress:{forwardedChunks:90,pendingChunks:2}}))};e.view.update(current);assert.equal(e.card('tts-one'),first);assert.equal(e.all(e.card('tts-one')).find(n=>n.className==='fm-global-text'),body);assert.equal(body.textContent,'Texto público da narração.');
  e.view.update({...current,revision:4,jobs:current.jobs.filter(job=>job.jobId!=='stt-two')});assert.equal(e.card('stt-two'),undefined);assert.equal(e.card('tts-one'),first);assert.ok(e.card('tts-three'));
});

test('comando recusado não produz rejeição perdida nem altera outros cartões; destroy tolera resposta tardia',async()=>{
  const e=fixture({send:async message=>message.type==='HUD_GLOBAL_GET'?{success:true,state:state()}:{success:false,error:'negado'}});await e.view.ready;
  await assert.doesNotReject(e.button('stt-two','stop').onclick());assert.equal(e.button('stt-two','stop').disabled,false);assert.ok(e.card('tts-one'));assert.ok(e.all().some(node=>node.textContent.includes('Não foi possível aplicar o comando')));
  let resolve;const deferred=new Promise(r=>resolve=r),late=fixture({send:()=>deferred});late.view.destroy();resolve({success:true,state:state()});await late.view.ready;assert.equal(late.container.children.length,0);assert.equal(late.view.update(state(20)),false);
});

test('Popup compõe os controles em módulo próprio sobre o renderer compartilhado',()=>{
  const html=fs.readFileSync(require.resolve('../popup.html'),'utf8'),source=fs.readFileSync(require.resolve('../popup.js'),'utf8');
  const hud=fs.readFileSync(require.resolve('../global-hud.js'),'utf8'),controls=fs.readFileSync(require.resolve('../popup-controls.js'),'utf8');
  assert.match(html,/id="globalTasks"/);
  assert.ok(html.indexOf('src="global-hud.js"')<html.indexOf('src="popup-controls.js"'));
  assert.ok(html.indexOf('src="popup-controls.js"')<html.indexOf('src="popup.js"'));
  assert.match(source,/PopupControls\.mount\(/);
  assert.match(controls,/GlobalHud\.mount\([\s\S]+surface: 'popup'/);
  assert.match(hud,/HUD_GLOBAL_UI_SET/);
  assert.doesNotMatch(hud,/popupTools|PopupControls/);
  assert.doesNotMatch(source+controls,/CMD_READ_SELECTION|CMD_START_DICTATION|chrome\.tabs|chrome\.scripting|TOGGLE_HUD/);
  assert.doesNotMatch(html,/id="read"|id="dictate"/);
});

test('callback de estado sincroniza wrapper sem GET duplicado ou recursão em mesma revisão',async()=>{
  const d=dom();let seen=[],view;
  view=GlobalHud.mount(d.container,{send:async()=>({success:true,state:state(3)}),onState:s=>{seen.push(s.revision);view?.update(s);}});
  await view.ready;assert.deepEqual(seen,[3]);assert.equal(view.update(state(3)),false);assert.deepEqual(seen,[3]);
  assert.equal(view.update(state(4)),true);assert.deepEqual(seen,[3,4]);
});

test('volume e velocidade refletem o snapshot normalizado do registro global',async()=>{
  const initial=state();initial.playback={volume:.6};initial.jobs[0].progress={volume:.35,playbackRate:1.4};const e=fixture({initial});await e.view.ready;
  assert.equal(e.find(n=>n.dataset.control==='volume').value,'0.6');assert.equal(e.find(n=>n.dataset.control==='playbackRate').value,'1.4');
});
test('falha e limites de armazenamento são visíveis sem ocultar o texto recuperável',async()=>{
  const initial={...state(),jobs:[{jobId:'failed',type:'STT',origin:{tabId:0},status:'error',text:'Texto recuperável.',error:'Envio sem confirmação.',historyStatus:'failed',capacityWarning:true,controls:{copy:true}}]},e=fixture({initial});await e.view.ready;
  assert.ok(e.all().some(n=>n.textContent==='Origem: painel da extensão'));const note=e.all().find(n=>n.className==='fm-global-note').textContent;assert.match(note,/Envio sem confirmação/);assert.match(note,/Não foi possível salvar o histórico/);assert.match(note,/ultrapassou o orçamento/);assert.equal(e.button('failed','copy'),undefined);
});

test('player global usa comando único independente da seleção e nunca inicia concluídos',async()=>{
 let current={...state(),activeTaskId:'stt-two'};
 const e=fixture({send:async message=>{if(message.type==='HUD_GLOBAL_TOGGLE'){const playing=current.jobs.some(j=>j.status==='playing');current={...current,revision:current.revision+1,playback:{paused:playing},jobs:current.jobs.map(j=>j.type==='TTS'?{...j,status:playing?'paused':'completed'}:j)};}return{success:true,state:current};}});await e.view.ready;
 const toggle=e.find(n=>n.dataset.action==='toggle');assert.equal(toggle.textContent,'⏸');await toggle.onclick();assert.equal(e.requests.at(-1).type,'HUD_GLOBAL_TOGGLE');assert.deepEqual(e.requests.at(-1).payload,{action:'pause'});assert.equal(toggle.textContent,'▶');await toggle.onclick();assert.equal(toggle.disabled,false);
 assert.equal(e.all().filter(n=>n.dataset.action==='toggle').length,1);assert.ok(!e.requests.some(m=>m.payload?.action==='play'));
});

test('tarefa manual edita, cola, sincroniza, expande/recolhe e inicia no motor existente',async()=>{
 const r=require('../global-jobs.js').create();let count=0;const d=dom(),requests=[];
 const view=GlobalHud.mount(d.container,{panel:true,send:async message=>{requests.push(message);if(message.type==='HUD_GLOBAL_CREATE')return{success:true,state:await r.draft({jobId:'manual-'+(++count),agentId:'custom',origin:{}})};const p=message.payload||{};if(message.type==='HUD_GLOBAL_COMMAND'){if(p.action==='edit')await r.edit(p);if(p.action==='collapse')await r.collapse(p);if(p.action==='play'){await r.preparePlayback({jobId:p.jobId,requestId:'play-1'});await r.event({jobId:p.jobId,requestId:'play-1',event:'play',eventSeq:1});}}return{success:true,state:await r.get()};}});await view.ready;
 await d.find(n=>n.dataset.action==='create').onclick();const editor=d.find(n=>n.tagName==='TEXTAREA');assert.equal(editor.disabled,false);editor.value='Texto digitado.';await editor.oninput();await editor.onchange();editor.value+='\nTexto colado com <tag> e símbolos.';await editor.oninput();assert.equal((await r.get()).jobs[0].text,editor.value);
 await d.button('manual-1','collapse').onclick();assert.equal(d.all(d.card('manual-1')).find(n=>n.className==='fm-global-detail').hidden,true);await d.button('manual-1','collapse').onclick();assert.equal(d.all(d.card('manual-1')).find(n=>n.className==='fm-global-detail').hidden,false);
 assert.equal(d.find(n=>n.dataset.action==='toggle').disabled,false);await d.button('manual-1','playPause').onclick();assert.equal((await r.get()).jobs[0].status,'playing');assert.equal(editor.disabled,true);assert.equal((await r.get()).jobs[0].agentId,'custom');assert.ok(!requests.some(m=>/CMD_|STT_LIVE|LENS/.test(m.type)));assert.equal(d.all().filter(n=>n.dataset.control==='volume').length,1);view.destroy();
});

test('edição rejeitada preserva rascunho local e não inicia áudio com texto divergente',async()=>{
 const initial={revision:1,visible:true,activeTaskId:'manual',jobs:[{jobId:'manual',type:'TTS',manual:true,status:'ready',text:'Original.',controls:{edit:true,play:true,remove:true}}]},e=fixture({initial,send:async message=>message.type==='HUD_GLOBAL_GET'?{success:true,state:initial}:{success:false,error:'Texto alterado em outro painel.'}});await e.view.ready;
 const editor=e.find(n=>n.tagName==='TEXTAREA');editor.value='Minha edição.';await editor.oninput();await e.button('manual','playPause').onclick();assert.equal(editor.value,'Minha edição.');assert.ok(e.all().some(n=>n.textContent.includes('Texto alterado em outro painel')));assert.ok(!e.requests.some(m=>m.payload?.action==='play'));
});

test('seek não simula palavras por tempo nem dispara geração/cancelamento oculto',async()=>{
 const e=fixture();await e.view.ready;const count=e.requests.length;assert.equal(e.find(n=>n.dataset.action==='previous').disabled,true);assert.equal(e.find(n=>n.dataset.action==='next').disabled,true);await e.view.seekWords(5);await e.view.seekWords(-3);assert.equal(e.requests.length,count);assert.ok(e.all().some(n=>n.textContent.includes(GlobalHud.SEEK_LIMITATION)));assert.match(e.find(n=>n.dataset.action==='previous').title,/PCM/);
});

test('Play imediatamente após digitar espera save em voo e não envia Pause a rascunho vazio',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),requests=[];let current={revision:1,visible:true,activeTaskId:'manual',jobs:[{jobId:'manual',type:'TTS',manual:true,status:'ready',text:'',controls:{edit:true,play:false,remove:true}}]};
 const e=fixture({send:async message=>{requests.push(message);if(message.payload?.action==='edit'){await gate;current={...current,revision:2,jobs:[{...current.jobs[0],text:message.payload.text,controls:{edit:true,play:true,remove:true}}]};}if(message.payload?.action==='play')current={...current,revision:3,jobs:[{...current.jobs[0],status:'playing',controls:{pause:true,stop:true}}]};return{success:true,state:current};}});await e.view.ready;
 const editor=e.find(n=>n.tagName==='TEXTAREA');editor.value='Texto recém-digitado.';const saving=editor.oninput(),playing=e.button('manual','playPause').onclick();assert.ok(!requests.some(m=>m.payload?.action==='play'));release();await Promise.all([saving,playing]);assert.deepEqual(requests.filter(m=>m.type==='HUD_GLOBAL_COMMAND').map(m=>m.payload.action),['edit','play']);assert.equal(e.find(n=>n.dataset.action==='toggle').textContent,'⏸');
});

test('cartão recolhido preserva transporte individual e cabeçalho; ordem segue createdAt em quatro views',async()=>{
 const initial={...state(),jobs:state().jobs.map((j,i)=>({...j,createdAt:i+1,collapsed:true}))},views=Array.from({length:4},()=>fixture({initial}));await Promise.all(views.map(e=>e.view.ready));
 for(const e of views){const card=e.card('tts-one');for(const child of card.children.slice(1))assert.equal(child.hidden,!String(child.className).includes('fm-global-task-transport'));assert.deepEqual(card.children[0].children.find(n=>n.className==='fm-global-card-tools').children.map(n=>n.dataset.action),['collapse','maximize','remove']);assert.equal(e.button('tts-one','copy'),undefined);assert.deepEqual(e.find(n=>n.className==='fm-global-jobs').children.map(n=>n.dataset.jobId),['tts-three','stt-two','tts-one']);}
 const next={...initial,revision:2,jobs:initial.jobs.map(j=>({...j,updatedAt:100,progress:{currentTime:1}}))};views.forEach(e=>e.view.update(next));assert.ok(views.every(e=>e.find(n=>n.className==='fm-global-jobs').children[0].dataset.jobId==='tts-three'));
});
test('janela usa mesmo job e cópia STT editável separada; conflito preserva buffer local',async()=>{
 const initial={...state(),jobs:[{jobId:'s',type:'STT',status:'completed',text:'Original <img onerror=alert(1)>',workingText:'Cópia.',controls:{edit:true}}]},e=fixture({initial,jobId:'s',send:async m=>m.type==='HUD_GLOBAL_GET'?{success:true,state:initial}:{success:false,error:'Texto alterado em outro painel.'}});await e.view.ready;
 assert.equal(e.all(e.card('s')).find(n=>n.className==='fm-global-text').textContent,initial.jobs[0].text);assert.equal(e.button('s','playPause').hidden,false);const editor=e.find(n=>n.tagName==='TEXTAREA');assert.equal(editor.value,'Cópia.');editor.value='Pendente.';await editor.oninput();e.view.update({...initial,revision:3,jobs:[{...initial.jobs[0],workingText:'Outro painel.'}]});assert.equal(editor.value,'Pendente.');assert.ok(e.all().some(n=>n.textContent.includes('outro painel')));assert.equal(e.button('s','copy').hidden,false);
});
test('setas enfileiram todos os cliques de 5 segundos, sem geração nem stop',async()=>{
 const initial=state();initial.jobs[0].controls.seek=true;initial.jobs[0].progress.availableEnd=30;const e=fixture({initial});await e.view.ready;await Promise.all([e.view.seekWords(1),e.view.seekWords(1),e.view.seekWords(-1)]);assert.deepEqual(e.requests.filter(m=>m.type==='HUD_GLOBAL_COMMAND').map(m=>m.payload),[{jobId:'tts-one',action:'seek',deltaSeconds:5},{jobId:'tts-one',action:'seek',deltaSeconds:5},{jobId:'tts-one',action:'seek',deltaSeconds:-5}]);
});
test('cada cartão TTS e janela contém transporte próprio, sem aumentar cabeçalho ou controlar STT',async()=>{
 const initial=state();initial.jobs[0].controls.seek=true;initial.jobs[0].progress={currentTime:12,duration:40,availableStart:0,availableEnd:40};
 for(const jobId of [undefined,'tts-one']){const e=fixture({initial,jobId});await e.view.ready;const actions=e.all(e.card('tts-one')).filter(n=>['previous','playPause','next','stop'].includes(n.dataset.action));assert.deepEqual(actions.map(n=>n.textContent),['⏪','⏸','⏩','■']);assert.ok(actions.every(n=>n.parentNode.className.includes('fm-global-task-transport')));await Promise.all([e.button('tts-one','previous').onclick(),e.button('tts-one','next').onclick()]);assert.deepEqual(e.requests.filter(m=>m.type==='HUD_GLOBAL_COMMAND').map(m=>m.payload),[{jobId:'tts-one',action:'seek',deltaSeconds:-5},{jobId:'tts-one',action:'seek',deltaSeconds:5}]);}
 const e=fixture({initial});await e.view.ready;assert.ok(['previous','playPause','next'].every(action=>e.button('stt-two',action).hidden));assert.deepEqual(e.find(n=>n.className==='fm-global-player-buttons').children.slice(0,3).map(n=>n.textContent),['⏪','⏸','⏩']);
});
test('toggle individual espera ACK, não altera ícone otimista nem duplica comando em voo',async()=>{
 let release;const e=fixture({send:message=>message.type==='HUD_GLOBAL_COMMAND'?new Promise(r=>release=r):Promise.resolve({success:true,state:state()})});await e.view.ready;const button=e.button('tts-one','playPause'),pending=button.onclick();await new Promise(r=>setImmediate(r));assert.equal(button.textContent,'⏸');assert.equal(button.disabled,true);await button.onclick();assert.equal(e.requests.filter(m=>m.type==='HUD_GLOBAL_COMMAND').length,1);release({success:false,error:'Player não confirmou.'});await pending;assert.equal(button.textContent,'⏸');assert.equal(button.disabled,false);
});
test('transporte não ressintetiza uma reprodução encerrada sem PCM',async()=>{
 for(const status of ['completed','cancelled','error']){
  const initial={...state(),jobs:[{...state().jobs[0],status,controls:{play:true,copy:true}}]},e=fixture({initial});await e.view.ready;
  const toggle=e.button('tts-one','playPause');assert.equal(toggle.disabled,true);assert.match(toggle.title,/não gera áudio novamente/);
  const count=e.requests.length;await toggle.onclick();assert.equal(e.requests.length,count);e.view.destroy();
 }
});
test('barra Glass diferencia Play e Pause sem despachar comandos duplicados',async()=>{
 const d=dom(),mini=d.doc.createElement('div'),pause=d.doc.createElement('button'),requests=[];
 pause.id='ext-btn-pause-all';mini.append(pause);d.container.append(mini);
 let current=state();
 const view=GlobalHud.mount(d.container,{embedded:true,compactControls:mini,send:async message=>{
  requests.push(message);
  if(message.type==='HUD_GLOBAL_TOGGLE')current={...current,revision:current.revision+1,playback:{paused:message.payload.action==='pause'}};
  return{success:true,state:current};
 }});await view.ready;
 const [play,split]=mini.children;
 assert.equal(mini.hidden,false);assert.equal(mini.children.length,3);assert.equal(mini.children[2],pause);
 assert.match(play.innerHTML,/<svg/);assert.equal(split.className,'ext-hud-split-control fm-hud-seek-split');
 assert.deepEqual(split.children.filter(n=>n.dataset.action).map(n=>n.dataset.action),['previous','next']);
 assert.equal(play.disabled,true);await play.onclick();assert.equal(requests.length,1);
 await pause.onclick();assert.equal(pause.disabled,true);assert.equal(play.disabled,false);
 await pause.onclick();await play.onclick();
 assert.deepEqual(requests.filter(m=>m.type==='HUD_GLOBAL_TOGGLE').map(m=>m.payload),[{action:'pause'},{action:'resume'}]);
 view.destroy();
});

test('perda de origem após inserção não cria alerta contraditório; prévia Options não é destino perdido',async()=>{
 const initial={...state(),jobs:[{jobId:'s',type:'STT',status:'completed',text:'Inserido.',originAvailable:false,insertion:{inserted:true},controls:{}},{jobId:'p',type:'STT',status:'completed',text:'Prévia.',origin:{page:'options.html'},insertion:{inserted:false,reason:'OPTIONS_PREVIEW'},controls:{}}]},e=fixture({initial});await e.view.ready;assert.ok(e.all().filter(n=>n.className==='fm-global-note').every(n=>!n.textContent.includes('inser')));
});
test('reconexão por foco/visibility faz GET, rejeita revisão antiga e remove listeners no destroy',async()=>{
 const d=dom(),events={},runtimeListeners=[],removed=[];d.doc.defaultView.addEventListener=(name,fn)=>events[name]=fn;d.doc.defaultView.removeEventListener=(name)=>removed.push(name);d.doc.addEventListener=(name,fn)=>events[name]=fn;d.doc.removeEventListener=name=>removed.push(name);
 const previous=global.chrome;global.chrome={runtime:{onMessage:{addListener:fn=>runtimeListeners.push(fn),removeListener:fn=>removed.push(fn)}}};let count=0;const view=GlobalHud.mount(d.container,{send:async()=>({success:true,state:state(++count)})});try{await view.ready;events.focus();await new Promise(r=>setImmediate(r));assert.equal(count,2);runtimeListeners[0]({type:'HUD_GLOBAL_STATE',state:state(8)});assert.equal(view.update(state(7)),false);events.visibilitychange();await new Promise(r=>setImmediate(r));assert.equal(count,3);view.destroy();assert.ok(removed.includes(runtimeListeners[0]));assert.ok(removed.includes('focus'));}finally{global.chrome=previous;}
});
test('wrapper minimizado oculta corpo inteiro, atualiza badge global e preserva posição',()=>{
 const vm=require('node:vm'),source=fs.readFileSync(require.resolve('../content.js'),'utf8'),context=vm.createContext({console,GlobalHud});vm.runInContext(source.replace('__require("extension/src/content/entrypoint.ts");','globalThis.modules=__modules;'),context);
 const m={exports:{}};context.modules['extension/src/content/ui/hudController.ts'](m,m.exports,()=>({}));const hud=m.exports.hud,body={},badge={dataset:{},querySelector:()=>null},button={setAttribute(){}},style={right:'33px',bottom:'44px'};hud.container={style,classList:{toggle(){}},querySelectorAll:()=>[body],querySelector:selector=>selector==='#ext-badge'?badge:button};hud.badgeElement=badge;
 hud.applyGlobalState({...state(1),minimized:true});assert.equal(body.hidden,true);assert.equal(badge.textContent,'1 gravando · 1 narrando');hud.setStatus('idle','Mensagem local atrasada');assert.equal(badge.textContent,'1 gravando · 1 narrando');
 hud.applyGlobalState({...state(2),minimized:false,jobs:[]});assert.equal(body.hidden,false);assert.equal(badge.textContent,'Pronto');assert.deepEqual(style,{right:'33px',bottom:'44px'});hud.applyGlobalState({...state(1),minimized:true});assert.equal(body.hidden,false);
 const css=fs.readFileSync(require.resolve('../content.css'),'utf8');assert.match(css,/\.ext-hud-body\[hidden\]\{display:none!important\}/);assert.match(source,/ext-hud-body\[hidden\]/);
});
test('renderer não usa polling; contexto invalidado orienta F5 sem reenviar mensagens',async()=>{
 const d=dom();let intervals=0,calls=0;d.doc.defaultView.setInterval=()=>{intervals++;};const view=GlobalHud.mount(d.container,{send:async()=>{calls++;throw Error('Extension context invalidated.');}});await view.ready;assert.equal(intervals,0);assert.ok(d.all().some(n=>n.textContent.includes('(F5)')));await view.refresh();assert.equal(calls,1);view.destroy();
});
test('minimização pertence só ao HUD: popup, opções e janela ignoram esse modo',async()=>{
 const initial={...state(),minimized:true,jobs:state().jobs.map(j=>({...j,collapsed:false}))};for(const surface of ['popup','options','task']){const d=dom(),view=GlobalHud.mount(d.container,{panel:true,surface,...(surface==='task'?{jobId:'tts-one'}:{}),send:async()=>({success:true,state:initial})});await view.ready;const root=d.find(n=>n.className==='fm-global-hud');assert.equal(root.dataset.minimized,'false');assert.equal(d.card('tts-one').children[3].hidden,false);assert.ok(d.find(n=>n.textContent==='Expandir').hidden);view.destroy();}
});
test('erro local anterior ao registro do job fica no indicador até a próxima tentativa',()=>{
 const vm=require('node:vm'),source=fs.readFileSync(require.resolve('../content.js'),'utf8');
 const context=vm.createContext({console,GlobalHud:{},setTimeout:()=>1,clearTimeout(){}});
 vm.runInContext(source.replace('__require("extension/src/content/entrypoint.ts");','globalThis.modules=__modules;'),context);
 const m={exports:{}};context.modules['extension/src/content/ui/hudController.ts'](m,m.exports,()=>({}));const hud=m.exports.hud;
 let revealed=false;hud.container={inert:true,classList:{remove:name=>{revealed=name==='hidden';}}};hud.globalRevision=1;
 hud.show();assert.equal(revealed,true);assert.equal(hud.container.inert,false);
 hud.setStatus('idle','Falha no STT Live');hud.setTextPreview('Permissão do microfone negada.');
 assert.equal(hud.railNotices.get('legacy').text,'Permissão do microfone negada.');
 hud.setStatus('loading','Conectando ditado');assert.equal(hud.railNotices.has('legacy'),false);
});

test('cards TTS/STT têm volume individual; transporte local não envia toggle global',async()=>{
 const initial=state();initial.jobs[1]={...initial.jobs[1],status:'completed',narration:{requestId:'stt-audio',status:'paused',progress:{volume:.25}},controls:{play:true,resume:true,volume:true,stop:true}};const e=fixture({initial});await e.view.ready;
 const slider=e.all(e.card('stt-two')).find(n=>n.dataset.cardControl==='volume');assert.equal(slider.value,'0.25');slider.value='.45';await slider.oninput();assert.deepEqual(e.requests.at(-1).payload,{jobId:'stt-two',requestId:'stt-audio',action:'set',volume:.45});await e.button('stt-two','playPause').onclick();assert.deepEqual(e.requests.at(-1).payload,{jobId:'stt-two',requestId:'stt-audio',action:'resume'});assert.ok(!e.requests.some(m=>m.type==='HUD_GLOBAL_TOGGLE'));
});
test('HUD e popup espelham Play/Pause; fechar as views não manda Pause nem Stop',async()=>{
 let current=state(),views=[];const send=async message=>{if(message.type==='HUD_GLOBAL_TOGGLE'){current={...current,revision:current.revision+1,playback:{paused:message.payload.action==='pause'},jobs:current.jobs.map(j=>j.jobId==='tts-one'?{...j,status:message.payload.action==='pause'?'paused':'playing'}:{...j,status:j.type==='TTS'?'completed':j.status})};views.forEach(v=>v.view.update(current));}return{success:true,state:current};};const hud=fixture({send}),popup=fixture({send});views=[hud,popup];await Promise.all(views.map(e=>e.view.ready));
 await hud.find(n=>n.dataset.action==='toggle').onclick();assert.equal(popup.find(n=>n.dataset.action==='toggle').textContent,'▶');await popup.find(n=>n.dataset.action==='toggle').onclick();assert.equal(hud.find(n=>n.dataset.action==='toggle').textContent,'⏸');const counts=views.map(e=>e.requests.length);views.forEach(e=>e.view.destroy());assert.deepEqual(views.map(e=>e.requests.length),counts);assert.ok(!views.some(e=>e.requests.some(m=>m.payload?.action==='stop')));
});

test('HUD reúne parcial/final sem perder estados, mantém chips zero e detalhes de captura e narração',async()=>{
 const initial={...state(),jobs:[{...state().jobs[1],progress:{forwardedChunks:3,pendingChunks:0,completedBlocks:2,totalBlocks:4,capturedChunks:5,capturedBytes:16000,forwardedBytes:12000},narration:{status:'paused',progress:{currentTime:2.1234567,duration:8,availableStart:0,availableEnd:8,volume:.4,playbackRate:1.2,contextState:'suspended',workletPaused:true,outputMuted:false,outputActive:false,controlSeq:6,positionFrame:48000}}}]};
 const e=fixture({initial,embedded:true});await e.view.ready;
 const transcript=e.find(n=>n.className==='fm-hud-transcript'),partial=e.find(n=>n.className==='fm-global-text fm-global-partial'),body=e.find(n=>n.className==='fm-global-text');
 assert.equal(body.parentNode,transcript);assert.equal(partial.parentNode,transcript);assert.equal(body.textContent,'Segmento confirmado.');assert.equal(partial.textContent,'Palavra provisória');
 assert.equal(e.find(n=>n.dataset.field==='pendingChunks').textContent,'0');assert.equal(e.find(n=>n.dataset.field==='forwardedChunks').textContent,'3');
 for(const field of ['completedBlocks','totalBlocks','capturedChunks','capturedBytes','forwardedBytes','narration.currentTime','narration.duration','narration.availableStart','narration.availableEnd','narration.volume','narration.playbackRate','narration.contextState','narration.workletPaused','narration.outputMuted','narration.outputActive','narration.controlSeq','narration.positionFrame'])assert.ok(e.find(n=>n.dataset.field===field),field);
 assert.equal(e.find(n=>n.dataset.field==='narration.currentTime').textContent,'2,1');assert.equal(e.find(n=>n.dataset.field==='narration.currentTime').title,'Narração · Posição (s): 2.1234567');
 const details=e.find(n=>n.className==='fm-hud-metrics');details.open=true;
 e.view.update({...initial,revision:2,jobs:[{...initial.jobs[0],text:'Final confirmado.',partialText:'',progress:{forwardedChunks:4,pendingChunks:0}}]});
 assert.equal(e.find(n=>n.className==='fm-hud-transcript'),transcript);assert.equal(body.textContent,'Final confirmado.');assert.equal(partial.hidden,true);assert.equal(details.open,true);assert.equal(e.find(n=>n.dataset.field==='forwardedChunks').textContent,'4');assert.equal(e.find(n=>n.dataset.field==='capturedBytes').hidden,true);e.view.destroy();
});

test('HUD recolhido expõe aviso que revela a tarefa por comando real e preserva falhas raras',async()=>{
 const job={jobId:'warning',type:'STT',status:'error',collapsed:true,originAvailable:false,text:'Recuperável.',warning:'Aviso de captura.',error:'Falha de inserção.',historyStatus:'failed',capacityWarning:true,incomplete:true,insertion:{inserted:false,reason:'MANUAL_EDIT_PRESERVED'},controls:{copy:true,remove:true}};
 let initial={revision:1,visible:true,jobs:[job]};const e=fixture({initial,embedded:true,send:async m=>{if(m.payload?.action==='collapse')initial={...initial,revision:2,jobs:[{...job,collapsed:false}]};return{success:true,state:initial};}});await e.view.ready;
 const alert=e.button('warning','alert');assert.equal(alert.hidden,false);assert.equal(alert.title,'Exibir detalhes da tarefa');
 const card=e.card('warning'),details=e.all(card).find(n=>n.tagName==='DETAILS'),note=e.all(details).find(n=>n.className==='fm-global-note');
 assert.equal(card.dataset.issue,'error');
 for(const text of ['Aviso de captura','Resultado incompleto','histórico','orçamento','Destino original','Edição manual preservada'])assert.ok(note.textContent.includes(text),text);
 await alert.onclick();assert.deepEqual(e.requests.at(-1).payload,{jobId:'warning',action:'collapse',collapsed:false});assert.equal(e.card('warning').dataset.collapsed,'false');e.view.destroy();
});

test('alerta ! da tarefa recolhida mostra a falha PCM exata sem misturar avisos de outros jobs',async()=>{
 const pcm={jobId:'pcm-error',type:'STT',status:'error',collapsed:true,error:'PCM enviado ao Gemini sem transcrição conclusiva.',incomplete:true,controls:{copy:true,remove:true}};
 const other={jobId:'other-error',type:'STT',status:'error',collapsed:false,error:'Falha de rede independente.',controls:{copy:true,remove:true}};
 let initial={revision:1,visible:true,jobs:[pcm,other]};
 const e=fixture({initial,embedded:true,send:async message=>{
  if(message.payload?.action==='collapse')initial={...initial,revision:2,jobs:[{...pcm,collapsed:false},other]};
  return{success:true,state:initial};
 }});await e.view.ready;
 const alert=e.button('pcm-error','alert');
 assert.equal(alert.hidden,false);
 assert.equal(alert.title,'Exibir detalhes da tarefa');
 await alert.onclick();
 assert.equal(e.card('pcm-error').dataset.collapsed,'false');
 const note=id=>e.all(e.card(id)).find(node=>node.className==='fm-global-note');
 assert.match(note('pcm-error').textContent,/PCM enviado ao Gemini sem transcrição conclusiva/);
 assert.match(note('other-error').textContent,/Falha de rede independente/);
 assert.doesNotMatch(note('other-error').textContent,/PCM enviado ao Gemini/);
 e.view.destroy();
});

test('transcrição permanece própria do HUD e detalhes ficam disponíveis nas outras superfícies',async()=>{
 const d=dom(),popup=GlobalHud.mount(d.container,{surface:'popup',panel:true,send:async()=>({success:true,state:state()})});await popup.ready;
 assert.equal(d.find(n=>n.className==='fm-hud-transcript'),undefined);assert.ok(d.find(n=>n.className==='fm-hud-metrics'));assert.ok(d.find(n=>n.tagName==='STYLE').textContent.includes('fm-glass-sweep'));
 const e=fixture({embedded:true});await e.view.ready;assert.ok(!e.find(n=>n.tagName==='STYLE').textContent.includes('fm-glass-sweep'));assert.equal(e.find(n=>n.className==='fm-global-hud').dataset.surface,'hud');const t=fixture({embedded:true,initial:{revision:1,visible:true,jobs:[{...state().jobs[0],microphoneReleased:false}]}});await t.view.ready;assert.equal(t.find(n=>n.dataset.field==='microphoneReleased'),undefined);t.view.destroy();popup.destroy();e.view.destroy();
});
function visualFixture(t){
 const prior=globalThis.FalaMermoVisual;
 const sandbox={GlobalHud,addEventListener(){},performance};
 sandbox.window=sandbox;
 vm.runInNewContext(fs.readFileSync(require.resolve('../falamermo-animation-adapter.js'),'utf8'),sandbox);
 const rendered=new Map();
 globalThis.FalaMermoVisual={...sandbox.FalaMermoVisual,mount(canvas,state){
   rendered.set(canvas,state);return {setState(next){rendered.set(canvas,next);},destroy(){rendered.delete(canvas);}};
 }};
 t.after(()=>{globalThis.FalaMermoVisual=prior;});
 return rendered;
}

test('onda TTS troca de reatividade para standby quando falta sinal efetivo',async t=>{
 const rendered=visualFixture(t);
 const initial={...state(),jobs:[{...state().jobs[0],progress:{outputActive:true,signalActive:true,contextState:'running',workletPaused:false,outputMuted:false}}]},e=fixture({initial,embedded:true});await e.view.ready;
 const canvas=e.find(n=>n.className==='fm-animation');assert.equal(rendered.get(canvas).active,true);assert.equal(e.find(n=>n.className==='fm-global-origin').hidden,true);assert.equal(e.find(n=>n.dataset.field==='origin').textContent,'Origem: aba 4');
 for(const patch of [{signalActive:false},{outputMuted:true},{workletPaused:true},{contextState:'suspended'},{outputActive:false}]){
  e.view.update({...initial,revision:++initial.revision,jobs:[{...initial.jobs[0],progress:{...initial.jobs[0].progress,...patch}}]});
  assert.equal(rendered.get(canvas).active,false);
  assert.equal(canvas.hidden,false);
 }
 e.view.destroy();
});

test('canvas preserva estado por tarefa e permanece visível no cartão recolhido',async t=>{
 const rendered=visualFixture(t);
 const initial={...state(),jobs:[{...state().jobs[1],collapsed:false,captureTelemetry:{confirmed:true},progress:{capturedChunks:24,forwardedChunks:12,pendingChunks:0,blocks:2,totalBlocks:3,completedBlocks:1}},{...state().jobs[0],collapsed:false,progress:{outputActive:false,signalActive:false}}]},e=fixture({initial,embedded:true});await e.view.ready;
 const animation=id=>e.card(id).children.find(n=>n.className==='fm-animation');
 const canvas=animation('stt-two'),b=animation('tts-one');
 assert.equal(e.card('stt-two').children[0],canvas);assert.equal(canvas.hidden,false);assert.equal(rendered.get(canvas).active,true);assert.equal(rendered.get(b).active,false);
 const packet=e.find(n=>n.dataset.field==='capturedChunks');assert.equal(packet.textContent,'24');assert.equal(packet.parentNode.className,'fm-global-progress fm-hud-chips');assert.equal(packet.attributes['aria-label'],'Pacotes capturados: 24');assert.equal(e.find(n=>n.dataset.field==='blocks').textContent,'2');
 e.view.update({...initial,revision:2,jobs:initial.jobs.map(j=>({...j,collapsed:j.jobId==='stt-two'}))});
 assert.equal(canvas.hidden,false);assert.equal(animation('stt-two'),canvas);assert.equal(rendered.get(canvas).variant,'collapsed');
 e.view.update({...initial,revision:3,minimized:true});assert.equal(canvas.hidden,true);assert.equal(b.hidden,true);
 e.view.update({...initial,revision:4,jobs:[{...initial.jobs[0],captureTelemetry:{confirmed:false}},initial.jobs[1]]});
 assert.equal(canvas.hidden,false);assert.equal(rendered.get(canvas).active,false);
 e.view.update({...initial,revision:5,jobs:[{...initial.jobs[0],status:'completed',microphoneReleased:true},initial.jobs[1]]});
 assert.equal(rendered.get(canvas).active,false);
 e.view.destroy();assert.equal(rendered.size,0);
});

test('as cinco identidades distinguem as fontes e se mantêm nas superfícies do HUD',async t=>{
 const rendered=visualFixture(t);
 for(const [raw,kind,animation]of [
  [{type:'TTS'},'narration','tts'],[{type:'STT'},'dictation','stt'],
  [{type:'TTS',source:'lens'},'lens','lens'],[{type:'TTS',source:'interpretation'},'interpret','interpret'],
  [{type:'TTS',source:'translation'},'translate','translate'],[{type:'TTS',manual:true,status:'ready'},'neutral','tts'],
 ]){
  const initial={...state(),jobs:[{...state().jobs[0],...raw}]};
  for(const embedded of [true,false]){
   const e=fixture({initial,embedded});await e.view.ready;
   const card=e.card('tts-one'),canvas=card.children.find(node=>node.className==='fm-animation');
   assert.equal(card.dataset.taskType,kind);
   assert.equal(rendered.get(canvas)?.type??null,animation);
   e.view.destroy();
  }
 }
});
test('tarefa flutuante usa Glass e ignora visibilidade, minimização e recolhimento do HUD',async t=>{
 visualFixture(t);
 const initial={...state(),visible:false,minimized:true,jobs:state().jobs.map(j=>({...j,collapsed:true}))};const e=fixture({initial,embedded:true,taskOverlay:true,jobId:'tts-one'});await e.view.ready;
 const root=e.find(n=>n.className==='fm-global-hud'),card=e.card('tts-one');assert.equal(root.dataset.surface,'hud');assert.equal(root.hidden,false);assert.equal(card.dataset.collapsed,'false');assert.equal(card.children[0].hidden,false);assert.equal(e.button('tts-one','remove').hidden,true);assert.equal(e.all().filter(n=>n.dataset.jobId).length,1);assert.ok(!e.requests.some(m=>m.type==='HUD_GLOBAL_UI_SET'));
 assert.equal(await e.view.flush(),true);e.view.destroy();assert.ok(!e.requests.some(m=>m.payload?.action==='stop'||m.payload?.action==='remove'));
});
test('tarefa flutuante mantém cópia quando a página não oferece Clipboard API',async()=>{
 const initial={...state(),jobs:[{...state().jobs[0],status:'completed',controls:{copy:true,edit:true}}]},e=fixture({initial,embedded:true,taskOverlay:true,jobId:'tts-one',clipboard:{}});await e.view.ready;const create=e.doc.createElement;e.doc.createElement=tag=>{const n=create(tag);n.select=()=>{};return n;};let copied;
 e.doc.execCommand=command=>{assert.equal(command,'copy');copied=e.doc.activeElement.value;return true;};await e.button('tts-one','copy').onclick();assert.equal(copied,initial.jobs[0].text);assert.ok(e.all().some(n=>n.textContent==='Texto copiado.'));assert.equal(e.all().filter(n=>n.tagName==='TEXTAREA').length,1);e.view.destroy();
});
test('animação da borda segue execução real e considera narração no mesmo card STT',async()=>{
 const base={...state(),jobs:[{...state().jobs[0],collapsed:false}]},e=fixture({initial:base,embedded:true});await e.view.ready;let revision=1;
 const check=(raw,expected)=>{e.view.update({...base,revision:++revision,jobs:[{...base.jobs[0],...raw}]});assert.equal(e.card('tts-one').dataset.taskRunning,String(expected),JSON.stringify(raw));};
 for(const status of ['connecting','translating','analyzing','flushing','waiting','transforming','inserting','playing'])check({status},true);
 for(const status of ['paused','completed','cancelled','error','ready','stopped','cancelling','unknown'])check({status},false);
 check({type:'STT',status:'recording',microphoneReleased:false},true);check({type:'STT',status:'recording',microphoneReleased:true},false);check({type:'STT',status:'recording',microphoneReleased:true,progress:{pendingChunks:2}},true);
 check({status:'playing',progress:{workletPaused:true,contextState:'suspended'}},false);check({status:'playing',progress:{workletPaused:false,contextState:'running'}},true);
 check({type:'STT',status:'completed',microphoneReleased:true,narration:{status:'playing',progress:{contextState:'running'}}},true);check({type:'STT',status:'completed',narration:{status:'paused'}},false);e.view.destroy();
});
test('moldura compacta escolhe a execução mais recente, sem usar seleção, pausa ou atualização de telemetria',()=>{
 const jobs=[{jobId:'old',type:'STT',status:'recording',createdAt:1,hudStartedAt:1,updatedAt:1000},{jobId:'new',type:'TTS',status:'playing',createdAt:2,hudStartedAt:2},{jobId:'lens',type:'TTS',source:'lens',status:'analyzing',createdAt:3,hudStartedAt:3}];const before=structuredClone(jobs);
 assert.deepEqual(GlobalHud.activeBorder(jobs),{jobId:'lens',type:'lens',running:true});assert.deepEqual(jobs,before);
 jobs[2].status='paused';assert.equal(GlobalHud.activeBorder(jobs).jobId,'new');jobs[1].progress={workletPaused:true,contextState:'suspended'};assert.deepEqual(GlobalHud.activeBorder(jobs),{jobId:'old',type:'dictation',running:true});
 jobs[0].capturePaused=true;assert.equal(GlobalHud.activeBorder(jobs).running,false);delete jobs[0].capturePaused;
 jobs[0].microphoneReleased=true;assert.deepEqual(GlobalHud.activeBorder(jobs),{jobId:'',type:'neutral',running:false});
 jobs[0].status='completed';jobs[0].narration={status:'playing',progress:{contextState:'running'}};jobs[0].hudStartedAt=4;jobs[2].status='analyzing';assert.equal(GlobalHud.activeBorder(jobs).jobId,'old','atividade reiniciada vence createdAt mais novo');
 assert.equal(GlobalHud.activeBorder([{jobId:'manual',type:'TTS',manual:true,status:'connecting'}]).type,'neutral');assert.equal(GlobalHud.activeBorder([{jobId:'translation',type:'TTS',source:'translation',status:'translating'}]).type,'translate');
 assert.equal(GlobalHud.activeBorder([{jobId:'interpretation',type:'TTS',source:'interpretation',status:'analyzing'}]).type,'interpret');
 assert.equal(GlobalHud.activeBorder(jobs).type,'narration');
 for(const status of ['ready','completed','cancelled','error','paused','cancelling'])assert.equal(GlobalHud.activeBorder([{jobId:'inactive',type:'TTS',status}]).running,false,status);
});
test('parada global fica no popup com confirmação, acessibilidade e feedback',async()=>{
 const d=dom(),emergency=d.doc.createElement('div'),notice=d.doc.createElement('div');d.container.append(emergency,notice);let release;const response=new Promise(resolve=>release=resolve),requests=[];
 const embedded=GlobalHud.mount(d.container,{embedded:true,panicContainer:emergency,send:async()=>({success:true,state:state()})});await embedded.ready;assert.equal(d.find(n=>n.dataset.action==='panic'),undefined);embedded.destroy();
 const view=GlobalHud.mount(d.container,{surface:'popup',panicNotice:notice,send:async m=>{requests.push(m);return m.type==='HUD_GLOBAL_PANIC'?response:{success:true,state:state()};}});await view.ready;
 const button=d.find(n=>n.dataset.action==='panic');assert.equal(button.textContent,'🛑');assert.equal(button.attributes['aria-label'],'Parar todas as operações');const pending=button.onclick({stopPropagation(){}});assert.equal(button.attributes['aria-busy'],'true');assert.equal(notice.textContent,'Encerrando operações…');
 release({success:true,remoteStopped:true,state:{...state(2),jobs:[]}});await pending;assert.equal(button.attributes['aria-busy'],'false');assert.equal(notice.textContent,'');assert.equal(requests.filter(m=>m.type==='HUD_GLOBAL_PANIC').length,1);view.destroy();
 const panel=fixture();await panel.view.ready;assert.equal(panel.find(n=>n.dataset.action==='panic')?.textContent??'🛑','🛑');panel.view.destroy();
});
