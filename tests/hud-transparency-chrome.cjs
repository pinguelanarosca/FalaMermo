'use strict';
// Test both existing Popup sliders against real MV3 storage and live computed
// styles in the HUD shadow root. The runner can be headed for visual review.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async({call,evaluate,attach,page,base,content,send,hud,state,until,sleep,pass,out})=>{
 const {targetId}=await call('Target.createTarget',{url:base+'popup.html'}),popup=await attach(targetId);
 await until('sliders existentes',()=>evaluate(popup,'typeof document.querySelector("#hud-transparency")?.oninput==="function"&&typeof document.querySelector("#hud-content-transparency")?.oninput==="function"'));
 const initial=await state();
 assert.equal(await hud('h.querySelector(".fm-global-player")'),null);
 assert.equal(await hud('h.querySelector("[data-action=panic]")'),null);
 const selectors=['.ext-hud-card','.ext-hud-panel','.ext-hud-header','.ext-hud-panel>.ext-hud-glass','.ext-hud-header>.ext-hud-glass','.ext-hud-body','.fm-global-hud','.fm-global-jobs','.fm-global-card:not([data-active="true"])','.fm-global-card[data-active="true"]','.ext-hud-title','#ext-btn-toggle','.fm-global-editor','.fm-hud-task-wave'];
 const snapshot=()=>hud('(()=>{const layers={};for(const selector of '+JSON.stringify(selectors)+'){const n=h.querySelector(selector);if(!n)continue;const read=pseudo=>{const s=getComputedStyle(n,pseudo);return Object.fromEntries(["background","backgroundColor","backgroundImage","opacity","backdropFilter","boxShadow","color","textShadow","borderTopColor","borderTopWidth","width","height"].map(key=>[key,s[key]]));};const r=n.getBoundingClientRect();layers[selector]={...read(null),before:read("::before"),after:read("::after"),rect:[r.width,r.height]};}return{layers,rect:(()=>{const r=h.querySelector(".ext-hud-card").getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})(),level:h.querySelector(".ext-hud-card").dataset.transparency,contentLevel:h.querySelector(".ext-hud-card").dataset.contentTransparency,borderStrength:getComputedStyle(h.querySelector(".ext-hud-card")).getPropertyValue("--hud-border-strength").trim()};})()');
 const save=async name=>{await call('Page.bringToFront',{},page);const shot=await call('Page.captureScreenshot',{format:'png'},page);fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));};
 const setSlider=async(which,level)=>{
  const id=which==='structure'?'hud-transparency':'hud-content-transparency',key=which==='structure'?'hudTransparency':'hudContentTransparency',dataset=which==='structure'?'transparency':'contentTransparency';
  await call('Page.bringToFront',{},popup);
  await evaluate(popup,'(()=>{const input=document.querySelector("#'+id+'");input.value='+level+';input.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await until(key+'='+level+' saved/reflected',async()=>{
   const stored=await evaluate(popup,'chrome.storage.local.get('+JSON.stringify(key)+').then(x=>x['+JSON.stringify(key)+'])');
   return stored===level&&await hud('h.querySelector(".ext-hud-card").dataset.'+dataset+'==='+JSON.stringify(String(level)));
  });
 };
 const alpha=color=>{const slash=color.match(/\/\s*([\d.]+)\s*\)$/);if(slash)return Number(slash[1]);if(color.startsWith('rgb('))return 1;const rgba=color.match(/,\s*([\d.]+)\s*\)$/);return rgba?Number(rgba[1]):1;};
 const rgb=color=>color.startsWith('rgba(')?color.replace(/^rgba\((.*),\s*[\d.]+\)$/,'rgb($1)'):color;
 const alphaFor=(middle,level)=>level<=50?middle*level/50:middle+(1-middle)*(level-50)/50;
 const near=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<.012,label+': '+actual+' != '+expected);
 const functionalKeys=['.fm-global-card:not([data-active="true"])','.fm-global-card[data-active="true"]','.ext-hud-title','#ext-btn-toggle','.fm-global-editor','.fm-hud-task-wave'];
 const withoutBackground=value=>{const copy=structuredClone(value);delete copy.background;delete copy.backgroundColor;delete copy.backgroundImage;return copy;};
 const themes=[['clara','#f4f6fa','#172033'],['escura','#101a2c','#e3eaf6'],['texto','#fffdf5','#211a10']];
 const observations=[];
 for(const [theme,paper,ink]of themes){
  await evaluate(page,`(()=>{
   document.body.style.background=${JSON.stringify(paper)};document.body.style.color=${JSON.stringify(ink)};
   document.querySelector('main').style.cssText='max-width:none;padding:24px';
   document.querySelectorAll('main > p.validation-text').forEach(node=>node.remove());
   if(${theme==='texto'})for(let index=0;index<18;index++){
    const line=document.createElement('p');line.className='validation-text';line.style.color='inherit';
    line.textContent=('Linha '+(index+1)+' · Texto de referência atrás do vidro. ').repeat(5);document.querySelector('main').append(line);
   }
  })()`);
  await setSlider('structure',50);await setSlider('content',50);await sleep(80);
  const baseView=await snapshot(),baseStructure=baseView.layers['.ext-hud-panel>.ext-hud-glass'],baseRail=baseView.layers['.ext-hud-header>.ext-hud-glass'];
  assert.ok(baseStructure&&baseRail,'as duas superfícies estruturais estão visíveis');
  for(const level of [0,25,50,75,100]){
   await setSlider('structure',level);await sleep(40);
   const seen=await snapshot();seen.theme=theme;observations.push(seen);
   const structural=seen.layers['.ext-hud-panel>.ext-hud-glass'],rail=seen.layers['.ext-hud-header>.ext-hud-glass'];
   near(alpha(structural.backgroundColor),alphaFor(.49,level),'estrutura '+theme+' '+level);
   near(alpha(rail.backgroundColor),alphaFor(.44,level),'barra '+theme+' '+level);
   assert.equal(rgb(structural.backgroundColor),rgb(baseStructure.backgroundColor),'a cor estrutural se mantém');
   assert.equal(rgb(rail.backgroundColor),rgb(baseRail.backgroundColor),'a cor da barra se mantém');
   assert.deepEqual(seen.rect,baseView.rect,'transparência não altera o layout');
   assert.equal(seen.borderStrength,baseView.borderStrength,'a transparência não altera a força da borda');
   for(const selector of functionalKeys){
    if(!baseView.layers[selector]||!seen.layers[selector])continue;
    assert.deepEqual(withoutBackground(seen.layers[selector]),withoutBackground(baseView.layers[selector]),selector+': estrutural muda só fundos');
    assert.equal(seen.layers[selector].backgroundColor,baseView.layers[selector].backgroundColor,selector+': superfície funcional independente');
    assert.equal(seen.layers[selector].backgroundImage,baseView.layers[selector].backgroundImage,selector+': gradiente funcional independente');
   }
   if([0,50,100].includes(level))await save('estrutura-'+theme+'-'+level);
  }
  await setSlider('structure',50);
  const beforeContent=await snapshot();
  for(const level of [0,25,50,75,100]){
   await setSlider('content',level);await sleep(40);
   const seen=await snapshot();seen.theme=theme;observations.push(seen);
   const active=seen.layers['.fm-global-card[data-active="true"]'],inactive=seen.layers['.fm-global-card:not([data-active="true"])'];
   const activeBase=beforeContent.layers['.fm-global-card[data-active="true"]'],inactiveBase=beforeContent.layers['.fm-global-card:not([data-active="true"])'];
   if(active&&activeBase)near(alpha(active.backgroundColor),alphaFor(.8,level),'elemento ativo '+theme+' '+level);
   if(inactive&&inactiveBase)near(alpha(inactive.backgroundColor),alphaFor(.76,level),'elemento inativo '+theme+' '+level);
   const button=seen.layers['#ext-btn-toggle'],editor=seen.layers['.fm-global-editor'];
   const stops=[...button.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(([color])=>color);
   for(const [index,rgbValue,base] of [[0,'rgb(126, 193, 203)',41/255],[4,'rgb(41, 55, 70)',217/255]]){
    assert.equal(rgb(stops[index]),rgbValue,'cor fixa do gradiente Glass');
    near(alpha(stops[index]),alphaFor(base,level),'alfa do gradiente Glass');
   }
   if(editor){assert.equal(rgb(editor.backgroundColor),'rgb(24, 24, 24)');near(alpha(editor.backgroundColor),alphaFor(1,level),'editor sólido Glass');}

   assert.deepEqual(seen.rect,beforeContent.rect,'transparência dos elementos não altera o layout');
   assert.equal(seen.layers['.ext-hud-panel>.ext-hud-glass'].backgroundColor,beforeContent.layers['.ext-hud-panel>.ext-hud-glass'].backgroundColor,'slider dos elementos não altera estrutura');
   assert.equal(seen.borderStrength,beforeContent.borderStrength,'o controle conserva a borda');
   for(const selector of functionalKeys){
    if(!beforeContent.layers[selector]||!seen.layers[selector])continue;
    assert.deepEqual(withoutBackground(seen.layers[selector]),withoutBackground(beforeContent.layers[selector]),selector+': elementos mudam só fundos');
   }
   if([0,50,100].includes(level))await save('elementos-'+theme+'-'+level);
  }
 }
 await setSlider('content',100);await setSlider('structure',100);await save('hud-elementos-opacos');
 fs.writeFileSync(path.join(out,'camadas-computadas.json'),JSON.stringify(observations,null,2));
 assert.deepEqual((await state()).jobs,initial.jobs,'os controles visuais não alteram tarefas');
 pass('slider estrutural e de elementos: níveis 0/25/50/75/100, cores preservadas e apenas fundos alterados em três fundos');
 pass('transparências independentes mantêm bordas, ícones, texto, dimensões e tarefas');
 await call('Target.closeTarget',{targetId});
};
