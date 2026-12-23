'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'options.html'),'utf8'),source=fs.readFileSync(path.join(root,'options.js'),'utf8'),inventory=require('./options-controls-inventory.json');
function nodes(){
 const all=[],stack=[{attrs:{}}],voids=new Set('input meta link br hr img area base col embed param source track wbr'.split(' '));
 for(const token of html.replace(/<style>[\s\S]*?<\/style>/g,'').matchAll(/<(\/?)([\w-]+)([^>]*)>/g)){
  const [,end,tag,raw]=token;if(end){for(let i=stack.length-1;i>0;i--)if(stack[i].tag===tag){stack.length=i;break;}continue;}
  const attrs=Object.fromEntries([...raw.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([,key,value])=>[key,value??''])),node={tag,attrs,parent:stack.at(-1)};all.push(node);if(!voids.has(tag))stack.push(node);
 }
 return all;
}
const popup=fs.readFileSync(path.join(root,'popup.html'),'utf8');
const all=nodes(),byId=new Map(all.filter(n=>n.attrs.id).map(n=>[n.attrs.id,n]));
function ancestor(node,match){for(let n=node;n;n=n.parent)if(match(n))return n;}
test('inventário preserva controles e limites fora das substituições pedidas',()=>{
 assert.equal(inventory.length,183);assert.equal(all.filter(n=>n.attrs.id).length,byId.size);
 for(const row of inventory){if(row.newLocation==='popup'){assert.ok(!byId.has(row.id));assert.ok(popup.includes('id="'+row.id+'"'));continue;}if(row.newLocation==='removed'){assert.ok(!byId.has(row.id));assert.ok(!popup.includes('id="'+row.id+'"'));continue;}if(['openChatGPT','agentSelect','agentAvatar','createAgent','duplicateAgent'].includes(row.id)){assert.ok(!byId.has(row.id));continue;}const n=byId.get(row.id);assert.ok(n,row.id);if(['input','select','textarea','button','audio'].includes(row.tag))assert.equal(n.tag,row.tag,row.id);for(const k of ['type','min','max','step'])if(row[k]!==null)assert.equal(n.attrs[k],row.id==='agentColor'&&k==='type'?'hidden':row[k],row.id+' '+k);}
 assert.doesNotMatch(html,/ChatGPT|openChatGPT|data-(?:tab|panel)="chatgpt"/i);assert.doesNotMatch(source,/openChatGPT|chatgpt\.com/);
});
const destination=id=>ancestor(byId.get(id),n=>n.attrs.id?.startsWith('workspace-panel-'))?.attrs.id.slice('workspace-panel-'.length);
test('controles técnicos, recuperação e diagnóstico estão disponíveis sem duplicar o painel de tarefas',()=>{
 for(const row of inventory.filter(row=>!['historyList','openChatGPT'].includes(row.id))){
  if(['api','tts','stt','lens','history','diagnostics'].includes(row.newLocation))
   assert.equal(destination(row.id),'technical',row.id);
  if(row.newLocation==='lab-stt')
   assert.equal(ancestor(byId.get(row.id),n=>n.attrs.id?.startsWith('lab-panel-'))?.attrs.id,'lab-panel-stt',row.id);
 }
 for(const id of ['liveModel','liveSttModel','liveJson','ttsTimingReport','legacyTtsAdvanced','copySttDiagnostics','recoveryList','globalHudPanel']){
  assert.equal(destination(id),'technical',id);
 }
 assert.equal(destination('historyList'),'activity');
 assert.equal(ancestor(byId.get('activityDetails'),n=>n.tag==='dialog')?.tag,'dialog');
});
test('três ambientes, cinco abas no Lab e três no Activity Center com painéis acessíveis',()=>{
 for(const [scope,expected] of Object.entries({
  workspace:['agents','activity','technical'],lab:['tts','stt','interpret','lens','save'],
  test:['tts','stt','interpret','lens'],activity:['tts','stt','lens'],tab:['api','tts','stt','lens','history','diagnostics'],
 })){
  const tabs=all.filter(n=>('data-'+scope) in n.attrs);
  assert.deepEqual(tabs.map(n=>n.attrs['data-'+scope]),expected);
  assert.equal(tabs.filter(n=>n.attrs['aria-selected']==='true').length,1);
  for(const tab of tabs){
   assert.equal(tab.attrs.role,'tab');
   const panel=byId.get(tab.attrs['aria-controls']);
   assert.equal(panel.attrs.role,'tabpanel');assert.equal(panel.attrs['aria-labelledby'],tab.attrs.id);
  }
 }
 for(const id of ['agentName','liveVoice','ttsEmotion','sttInstruction','lensInstruction','pageInterpretationDirection','agentCarousel','agentIconChoices','saveAgent','deleteAgent','labTest','instructions-heading'])
  assert.equal(destination(id),'agents',id);
 for(const id of ['selection-interpretation-heading','selectionInterpretationBuilder','selectionInterpretationDirection','pageInterpretationDirection','instruction-interpretation','instruction-page-interpretation','lensInterpretBuilder','lensInstruction','instruction-lens-interpretation'])
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id==='lab-panel-interpret'),byId.get('lab-panel-interpret'),id);
 for(const id of ['lensLiteralBuilder','lensReadingInstruction','lensOutputLanguage'])
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id==='lab-panel-lens'),byId.get('lab-panel-lens'),id);
 for(const id of ['liveTestText','liveTest'])
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id==='test-panel-tts'),byId.get('test-panel-tts'),id);
 for(const id of ['interpretSelectionText','interpretSelectionTest','interpretSelectionCancel','interpretSelectionStatus','interpretSelectionResult'])
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id==='test-panel-interpret'),byId.get('test-panel-interpret'),id);
 assert.equal(byId.get('agentCarousel').parent,byId.get('labConfig').parent);
 assert.ok('hidden' in byId.get('agentCategory').attrs);
 for(const id of ['agentCategoryChoices','agentIconChoices','colorPresets'])assert.equal(byId.get(id).attrs.role,'group');
 for(const tab of all.filter(n=>'data-lab'in n.attrs))assert.equal(ancestor(tab,n=>n.attrs.id==='labConfig'),byId.get('labConfig'));
 for(const id of ['labTest','instructions-heading']){
  assert.ok(ancestor(byId.get(id),n=>n.attrs.id==='agentEditor'));
  assert.ok(!ancestor(byId.get(id),n=>n.attrs.id?.startsWith('lab-panel-')));
 }
});
test('globals únicos e particularidades preservadas, sem esconder perfis legados por CSS',()=>{
 for(const id of ['globalTts','globalStt','globalVision','globalGeneral'])assert.equal(ancestor(byId.get(id),n=>'data-panel'in n.attrs).attrs['data-panel'],'api');
 for(const id of ['dictationInsertion','sttVadDetector'])assert.equal(ancestor(byId.get(id),n=>'data-panel'in n.attrs).attrs['data-panel'],'stt');
 for(const id of ['sttRecognitionMode','sttRecognitionInstructions','sttRecognitionLanguage','sttRecognitionVocabulary']){
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id==='sttRecognitionForm'),byId.get('sttRecognitionForm'));
  assert.equal(ancestor(byId.get(id),n=>n.attrs.id?.startsWith('lab-panel-')).attrs.id,'lab-panel-stt');
 }
 for(const id of ['ttsDebugEnabled','ttsRankingRows','ttsRankingReset','logLevel','logsList'])assert.equal(ancestor(byId.get(id),n=>'data-panel'in n.attrs).attrs['data-panel'],'diagnostics');
 assert.equal(ancestor(byId.get('legacyTtsAdvanced'),n=>n.attrs.id==='agentLegacy')?.tag,'details');assert.doesNotMatch(html,/#legacyTts(?:Voice|Output|Advanced)[^{]*\{[^}]*display\s*:\s*none/);
 assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);assert.match(source,/button\.onkeydown/);assert.match(source,/panel\.hidden=!selected/);
});
