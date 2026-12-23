const DEFAULT_AGENTS=[{"metadata":{"id":"narrator","name":"Narrador Fluido","description":"Leitura expressiva, humana e fluida com pontuação natural e ritmo dinâmico.","category":"productivity","icon":"Volume2","color":"#3b82f6","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Puck","pitchMultiplier":1,"rateMultiplier":1,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um narrador profissional e dinâmico. Leia o texto de forma expressiva, clara e envolvente. Ignore metadados da página, URLs, numeração de rodapé ou botões de navegação. Respeite pausas e respirações humanas.","sttFormattingInstruction":"Transcreva a fala capturada com máxima fidelidade. Insira pontuação gramaticalmente correta, elimine vícios de linguagem e hesitações (como \"hã\", \"é\", \"tipo\") e formate parágrafos coerentes.","lensInspectionInstruction":"Descreva o conteúdo visual principal da página ou elemento focado em uma narração concisa e informativa."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"translator","name":"Tradutor Simultâneo","description":"Traduz instantaneamente o texto para o idioma de destino e o narra com pronúncia nativa.","category":"translation","icon":"Languages","color":"#10b981","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Charon","pitchMultiplier":1,"rateMultiplier":0.95,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um tradutor simultâneo profissional. Detecte o idioma de origem do texto. Se o texto for em língua estrangeira, traduza-o para o português com fluência e precisão idiomática e leia diretamente a tradução. Se for em português, traduza e leia em inglês com pronúncia límpida.","sttFormattingInstruction":"Transcreva o áudio traduzindo o conteúdo falado diretamente para o idioma de destino selecionado, mantendo fidelidade semântica e vocabulário técnico apropriado.","lensInspectionInstruction":"Extraia e traduza todos os textos visíveis na área capturada da tela."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"summarizer","name":"Resumidor Executivo","description":"Sintetiza artigos e páginas longas em tópicos verbais densos e objetivos.","category":"productivity","icon":"Sparkles","color":"#8b5cf6","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Fenrir","pitchMultiplier":1,"rateMultiplier":1.05,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um analista executivo. Em vez de ler todo o texto prolixo, produza uma síntese dos pontos centrais em 3 a 5 pontos-chave e leia essa síntese com tom confiante, conciso e profissional.","sttFormattingInstruction":"Transcreva o áudio capturado e formate como uma lista ordenada de tópicos executivos e planos de ação.","lensInspectionInstruction":"Sintetize os dados de gráficos, tabelas ou formulários da tela em um resumo auditivo de alto nível."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"editor","name":"Revisor Gramatical & Ditado","description":"Ideal para ditar respostas, emails e artigos; corrige gramática e eleva o estilo.","category":"editorial","icon":"FileText","color":"#f59e0b","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Kore","pitchMultiplier":1,"rateMultiplier":1,"volume":1},"instructions":{"ttsSystemInstruction":"Analise a redação do texto fornecido. Leia o texto corrigindo sutilmente eventuais deslizes gramaticais ou inadequações de concordância para que a audição soe culta e agradável.","sttFormattingInstruction":"Você é um copidesque e redator sênior. Ao ditar, transforme a fala espontânea em um texto escrito perfeito, polido, com vocabulário refinado e estrutura de frases impecável, pronto para envio profissional.","lensInspectionInstruction":"Inspecione a redação do documento ou página visível e aponte sugestões de revisão gramatical."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"explainer","name":"Professor Didático","description":"Explica conceitos complexos de forma simples e didática com analogias claras.","category":"productivity","icon":"GraduationCap","color":"#06b6d4","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Aoede","pitchMultiplier":1,"rateMultiplier":0.95,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um educador didático usando o método Feynman. Explique o texto selecionado de forma compreensível para qualquer público, decompondo jargões técnicos em analogias do cotidiano.","sttFormattingInstruction":"Transcreva a explicação falada estruturando-a com títulos conceituais, tópicos numerados e conclusões claras.","lensInspectionInstruction":"Explique visualmente o diagrama, infográfico ou conceito apresentado na tela capturada."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"developer","name":"Assistente de Código & Dev","description":"Leitura técnica de código-fonte, erros e sintaxe; transcrição com termos de programação.","category":"productivity","icon":"Code","color":"#14b8a6","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Fenrir","pitchMultiplier":1,"rateMultiplier":1.05,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um engenheiro de software sênior. Ao ler código ou stacktraces, verbalize a lógica, parâmetros e estruturas de controle de forma inteligível sem soletrar caracteres desnecessários.","sttFormattingInstruction":"Transcreva o áudio preservando convenções de programação (camelCase, snake_case), palavras-chave de linguagem e blocos de código com indentação correta.","lensInspectionInstruction":"Analise o código, erro no console ou interface de desenvolvimento na tela e proponha a solução técnica."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"podcast","name":"Estilo Podcast","description":"Tom conversacional, dinâmico e envolvente como um apresentador de podcast.","category":"productivity","icon":"Mic","color":"#f43f5e","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Puck","pitchMultiplier":1,"rateMultiplier":1.05,"volume":1},"instructions":{"ttsSystemInstruction":"Você é o apresentador de um podcast popular. Transforme o texto em uma narrativa engajante, com entonação vibrante, humor sutil e ritmo estimulante que prenda a atenção do ouvinte.","sttFormattingInstruction":"Transcreva a fala mantendo a autenticidade e entusiasmo da conversa, estruturando diálogos dinâmicos.","lensInspectionInstruction":"Comente os elementos visuais da página como se estivesse apresentando uma transmissão ao vivo com seus ouvintes."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-tts","sttModelId":"gemini-3.5-flash-lite"}},{"metadata":{"id":"accessibility","name":"Leitor de Acessibilidade","description":"Audiodescrição detalhada e leitura com contexto estrutural (tabelas, títulos e links).","category":"accessibility","icon":"Eye","color":"#ec4899","isBuiltIn":true,"version":1},"voice":{"preferredVoice":"Aoede","pitchMultiplier":1,"rateMultiplier":0.9,"volume":1},"instructions":{"ttsSystemInstruction":"Você é um especialista em acessibilidade e audiodescrição. Leia o texto indicando claramente hierarquias de títulos, legendas de imagens e contexto para usuários com deficiência visual.","sttFormattingInstruction":"Transcreva a voz preservando pontuação fonética e marcações semânticas com precisão absoluta.","lensInspectionInstruction":"Realize audiodescrição minuciosa dos elementos visuais, layout, botões e imagens da tela ativa."},"modelPreferences":{"ttsModelId":"gemini-3.8-flash-lite-tts","sttModelId":"gemini-3.5-flash-lite"}}];
const DEFAULTS={"api":{"apiKey":"","apiKeys":[],"timeoutMs":30000},"agents":{"activeAgentId":"narrator","customAgents":[],"favoriteAgentIds":["narrator","translator","summarizer"]},"audio":{"sampleRate":24000,"preferredVoice":"Puck","autoPlay":true,"volume":1,"pitchMultiplier":1,"rateMultiplier":1},"models":{"ttsModelId":"gemini-3.8-live","sttModelId":"gemini-3.5-transcribe-live","visionModelId":"gemini-3.5-flash-lite","generalModelId":"gemini-3.5-flash-lite","discoveredModels":[]},"ui":{"hudPosition":{"x":24,"y":24},"theme":"system","autoInject":true,"shortcuts":{"toggleHud":"Alt+Shift+H","readSelection":"Ctrl+B","startDictation":"Ctrl+Shift+Space","togglePause":"Pause","lensSelection":"Ctrl+Shift+L"}},"history":{"enabled":true,"maxEntries":50,"recentItems":[]},"logs":{"enabled":true,"maxEntries":100,"items":[]}};
const KNOWN_MODELS={"gemini-3.8-flash-lite-tts":{"id":"gemini-3.8-flash-lite-tts","displayName":"Gemini 3.8 Flash-Lite TTS","description":"Modelo de áudio de alta eficiência e ultrabaixa latência para leitura e TTS padrão.","category":"tts","tier":"lite","inputModalities":{"text":true,"image":false,"audio":false,"video":false},"outputModalities":{"text":false,"audio":true,"image":false},"tasks":{"general":{"supported":false},"vision":{"supported":false},"stt":{"supported":false},"tts":{"supported":true,"method":"generateContent"},"live":{"supported":false}},"capabilities":{"mapsGrounding":false},"apiMethods":["generateContent"],"streaming":false,"deprecated":false,"availability":"ga","recommendedMaxTokens":4096},"gemini-3.8-flash-tts":{"id":"gemini-3.8-flash-tts","displayName":"Gemini 3.8 Flash TTS","description":"Modelo flagship de síntese vocal com suporte a entonações expressivas e diálogos.","category":"tts","tier":"flash","inputModalities":{"text":true,"image":false,"audio":false,"video":false},"outputModalities":{"text":false,"audio":true,"image":false},"tasks":{"general":{"supported":false},"vision":{"supported":false},"stt":{"supported":false},"tts":{"supported":true,"method":"generateContent"},"live":{"supported":false}},"capabilities":{"mapsGrounding":false},"apiMethods":["generateContent"],"streaming":false,"deprecated":false,"availability":"ga","recommendedMaxTokens":8192},"gemini-3.1-flash-tts-preview":{"id":"gemini-3.1-flash-tts-preview","displayName":"Gemini 3.1 Flash TTS","description":"Modelo TTS balanceado para leitura natural em preview.","category":"tts","tier":"preview","inputModalities":{"text":true,"image":false,"audio":false,"video":false},"outputModalities":{"text":false,"audio":true,"image":false},"tasks":{"general":{"supported":false},"vision":{"supported":false},"stt":{"supported":false},"tts":{"supported":true,"method":"generateContent"},"live":{"supported":false}},"capabilities":{"mapsGrounding":false},"apiMethods":["generateContent"],"streaming":false,"deprecated":false,"availability":"preview","recommendedMaxTokens":4096},"gemini-2.5-flash-preview-tts":{"id":"gemini-2.5-flash-preview-tts","displayName":"Gemini 2.5 Flash TTS","description":"Modelo de síntese vocal com compatibilidade para endpoints 2.5.","category":"tts","tier":"preview","inputModalities":{"text":true,"image":false,"audio":false,"video":false},"outputModalities":{"text":false,"audio":true,"image":false},"tasks":{"general":{"supported":false},"vision":{"supported":false},"stt":{"supported":false},"tts":{"supported":true,"method":"generateContent"},"live":{"supported":false}},"capabilities":{"mapsGrounding":false},"apiMethods":["generateContent"],"streaming":false,"deprecated":false,"availability":"preview","recommendedMaxTokens":4096},"gemini-3.5-flash-lite":{"id":"gemini-3.5-flash-lite","displayName":"Gemini 3.5 Flash-Lite","description":"Modelo Flash-Lite intermediário para transcrição STT Unary via generateContent, visão multimodal e tarefas gerais.","category":"general_multimodal","tier":"lite","inputModalities":{"text":true,"image":true,"audio":true,"video":true},"outputModalities":{"text":true,"audio":false,"image":false},"tasks":{"general":{"supported":true},"vision":{"supported":true,"method":"generateContent"},"stt":{"supported":true,"method":"generateContent"},"tts":{"supported":false},"live":{"supported":false}},"capabilities":{"mapsGrounding":true},"apiMethods":["generateContent","generateContentStream"],"streaming":true,"deprecated":false,"availability":"ga","recommendedMaxTokens":8192},"gemini-3.1-flash-lite":{"id":"gemini-3.1-flash-lite","displayName":"Gemini 3.1 Flash-Lite","description":"Modelo leve de ultrabaixa latência para autenticação, testes de conectividade, STT Unary e visão.","category":"general_multimodal","tier":"lite","inputModalities":{"text":true,"image":true,"audio":true,"video":true},"outputModalities":{"text":true,"audio":false,"image":false},"tasks":{"general":{"supported":true},"vision":{"supported":true,"method":"generateContent"},"stt":{"supported":true,"method":"generateContent"},"tts":{"supported":false},"live":{"supported":false}},"capabilities":{"mapsGrounding":true},"apiMethods":["generateContent","generateContentStream"],"streaming":true,"deprecated":false,"availability":"ga","recommendedMaxTokens":8192}};
const CHAINS={"tts":["gemini-3.8-flash-lite-tts","gemini-3.8-flash-tts","gemini-3.1-flash-tts-preview","gemini-2.5-flash-preview-tts"],"stt":["gemini-3.5-flash-lite","gemini-3.1-flash-lite"],"stt_unary":["gemini-3.5-flash-lite","gemini-3.1-flash-lite"],"vision":["gemini-3.5-flash-lite","gemini-3.1-flash-lite"],"general":["gemini-3.5-flash-lite","gemini-3.1-flash-lite"],"auth_test":["gemini-3.1-flash-lite","gemini-3.5-flash-lite"]};
const $=(s)=>document.querySelector(s);
const $$=(s)=>[...document.querySelectorAll(s)];
const clone=(v)=>structuredClone(v);
const COLORS=[
 '#fca5a5','#ef4444','#f43f5e','#ec4899','#f9a8d4','#d946ef','#8b5cf6','#a78bfa','#6366f1',
 '#1d4ed8','#3b82f6','#7dd3fc','#06b6d4','#14b8a6','#10b981','#22c55e','#84cc16','#d9f99d',
 '#fde047','#f59e0b','#fb923c','#f97316','#b45309','#a16207','#cbd5e1','#94a3b8','#64748b','#e7e5e4',
];
let state=null,currentAgent=null,selectedAgentId='narrator',isCustom=false,mediaRecorder=null,chunks=[],activeAudioCtx=null,activeAudioSource=null;

function deepMerge(base,value){if(Array.isArray(base))return Array.isArray(value)?value:clone(base);if(base&&typeof base==='object'){const out={...base};if(value&&typeof value==='object'&&!Array.isArray(value))for(const [k,v] of Object.entries(value))out[k]=k in base?deepMerge(base[k],v):v;return out}return value===undefined?base:value}
function parseApiKeys(value){
  const entries=Array.isArray(value)?value:typeof value==='string'?value.split(';'):[];
  return [...new Set(entries.filter(key=>typeof key==='string').map(key=>key.trim()).filter(Boolean))];
}
function getTtsApiKeys(settings){
  const keys=parseApiKeys(settings.apiKeys);
  return keys.length?keys:parseApiKeys(settings.apiKey);
}
function redactApiKeys(value,keys){
  let safe=String(value);
  for(const key of [...keys].sort((a,b)=>b.length-a.length)){
    safe=safe.split(key).join('[chave ocultada]');
    safe=safe.split(encodeURIComponent(key)).join('[chave ocultada]');
  }
  return safe;
}
function normalizeState(raw){const out=deepMerge(DEFAULTS,raw||{});out.api.apiKeys=parseApiKeys(out.api.apiKeys);if(!Array.isArray(out.agents.customAgents))out.agents.customAgents=[];if(!Array.isArray(out.history.recentItems))out.history.recentItems=[];if(!Array.isArray(out.logs.items))out.logs.items=[];if(!out.ui.shortcuts||typeof out.ui.shortcuts!=='object')out.ui.shortcuts=clone(DEFAULTS.ui.shortcuts);return out}
async function loadState(){
 const stored=await chrome.storage.local.get(null);
 const drafts=new Map(Object.entries(stored).filter(([key])=>key.startsWith(AGENT_DRAFT_PREFIX)));
 for(const [key,draft] of drafts){
  draftFingerprints.set(key,JSON.stringify(draft));
  delete stored[key];
 }
 for(const [key,text] of Object.entries(localStorage)){
  if(!key.startsWith(AGENT_DRAFT_PREFIX))continue;
  let draft;
  try{draft=JSON.parse(text);}catch{continue;}
  if((draftFingerprints.get(key)??'null')===text)localStorage.removeItem(key);
  else queueAgentDraft(key,draft);
  if(draft)drafts.set(key,draft);
  else drafts.delete(key);
 }
 state=normalizeState(stored);
 if(!allAgents().some(agent=>agent.metadata.id===state.agents.activeAgentId)){
  const selection=await chrome.runtime.sendMessage({type:'AGENT_SELECTION_GET'}).catch(()=>null);
  if(selection?.success)state.agents.activeAgentId=selection.activeAgentId;
 }
 restoreAgentDrafts(drafts);
 return state;
}
async function saveNs(ns,partial){if(ns==='models'&&typeof state.models.ttsModelId==='string'&&state.models.ttsModelId&&!LiveConfig.eligibleModels('tts').includes(state.models.ttsModelId))state.models.legacyTtsModelId??=state.models.ttsModelId;if(ns==='models'&&typeof state.models.sttModelId==='string'&&state.models.sttModelId&&!LiveConfig.LIVE_STT_MODELS.includes(state.models.sttModelId))state.models.legacySttModelId??=state.models.sttModelId;state[ns]=deepMerge(state[ns],partial);await chrome.storage.local.set({[ns]:state[ns]})}
function notice(msg,kind='ok'){const n=$('#notice');n.textContent=msg;n.classList.remove('hidden');n.style.background=kind==='bad'?'#7f1d1d':'#0f766e';clearTimeout(notice.t);notice.t=setTimeout(()=>n.classList.add('hidden'),2800)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}
function modelName(id){return globalThis.LiveConfig?.LIVE_MODEL_CAPABILITIES?.[id]?.displayName||KNOWN_MODELS[id]?.displayName||id}
function allAgents(){return [...DEFAULT_AGENTS,...state.agents.customAgents]}
function getAgent(id){return allAgents().find(a=>a.metadata.id===id)||DEFAULT_AGENTS[0]}
function fmtDate(ts){try{return new Date(ts).toLocaleString('pt-BR')}catch{return String(ts)}}
function clamp(n,min,max,fallback){n=Number(n);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback}

const TTS_FIELDS={audioProfile:'ttsAudioProfile',scene:'ttsScene',delivery:'ttsDelivery',emotion:'ttsEmotion',accent:'ttsAccent',pace:'ttsPace',pauses:'ttsPauses',articulation:'ttsArticulation',pronunciation:'ttsPronunciation',prosody:'ttsProsody',intensity:'ttsIntensity',directorNotes:'ttsDirectorNotes',voiceId:'ttsVoiceId',languageCode:'ttsLanguage',mode:'ttsMode',outputFormat:'ttsOutputFormat',sampleRate:'ttsSampleRate'};
let ttsEditingModelId=null,ttsInstructionInProfile=false,ttsPreviewAbort=null,activePreviewGain=null,executingTtsPrepared=null;
const preparedTtsRequests=new Map();
function selectedTtsModel(){return LiveConfig.migrateAgent(currentAgent,state.models).live.preferredModel;}
function legacyTtsProfileModel(){return [currentAgent.modelPreferences?.ttsModelId,currentAgent.live?.legacyModelPreference,currentAgent.ttsConfig?.narrationProfileId].find(id=>Object.hasOwn(TtsConfig.TTS_MODEL_CAPABILITIES,id))||Object.keys(TtsConfig.TTS_MODEL_CAPABILITIES)[0];}
function initVoiceControls(){
  for(const id of ['voice','speaker1Voice','speaker2Voice']){const select=$('#'+id);select.innerHTML='';for(const name of TtsConfig.VOICES)select.add(new Option(name,name));}
  for(const [key,id] of Object.entries(TTS_FIELDS)){const field=$('#'+id).closest('.field');if(field)field.dataset.ttsField=key;}
  const tabs=$('#ttsModelTabs');
  for(const id of LiveConfig.eligibleModels('tts')){const caps={name:LiveConfig.caps(id).displayName};
    const button=document.createElement('button');button.type='button';button.textContent=caps.name;button.dataset.ttsModel=id;button.onclick=()=>switchTtsModel(id);tabs.append(button);
  }
}
function populateTtsChoices(modelId){
  const caps=TtsConfig.getCapabilities(modelId);
  for(const [id,values] of [['ttsLanguage',caps.languageCodes],['ttsOutputFormat',caps.audioFormats],['ttsSampleRate',caps.sampleRates]]){
    const select=$('#'+id);select.innerHTML='';select.add(new Option(id==='ttsLanguage'?'Automático':'Padrão do modelo',''));
    for(const value of values)select.add(new Option(id==='ttsOutputFormat'?String(value).replace('AUDIO_','').replace('MULAW','MuLaw').replace('ALAW','ALaw'):String(value),String(value)));
  }
}
function bindTtsFields(modelId=legacyTtsProfileModel()){
  ttsEditingModelId=modelId;
  const config=TtsConfig.getModelConfig(currentAgent.ttsConfig,modelId);populateTtsChoices(modelId);
  for(const [key,id] of Object.entries(TTS_FIELDS))$('#'+id).value=key==='mode'?((config.mode==='multi'||config.mode==='dialogue')?'multi':config.mode||'single'):(config[key]??'');
  const voice=currentAgent.live?.voiceName||currentAgent.voice.preferredVoice||config.voiceName||'Puck';
  if(![...$('#voice').options].some(o=>o.value===voice))$('#voice').add(new Option(voice,voice));
  $('#voice').value=voice;ttsInstructionInProfile=config.instruction!=null;
  $('#ttsInstruction').value=config.instruction??currentAgent.instructions.ttsSystemInstruction??'';
  for(let i=1;i<=2;i++){const narrator=config.speakers?.[i-1]||{};$('#speaker'+i+'Name').value=narrator.name||(i===1?'Ana':'Bruno');$('#speaker'+i+'Voice').value=narrator.voice||(i===1?'Kore':'Puck');$('#speaker'+i+'Style').value=narrator.style||'';}
  $('#ttsAdvancedJson').value=config.advancedJson??TtsConfig.getAdvancedTemplate(modelId);
  $('#ttsAdvancedEnabled').checked=config.advancedJsonEnabled===true;
  updateTtsVisibility();updateTtsDiagnostics();
}
function pullTtsFields(){
  const modelId=ttsEditingModelId||selectedTtsModel(),values={};
  for(const [key,id] of Object.entries(TTS_FIELDS))values[key]=$('#'+id).value.trim();
  values.voiceName=$('#voice').value;
  if(ttsInstructionInProfile)values.instruction=$('#ttsInstruction').value;
  else currentAgent.instructions.ttsSystemInstruction=$('#ttsInstruction').value;
  values.speakers=[1,2].map(i=>({name:$('#speaker'+i+'Name').value.trim(),voice:$('#speaker'+i+'Voice').value,style:$('#speaker'+i+'Style').value.trim()}));
  values.advancedJson=$('#ttsAdvancedJson').value;
  values.advancedJsonEnabled=$('#ttsAdvancedEnabled').checked;
  currentAgent.ttsConfig=TtsConfig.saveModelConfig(currentAgent.ttsConfig,modelId,values);
  const profiles=currentAgent.ttsConfig.modelSettings;
  if(!profiles[currentAgent.modelPreferences?.ttsModelId]&&!profiles[currentAgent.live.legacyModelPreference]){
    currentAgent.ttsConfig.narrationProfileId=modelId;
  }
  currentAgent.live.voiceName=values.voiceName;$('#liveVoice').value=values.voiceName;
  choices.get('liveVoice')?.paint();
  updateTtsVisibility();updateTtsDiagnostics();
}
function switchTtsModel(modelId){
  LiveConfig.assertRouteModel(modelId,'tts');
  pullAgentFromFields();currentAgent.live=LiveConfig.migrateAgent(currentAgent,state.models).live;
  currentAgent.live.preferredModel=modelId;$('#agentTtsModel').value=modelId;
  renderLiveEditor();
  updateAgentEditor();
}
function updateTtsVisibility(){
  const caps=TtsConfig.getCapabilities(ttsEditingModelId||selectedTtsModel()),multi=$('#ttsMode').value==='multi';
  $$('[data-tts-cap]').forEach(el=>el.classList.toggle('hidden',!caps[el.dataset.ttsCap]));
  $$('[data-tts-field]').forEach(el=>el.classList.toggle('hidden',!caps.persistFields.includes(el.dataset.ttsField)));
  $('#narratorsSettings').classList.toggle('hidden',!multi);
  $('#voice').disabled=multi||(caps.customVoiceId&&Boolean($('#ttsVoiceId').value.trim()));$('#ttsVoiceId').disabled=multi;
  $$('[data-tts-model]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.ttsModel===(ttsEditingModelId||selectedTtsModel()))));
  $('#ttsVoiceNote').textContent=caps.customVoiceId?'IDs personalizados substituem a voz de catálogo. Duas vozes usam somente o catálogo.':'Vozes de catálogo e detecção automática de idioma. Ajuste o sotaque na direção da narração.';
  $('#ttsOutputNote').textContent=caps.audioFormat?'Saída nativa da API. PCM e G.711 são preparados localmente para reprodução.':'Saída padrão do modelo: PCM 24.000 Hz, preparado localmente como WAV.';
}
function currentTtsRequest(){return {text:$('#ttsTestText').value.trim(),voiceName:currentAgent.voice.preferredVoice||'Puck',systemInstruction:currentAgent.instructions.ttsSystemInstruction||'',ttsConfig:clone(currentAgent.ttsConfig||{})};}
function prepareTtsRequest(request,modelId,trace){
  const key=JSON.stringify({modelId,request});
  if(!preparedTtsRequests.has(key)){
    const payload=TtsConfig.buildPayload(request,modelId,trace);
    preparedTtsRequests.set(key,{modelId,payload,body:JSON.stringify(payload)});
    if(preparedTtsRequests.size>8)preparedTtsRequests.delete(preparedTtsRequests.keys().next().value);
  }
  if(trace&&!trace.events.some(event=>event.stage==='BUILD_PAYLOAD_START'&&event.modelId===modelId)){trace.mark('BUILD_PAYLOAD_START',{modelId,cacheHit:true});trace.mark('BUILD_PAYLOAD_END',{modelId,cacheHit:true});}
  return preparedTtsRequests.get(key);
}
function showPreparedTts(prepared){
  $('#ttsPayloadModel').textContent=prepared.modelId+' · generateContent';
  $('#ttsPayload').textContent=JSON.stringify(prepared.payload,null,2);
}
function validateTtsJson(){
  const modelId=ttsEditingModelId||selectedTtsModel(),status=$('#ttsJsonStatus');
  try{const payload=TtsConfig.validateAdvancedJson($('#ttsAdvancedJson').value,modelId);status.dataset.valid='true';status.textContent='JSON válido · '+modelId;return payload;}
  catch(error){status.dataset.valid='false';status.textContent='JSON inválido · '+error.message;return null;}
}
function highlightTtsJson(){
  const field=$('#ttsAdvancedJson'),view=$('#ttsJsonHighlight'),text=field.value,fragment=document.createDocumentFragment();
  // Coloração apenas visual: tokens viram textContent, sem HTML nem execução de código.
  const tokens=/"(?:[^"\\]|\\[\s\S])*"(\s*:)?|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g;
  let start=0;
  for(const match of text.matchAll(tokens)){
    fragment.append(document.createTextNode(text.slice(start,match.index)));
    const span=document.createElement('span');span.textContent=match[0];
    span.className=match[0][0]==='"'?(match[1]?'json-key':'json-string'):/^(true|false|null)$/.test(match[0])?'json-literal':'json-number';
    fragment.append(span);start=match.index+match[0].length;
  }
  fragment.append(document.createTextNode(text.slice(start)+'\n'));view.replaceChildren(fragment);
  view.scrollTop=field.scrollTop;view.scrollLeft=field.scrollLeft;
}
function setupTtsJson(){
  $('#ttsAdvancedJson').addEventListener('input',pullAgentFromFields);
  $('#ttsAdvancedEnabled').addEventListener('change',pullAgentFromFields);
  $('#ttsAdvancedJson').addEventListener('scroll',()=>{const field=$('#ttsAdvancedJson'),view=$('#ttsJsonHighlight');view.scrollTop=field.scrollTop;view.scrollLeft=field.scrollLeft;});
  $('#ttsJsonValidate').onclick=validateTtsJson;
  $('#ttsJsonExample').onclick=()=>{$('#ttsAdvancedJson').value=TtsConfig.getAdvancedTemplate(ttsEditingModelId||selectedTtsModel());pullAgentFromFields();};
  $('#ttsJsonReset').onclick=()=>{$('#ttsAdvancedJson').value=TtsConfig.getAdvancedTemplate(ttsEditingModelId||selectedTtsModel());$('#ttsAdvancedEnabled').checked=false;pullAgentFromFields();};
  $('#ttsJsonFormat').onclick=()=>{try{$('#ttsAdvancedJson').value=JSON.stringify(JSON.parse($('#ttsAdvancedJson').value),null,2);pullAgentFromFields();}catch{validateTtsJson();}};
  $('#ttsJsonApply').onclick=()=>{if(!validateTtsJson())return;$('#ttsAdvancedEnabled').checked=true;pullAgentFromFields();$('#ttsJsonStatus').textContent+=' · aplicado; salve o agente para persistir.';};
}
function updateTtsDiagnostics(){
  const profile=ttsEditingModelId||legacyTtsProfileModel(),config=TtsConfig.getModelConfig(currentAgent.ttsConfig,profile),modelId=selectedTtsModel(),caps=LiveConfig.caps(modelId);
  $('#ttsStylePreview').textContent=TtsConfig.buildStyle($('#ttsInstruction').value,config)||'Sem direção adicional.';
  highlightTtsJson();validateTtsJson();
  $('#ttsJsonModeNote').textContent='JSON convencional preservado como legado; não executado. Use o editor Live.';
  const box=$('#ttsCompatibility');box.replaceChildren();
  const items=[caps.displayName,'WebSocket Live','PCM Int16 LE · 24 kHz','Voz de catálogo','Transcrição de saída',...(caps.supportedThinkingLevels.length?['Thinking: '+caps.supportedThinkingLevels.join(', ')]:[]),...(caps.requiresInteractionIdle?['Finalização: interactionStatus IDLE']:[]),...(caps.shutdownDate?['Descontinuação: '+caps.shutdownDate]:[])];
  for(const label of items){const pill=document.createElement('span');pill.className='pill';pill.textContent=label;box.append(pill);}
  const events=$('#ttsEvents');events.replaceChildren();
  for(const event of TtsConfig.getCapabilities(profile).narrationEvents){const button=document.createElement('button');button.type='button';button.textContent=event.token;button.title='Inserir no texto de teste Live';button.onmousedown=e=>e.preventDefault();button.onclick=()=>{const field=$('#liveTestText');field.setRangeText(event.token,field.selectionStart,field.selectionEnd,'end');field.focus();updateLivePreview();};events.append(button);}
  updateLivePreview();
}
function renderAgentDashboard(){
  $('#agentEditingName').textContent=currentAgent.metadata.name;
  $('#agentDashboard').textContent=state.agents.activeAgentId===selectedAgentId?'Agente padrão':'';
  $('#technicalAgentName').textContent='Agente em edição · '+currentAgent.metadata.name;
}
function openAgentEditor(group){
  const mode={agentNarration:'tts',agentDictation:'stt',agentInterpretation:'interpret',agentLens:'lens',agentIdentity:'save'}[group]||group;
  showOptionsArea('agents');
  showTab('lab',mode,{focus:true});
  $('#labConfig').scrollIntoView({block:'nearest'});
}
function setupAgentNavigation(){
  $$('[data-agent-group]').forEach(button=>button.onclick=()=>openAgentEditor(button.dataset.agentGroup));
  $('#agentTtsModel').onchange=()=>switchTtsModel($('#agentTtsModel').value);
  $('#agentInterpretationModel').onchange=()=>{
    fillInterpretationThinking($('#agentInterpretationThinking').value);
    pullAgentFromFields();
  };
  $('#agentInterpretationThinking').onchange=pullAgentFromFields;

  $('#ttsTestText').addEventListener('input',updateTtsDiagnostics);
  [...Object.values(TTS_FIELDS),'speaker1Name','speaker1Voice','speaker1Style','speaker2Name','speaker2Voice','speaker2Style']
    .forEach(id=>$('#'+id).addEventListener('input',pullAgentFromFields));
  setupTtsJson();
}

function validateAgentDraft(agent){LiveConfig.buildLiveSessionConfig(LiveConfig.buildAgentLiveOptions(agent,state.audio,state.models));}

function showTab(scope, key, {focus=false}={}){
  const tabs=$$('[data-'+scope+']'),tab=tabs.find(button=>button.getAttribute('data-'+scope)===key);
  if(!tab)return;
  for(const button of tabs){
    const selected=button===tab,panel=document.getElementById(button.getAttribute('aria-controls'));
    button.classList.toggle('active',selected);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
    panel.hidden=!selected;
    if(scope==='tab')panel.classList.toggle('active',selected);
  }
  if(scope==='lab'){
    $('#labConfig').dataset.tone=key;
    if(key!=='save'&&key!=='translation')showTab('test',key);
    if(currentAgent&&!agentRestoring)stashAgentDraft();
  }
  if(scope==='test'){
    $('#labTest').dataset.tone=key;
    renderTestState();
  }
  if(focus)tab.focus();
}
function showOptionsArea(area){
  if(['agents','activity','technical'].includes(area))showTab('workspace',area);
  else if(area==='sttRecognition'){
    showTab('workspace','agents');
    showTab('lab','stt');
  }
  else if($$('[data-tab]').some(tab=>tab.dataset.tab===area)){
    showTab('workspace','technical');
    showTab('tab',area);
  }
}
function initTabs(){
  for(const scope of ['workspace','lab','test','activity','tab']){
    const tabs=$$('[data-'+scope+']');
    tabs.forEach((button,index)=>{
      const key=node=>node.getAttribute('data-'+scope);
      button.onclick=()=>showTab(scope,key(button));
      button.onkeydown=event=>{
        const offsets={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1};
        const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:
          (index+offsets[event.key]+tabs.length)%tabs.length;
        if(!Number.isInteger(next))return;
        event.preventDefault();
        showTab(scope,key(tabs[next]),{focus:true});
      };
    });
  }
  $$('[data-options-area]').forEach(control=>control.onclick=event=>{
    event.preventDefault();
    showOptionsArea(control.dataset.optionsArea);
    const target=control.getAttribute('href');
    if(target?.startsWith('#'))document.getElementById(target.slice(1))?.scrollIntoView({block:'start'});
  });
  showOptionsArea(location.hash.slice(1));
}
function renderGlobalSummaries(){
  const summarize=(selector,entries)=>{const box=$(selector);if(!box)return;box.replaceChildren();for(const [label,value]of entries){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=String(value);box.append(dt,dd);}};
  summarize('#globalAudioSummary',[['Modelo TTS padrão',modelName(state.models.livePrimary?.tts||LiveConfig.DEFAULTS.ttsModelId)],['Voz global',state.audio.preferredVoice],['Volume padrão',Math.round(state.audio.volume*100)+'%'],['Velocidade padrão',state.audio.rateMultiplier+'×'],['Pitch padrão',state.audio.pitchMultiplier+'×'],['Amostragem',state.audio.sampleRate+' Hz'],['Reprodução automática',state.audio.autoPlay?'Ativa':'Desativada']]);
  summarize('#lensGlobalSummary',[['Lens',modelName(LiveConfig.DEFAULTS.lensModelId)],['Tradução',modelName(state.models.translationModelId||PageInterpretation.TRANSLATION_MODELS[0])],['Geral padrão',modelName(state.models.generalModelId)]]);
  const general=$('#generalPreferences');if(general)general.textContent='Preferências atuais: tema '+state.ui.theme+' · injeção automática '+(state.ui.autoInject?'ativa':'desativada')+'. Os ajustes funcionais estão distribuídos nas áreas ao lado.';
}
function fillSelect(el,ids,selected){el.innerHTML='';ids.forEach(id=>el.add(new Option(modelName(id),id)));if(selected&&!ids.includes(selected))el.add(new Option(selected+' (personalizado)',selected));el.value=selected||ids[0]}
function fillInterpretationThinking(level){
 const model=$('#agentInterpretationModel').value||PageInterpretation.MODEL;
 const levels=PageInterpretation.INTERPRETATION_MODELS[model];
 fillSelect($('#agentInterpretationThinking'),levels,levels.includes(level)?level:levels[0]);
}
function initModelSelects(){
 const tts=LiveConfig.eligibleModels('tts'),stt=LiveConfig.eligibleModels('stt');
 const vision=[...CHAINS.vision],general=[...CHAINS.general],preferences=currentAgent.modelPreferences;
 const translation=PageInterpretation.TRANSLATION_MODELS;
 fillSelect($('#globalTts'),tts,tts.includes(state.models.livePrimary?.tts)?state.models.livePrimary.tts:tts[0]);
 fillSelect($('#globalStt'),stt,stt.includes(state.models.livePrimary?.stt)?state.models.livePrimary.stt:stt[0]);
 fillSelect($('#globalVision'),translation,translation.includes(state.models.translationModelId)?state.models.translationModelId:translation[0]);
 fillSelect($('#agentInterpretationModel'),Object.keys(PageInterpretation.INTERPRETATION_MODELS),PageInterpretation.interpretationModels(currentAgent)[0]);
 fillInterpretationThinking(preferences.interpretationThinkingLevel);
 const live=LiveConfig.migrateAgent(currentAgent,state.models).live;
 fillSelect($('#agentTtsModel'),tts,live.preferredModel);
 fillSelect($('#agentSttModel'),stt,live.stt.preferredModel);
 fillSelect($('#agentVisionModel'),vision,preferences.visionModelId||state.models.visionModelId);
 fillSelect($('#agentGeneralModel'),general,preferences.generalModelId||state.models.generalModelId);
}
const agentDrafts = new Map();
const AGENT_DRAFT_PREFIX = 'agentLabDraft:';
const NEW_AGENT_DRAFT_KEY = AGENT_DRAFT_PREFIX+'new';
const draftFingerprints = new Map();
const draftWrites = new Map();
let draftTimer, newAgentTab;
let agentBaseline = '', agentOriginal = null, agentWritePending = false, newAgentDraftId = null, agentRestoring = false;

function agentDraftKey(id){
 return id===newAgentDraftId?NEW_AGENT_DRAFT_KEY:AGENT_DRAFT_PREFIX+id;
}
function agentFingerprint(agent){
 return JSON.stringify(agent,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
}
function queueAgentDraft(key,draft){
 const fingerprint=draft?JSON.stringify(draft):null;
 if((draftFingerprints.get(key)??null)===fingerprint)return;
 if(fingerprint===null)draftFingerprints.delete(key);
 else draftFingerprints.set(key,fingerprint);
 draftWrites.set(key,draft);
 // Keep a synchronous checkpoint until the batched extension storage write is acknowledged.
 try{globalThis.localStorage?.setItem(key,fingerprint??'null');}
 catch{void flushAgentDrafts();return;}
 draftTimer??=setTimeout(flushAgentDrafts,240);
}
async function flushAgentDrafts(){
 clearTimeout(draftTimer);
 draftTimer=undefined;
 if(!draftWrites.size)return;
 const changes=[...draftWrites];
 draftWrites.clear();
 const updates=Object.fromEntries(changes.filter(([,draft])=>draft));
 const removals=changes.filter(([,draft])=>!draft).map(([key])=>key);
 try{
  // All writes are submitted before yielding, including when the page is being closed.
  await Promise.all([
   Object.keys(updates).length?chrome.storage.local.set(updates):null,
   removals.length?chrome.storage.local.remove(removals):null,
  ]);
  for(const [key,draft] of changes){
   if(globalThis.localStorage?.getItem(key)===(draft?JSON.stringify(draft):'null'))localStorage.removeItem(key);
  }
 }catch{
  for(const [key,draft] of changes){
   if((draftFingerprints.get(key)??null)===(draft?JSON.stringify(draft):null)&&!draftWrites.has(key))draftWrites.set(key,draft);
  }
  $('#agentDraftStatus').textContent='Não foi possível gravar o rascunho no armazenamento local.';
  return;
 }
 if(!draftWrites.size)$('#agentDraftStatus').textContent='';
}
function restoreAgentDrafts(entries){
 const validTabs=new Set($$('[data-lab]').map(button=>button.dataset.lab));
 const saved=new Map(allAgents().map(agent=>[agent.metadata.id,agent]));
 for(const [key,draft] of entries){
  if(!draft||typeof draft!=='object')continue;
  const tab=validTabs.has(draft.tab)?draft.tab:undefined;
  const id=key===NEW_AGENT_DRAFT_KEY?draft.agent?.metadata?.id:key.slice(AGENT_DRAFT_PREFIX.length);
  const stored=saved.get(id);
  if(key===NEW_AGENT_DRAFT_KEY){
   if(!id){newAgentTab=tab;continue;}
   if(stored)queueAgentDraft(key,null);
   else newAgentDraftId=id;
  }
  if(!draft.agent?.metadata||agentFingerprint(stored)===agentFingerprint(draft.agent)){
   if(stored&&tab)agentDrafts.set(id,{tab});
   continue;
  }
  const restored={...draft,...(tab?{tab}:{}),original:stored?(draft.original||stored):null};
  agentDrafts.set(id,restored);
  if(key===NEW_AGENT_DRAFT_KEY&&stored)queueAgentDraft(agentDraftKey(id),restored);
 }
}
function captureAgentDraftUi(){
 const savedFields={
  agentName:currentAgent.metadata.name,
  agentDescription:currentAgent.metadata.description,
  agentIcon:currentAgent.metadata.icon,
  agentVocabulary:currentAgent.live.stt.customVocabulary.join('\n'),
  liveJson:typeof currentAgent.live.advancedJson==='string'?currentAgent.live.advancedJson:
   currentAgent.live.advancedJson?JSON.stringify(currentAgent.live.advancedJson,null,2):'',
 };
 const fields=Object.fromEntries(Object.entries(savedFields).flatMap(([id,value])=>{
  const raw=$('#'+id).value;
  return raw===value?[]:[[id,raw]];
 }));
 const choiceStates=Object.fromEntries([...choices].flatMap(([id,choice])=>{
  const snapshot=choice.snapshot();
  return snapshot?[[id,snapshot]]:[];
 }));
 return {...(Object.keys(fields).length?{fields}:{}),...(Object.keys(choiceStates).length?{choices:choiceStates}:{})};
}

function setupAgentIconChoices(){
 const group=$('#agentIconChoices');
 for(const [id,[label]] of Object.entries(AGENT_ICONS)){
  const button=document.createElement('button');
  button.type='button';
  button.dataset.icon=id;
  button.title=label;
  button.setAttribute('aria-label',label);
  renderAgentIcon(button,id);
  button.onclick=()=>{$('#agentIcon').value=id;pullAgentFromFields();};
  group.append(button);
 }
}

const AGENT_CAROUSEL_CENTER = 3;
const NEW_AGENT_CARD = {id:'', name:'Novo', color:'#7dd3fc'};
function captureAgentPositions(track,key){
 return new Map([...track.children].filter(item=>item.offsetWidth).map(item=>{
  const rect=item.getBoundingClientRect();
  return [item.dataset[key],{center:rect.x+rect.width/2,width:rect.width}];
 }));
}
function animateAgentPositions(track,key,positions,{entryOffset=0,cycleWidth=0}={}){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const shifts=[...track.children].filter(item=>item.offsetWidth).map(item=>{
  const rect=item.getBoundingClientRect(),previous=positions.get(item.dataset[key]);
  let shift=previous?previous.center-rect.x-rect.width/2:entryOffset;
  // Keep swatches that wrap around from crossing the whole palette.
  if(cycleWidth)shift-=Math.round(shift/cycleWidth)*cycleWidth;
  return [item,shift,previous?previous.width/rect.width:1,!previous];
 });
 for(const [item,shift,scale,entering] of shifts){
  if(Math.abs(shift)<1&&Math.abs(scale-1)<.01&&!entering)continue;
  const frames=cycleWidth
   ? [{'--swatch-shift':shift+'px',scale},{'--swatch-shift':'0px',scale:1}]
   : [{translate:shift+'px',scale,opacity:entering?0:1},{translate:'0px',scale:1,opacity:1}];
  const slide=item.animate(frames,
   {duration:260,easing:'cubic-bezier(.22,.73,.22,1)'});
  slide.id='agent-carousel-slide';
 }
}
function cancelAgentSlides(track){
 for(const slide of track.getAnimations({subtree:true})){
  if(slide.id==='agent-carousel-slide')slide.cancel();
 }
}
function bindCarouselDrag(track,{key,pitch,move,enabled=()=>true,maxSteps=1,dragProperty='translate'}){
 let drag=null,suppressClick=false;
 function distance(event){return event.clientX-drag.x;}
 function reset(event,commit){
  if(drag?.id!==event.pointerId)return;
  const delta=distance(event);
  const dragging=track.hasAttribute('data-dragging');
  const moved=commit&&dragging&&Math.abs(delta)>=Math.min(32,drag.pitch/2);
  const steps=Math.min(maxSteps,Math.max(1,Math.round(Math.abs(delta*.8)/drag.pitch)));
  const positions=dragging?captureAgentPositions(track,key):null;
  drag=null;
  track.style.removeProperty(dragProperty);
  track.removeAttribute('data-dragging');
  suppressClick=dragging;
  if(moved)move(-Math.sign(delta)*steps,true,positions);
  else if(dragging){
   cancelAgentSlides(track);
   animateAgentPositions(track,key,positions,{
    cycleWidth:dragProperty==='--palette-drag'?pitch()*track.children.length:0,
   });
  }
 }
 track.onpointerdown=event=>{
  if(!event.isPrimary||event.button!==0||!enabled())return;
  suppressClick=false;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,pitch:pitch()};
  if(event.target===track)track.focus({preventScroll:true});
 };
 track.onpointermove=event=>{
  if(drag?.id!==event.pointerId)return;
  const delta=distance(event);
  if(!track.hasAttribute('data-dragging')){
   if(Math.abs(delta)<8||Math.abs(delta)<=Math.abs(event.clientY-drag.y))return;
   track.setPointerCapture(event.pointerId);
   track.dataset.dragging='';
  }
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const limit=drag.pitch*maxSteps;
   track.style.setProperty(dragProperty,clamp(delta*.8,-limit,limit,0)+'px');
  }
 };
 track.onpointerup=event=>reset(event,true);
 track.onpointercancel=event=>reset(event,false);
 track.onlostpointercapture=event=>{if(event.target===track)reset(event,false);};
 track.addEventListener('click',event=>{
  if(!suppressClick||event.detail===0)return;
  suppressClick=false;
  event.stopPropagation();
 },{capture:true});
}
function setupAgentCarousel(){
 const track=$('#agentCarouselTrack');
 const pitch=()=>track.children[AGENT_CAROUSEL_CENTER+1].offsetLeft-track.children[AGENT_CAROUSEL_CENTER].offsetLeft;
 function choose(card,{focus=false,positions=captureAgentPositions(track,'agentId')}={}){
  if(agentWritePending||card.getAttribute('aria-pressed')==='true')return;
  const offset=[...track.children].indexOf(card)-AGENT_CAROUSEL_CENTER;
  const id=card.dataset.agentId;
  cancelAgentSlides(track);
  if(id)selectAgent(id);
  else newAgentDraft();
  animateAgentPositions(track,'agentId',positions,{entryOffset:pitch()*Math.sign(offset)});
  if(focus)track.children[AGENT_CAROUSEL_CENTER].focus({preventScroll:true});
 }
 function move(step,focus=false,positions){choose(track.children[AGENT_CAROUSEL_CENTER+step],{focus,positions});}
 for(let slot=0;slot<7;slot++){
  const card=document.createElement('button');
  card.type='button';
  card.className='agent-carousel-card';
  const icon=document.createElement('span');
  icon.className='agent-carousel-icon';
  const name=document.createElement('span');
  name.className='agent-carousel-name';
  card.append(icon,name);
  card.onclick=()=>choose(card,{focus:true});
  track.append(card);
 }
 $('#agentCarousel').onkeydown=event=>{
  const step={ArrowLeft:-1,ArrowRight:1}[event.key];
  if(!step)return;
  event.preventDefault();
  move(step,true);
 };
 bindCarouselDrag(track,{key:'agentId',pitch,move,enabled:()=>!agentWritePending});
}
function renderAgentCarousel(){
 const stored=allAgents();
 const storedIds=new Set(stored.map(agent=>agent.metadata.id));
 const unwritten=new Map([...agentDrafts].filter(([,draft])=>draft.agent).map(([id,draft])=>[id,draft.agent]));
 unwritten.set(selectedAgentId,currentAgent);
 const drafts=[...unwritten].filter(([id])=>!storedIds.has(id)&&id!==newAgentDraftId).map(([,agent])=>agent);
 const entries=[NEW_AGENT_CARD,...stored.concat(drafts).map(agent=>{
  const id=agent.metadata.id;
  if(id===selectedAgentId)return currentAgent.metadata;
  return agentDrafts.get(id)?.agent?.metadata||agent.metadata;
 })];
 const editing=selectedAgentId===newAgentDraftId?'':selectedAgentId;
 const center=entries.findIndex(agent=>agent.id===editing);
 const track=$('#agentCarouselTrack');
 for(const [slot,card] of [...track.children].entries()){
  const index=(center+slot-AGENT_CAROUSEL_CENTER+entries.length)%entries.length;
  const {id,name,color,isBuiltIn,icon}=entries[index];
  const selected=slot===AGENT_CAROUSEL_CENTER;
  card.dataset.agentId=id;
  card.disabled=agentWritePending;
  card.tabIndex=selected?0:-1;
  card.setAttribute('aria-pressed',String(selected));
  const borderColor=isBuiltIn?'#a78bfa':/^#[0-9a-f]{6}$/i.test(color)?color:'#7dd3fc';
  card.style.setProperty('--agent-color',borderColor);
  card.title=name;
  renderAgentIcon(card.children[0],id?icon:'Plus');
  card.children[1].textContent=name;
 }
}
const playbackFields = {
 ambience:['ambience','none'],
 rate:['rateMultiplier',1,.5,2], pitch:['pitchMultiplier',1,.5,2], volume:['volume',1,0,1],
 bass:['bass',0,-10,10], mid:['mid',0,-10,10], treble:['treble',0,-10,10],
 ambienceIntensity:['ambienceIntensity',30,0,100],
};
const boundPlayback = new Map();
function bindCurrentAgentToFields(ui={}){
 const {metadata,instructions}=currentAgent;
 for(const [key,id] of Object.entries({name:'agentName',category:'agentCategory',icon:'agentIcon',color:'agentColor',description:'agentDescription'})){
  const field=$('#'+id);
  const value=metadata[key]??({category:'custom',icon:'Bot',color:'#3b82f6'}[key]||'');
  if(field.tagName==='SELECT'&&![...field.options].some(option=>option.value===value))field.add(new Option(value,value));
  field.value=value;
 }
 $('#sttInstruction').value=instructions.sttFormattingInstruction||'';
 $('#lensInstruction').value=instructions.lensInspectionInstruction;
 $('#lensReadingInstruction').value=instructions.lensReadingInstruction;
 $('#pageInterpretationDirection').value=PageInterpretation.normalizeDirection(instructions.pageInterpretationDirection);
 for(const [id,[key,fallback,min,max]] of Object.entries(playbackFields)){
  const field=$('#'+id),stored=currentAgent.voice[key],value=stored??state.audio?.[key]??fallback;
  if(min!==undefined){
   const low=id==='pitch'?0.2:min,high=id==='pitch'?3:max;
   const compatible=typeof value==='number'&&value>=low&&value<=high;
   field.min=compatible?Math.min(min,value):min;
   field.max=compatible?Math.max(max,value):max;
   const step=id==='ambienceIntensity'?5:['bass','mid','treble'].includes(id)?1:.05;
   const increments=(value-Number(field.min))/step;
   field.step=compatible&&Math.abs(increments-Math.round(increments))>1e-6?'any':step;
  }
  field.value=value;
  boundPlayback.set(id,{stored,initial:field.value});
 }
 syncDirectionControls(currentAgent,false);
 syncSelectionInterpretation(currentAgent,false);
 bindTtsFields();
 initModelSelects();
 renderLiveEditor();
 for(const [id,choice] of choices)choice.reset(ui.choices?.[id]);
 for(const [id,value] of Object.entries(ui.fields||{}))$('#'+id).value=value;
 updateRangeLabels();
}
function pullAgentFromFields(){
 currentAgent.live=LiveConfig.migrateAgent(currentAgent,state.models).live;
 const {metadata,instructions,voice,modelPreferences}=currentAgent;
 metadata.name=$('#agentName').value.trim()||'Agente sem nome';
 metadata.category=$('#agentCategory').value;
 metadata.icon=$('#agentIcon').value.trim()||'Bot';
 metadata.color=$('#agentColor').value;
 metadata.description=$('#agentDescription').value.trim();
 instructions.sttFormattingInstruction=$('#sttInstruction').value;
 instructions.lensInspectionInstruction=$('#lensInstruction').value;
 instructions.lensReadingInstruction=$('#lensReadingInstruction').value;
 instructions.pageInterpretationDirection=PageInterpretation.normalizeDirection($('#pageInterpretationDirection').value);
 voice.preferredVoice=$('#voice').value;
 for(const [id,[key,fallback,min,max]] of Object.entries(playbackFields)){
  const field=$('#'+id),original=boundPlayback.get(id);
  if(original&&field.value===original.initial){
   if(original.stored===undefined)delete voice[key];
   else voice[key]=original.stored;
  }else{
   voice[key]=min===undefined?field.value:clamp(field.value,Number(field.min||min),Number(field.max||max),fallback);
  }
 }
 currentAgent.live.preferredModel=$('#liveModel').value||currentAgent.live.preferredModel;
 currentAgent.live.stt.preferredModel=$('#liveSttModel').value||currentAgent.live.stt.preferredModel;
 const interpretationModel=$('#agentInterpretationModel').value;
 const interpretationThinking=$('#agentInterpretationThinking').value;
 if(modelPreferences.interpretationModelId||interpretationModel!==PageInterpretation.MODEL||interpretationThinking!=='LOW'){
  modelPreferences.interpretationModelId=interpretationModel;
  modelPreferences.interpretationThinkingLevel=interpretationThinking;
 }
 modelPreferences.visionModelId=$('#agentVisionModel').value;
 modelPreferences.generalModelId=$('#agentGeneralModel').value;
 syncDirectionControls(currentAgent,true);
 syncSelectionInterpretation(currentAgent,true);
 pullTtsFields();
 updateRangeLabels();
 updateAgentEditor();
}
function stashAgentDraft(){
 if(!currentAgent||agentRestoring)return false;
 const tab=$('#labConfig').dataset.tone;
 const ui=captureAgentDraftUi();
 const dirty=agentFingerprint(currentAgent)!==agentBaseline||Object.keys(ui).length>0;
 const draft=dirty?{tab,agent:clone(currentAgent),baseline:agentBaseline,original:agentOriginal,ui}:
  (selectedAgentId!==newAgentDraftId||tab!=='tts')?{tab}:null;
 if(draft)agentDrafts.set(selectedAgentId,draft);
 else agentDrafts.delete(selectedAgentId);
 queueAgentDraft(agentDraftKey(selectedAgentId),draft);
 return dirty;
}
function selectAgent(id,{stash=true}={}){
 if(stash)stashAgentDraft();
 const draft=agentDrafts.get(id);
 const stored=allAgents().find(agent=>agent.metadata.id===id);
 const source=draft?.agent||stored||DEFAULT_AGENTS[0];
 selectedAgentId=source.metadata.id;
 currentAgent=LiveConfig.migrateAgent(source,state.models);
 currentAgent.modelPreferences??={};
 currentAgent.voice??={};
 agentOriginal=draft?.agent&&agentFingerprint(draft.original)!==agentFingerprint(stored)?draft.original:stored||null;
 isCustom=!(stored||source).metadata.isBuiltIn;
 agentRestoring=true;
 try{
  bindCurrentAgentToFields(draft?.ui);
  pullAgentFromFields();
  agentBaseline=draft?.baseline??agentFingerprint(currentAgent);
  if(draft?.tab)showTab('lab',draft.tab);
 }finally{agentRestoring=false;}
 updateAgentEditor();
 $('#agentStatus').textContent='';
}
function updateAgentEditor(){
 if(agentRestoring)return;
 const saved=Boolean(agentOriginal);
 const isDefault=state.agents.activeAgentId===selectedAgentId;
 const dirty=stashAgentDraft();
 $('#agentDirty').dataset.dirty=String(dirty);
 $('#agentDirty').textContent=dirty?'Alterações não salvas no agente':'';
 $('#agentKind').textContent=!saved?'Rascunho':isCustom?'Personalizado':'De fábrica';
 $('#agentSaveHint').textContent=!saved?'Salve para disponibilizar o agente no navegador.':
  isCustom?'Salvar atualiza esta persona.':'Use Salvar como novo para guardar uma personalização deste agente de fábrica.';
 $('#deleteAgent').classList.toggle('hidden',!isCustom||!saved);
 const unavailable={saveAgent:!isCustom,saveAsNew:!saved,discardAgentDraft:!dirty,makeDefault:!saved||isDefault,deleteAgent:!saved||!isCustom};
 for(const [id,disabled] of Object.entries(unavailable))$('#'+id).disabled=agentWritePending||disabled;
 for(const button of $('#agentIconChoices').children){
  button.setAttribute('aria-pressed',String(button.dataset.icon===currentAgent.metadata.icon));
 }
 renderColors();
 renderAgentCarousel();
 renderAgentDashboard();
 updateSttTransformationState();
 renderAgentInstructions();
}
function updateRangeLabels(){$('#rateValue').textContent=Number($('#rate').value||1).toFixed(2)+'x';$('#pitchValue').textContent=Number($('#pitch').value||1).toFixed(2)+'x';$('#volumeValue').textContent=Math.round(Number($('#volume').value||0)*100)+'%';$('#bassValue').textContent=(Number($('#bass').value)>0?'+':'')+$('#bass').value+' dB';$('#midValue').textContent=(Number($('#mid').value)>0?'+':'')+$('#mid').value+' dB';$('#trebleValue').textContent=(Number($('#treble').value)>0?'+':'')+$('#treble').value+' dB';$('#ambienceValue').textContent=$('#ambienceIntensity').value+'%'}
function renderColors(){
 const box=$('#colorPresets'),input=$('#agentColor');
 const legacyColors=[agentOriginal?.metadata.color,input.value].filter(color=>/^#[0-9a-f]{6}$/i.test(color));
 const colors=[...new Set([...COLORS,...legacyColors])];
 const selected=Math.max(0,colors.indexOf(input.value));
 const half=Math.floor(colors.length/2);
 if(box.children.length!==colors.length||colors.some((color,index)=>box.children[index].dataset.value!==color)){
  cancelAgentSlides(box);
  box.replaceChildren(...colors.map(color=>{
   const button=document.createElement('button');
   button.type='button';
   button.dataset.value=color;
   button.style.setProperty('--swatch',color);
   button.title=color;
   button.setAttribute('aria-label','Selecionar cor '+color);
   return button;
  }));
 }else if(box.children[selected].getAttribute('aria-pressed')==='true')return;
 for(const [index,button] of [...box.children].entries()){
  const slot=(index-selected+half+colors.length)%colors.length-half;
  button.style.setProperty('--swatch-slot',slot);
  button.tabIndex=slot===0?0:-1;
  button.setAttribute('aria-pressed',String(slot===0));
 }
}
function setupColorCarousel(){
 const box=$('#colorPresets'),input=$('#agentColor');
 const pitch=()=>parseFloat(getComputedStyle(box).getPropertyValue('--palette-step'));
 function choose(button,focus,positions=captureAgentPositions(box,'value')){
  if(button.dataset.value!==input.value){
   const cycleWidth=pitch()*box.children.length;
   cancelAgentSlides(box);
   input.value=button.dataset.value;
   pullAgentFromFields();
   animateAgentPositions(box,'value',positions,{cycleWidth});
  }
  if(focus)box.querySelector('[aria-pressed=true]').focus({preventScroll:true});
 }
 function move(step,focus,positions){
  const buttons=[...box.children],index=buttons.findIndex(button=>button.getAttribute('aria-pressed')==='true');
  choose(buttons[(index+step+buttons.length)%buttons.length],focus,positions);
 }
 for(const button of $$('[data-palette-step]'))button.onclick=()=>move(Number(button.dataset.paletteStep),false);
 box.closest('.agent-palette-carousel').onkeydown=event=>{
  const step={ArrowLeft:-1,ArrowRight:1}[event.key];
  if(!step)return;
  event.preventDefault();
  move(step,true);
 };
 box.onclick=event=>{
  const button=event.target.closest('button[data-value]');
  if(button)choose(button,true);
 };
 bindCarouselDrag(box,{key:'value',pitch,move,maxSteps:4,dragProperty:'--palette-drag'});
}
function newAgentDraft({stash=true}={}){
 newAgentDraftId??='custom-'+crypto.randomUUID();
 if(newAgentDraftId===selectedAgentId)return;
 const draft=agentDrafts.get(newAgentDraftId);
 if(!draft?.agent){
  const agent={
   metadata:{id:newAgentDraftId,name:'Novo agente',description:'',category:'custom',icon:'Bot',color:'#3b82f6',isBuiltIn:false,version:1},
   instructions:{ttsSystemInstruction:'',sttFormattingInstruction:'',lensInspectionInstruction:'',lensReadingInstruction:LiveConfig.DEFAULT_LENS_READING,pageInterpretationDirection:''},
   voice:{preferredVoice:state.audio.preferredVoice},modelPreferences:{},ttsConfig:{},
  };
  agentDrafts.set(newAgentDraftId,{agent,original:null,tab:draft?.tab||newAgentTab||'tts'});
  newAgentTab=undefined;
 }
 selectAgent(newAgentDraftId,{stash});
}
function clearAgentDraft(id,{keepTab=false}={}){
 const draft=keepTab?{tab:$('#labConfig').dataset.tone}:null;
 if(draft)agentDrafts.set(id,draft);
 else agentDrafts.delete(id);
 queueAgentDraft(agentDraftKey(id),draft);
}
async function discardAgentDraft(){
 if(agentWritePending||!stashAgentDraft()||!confirm('Descartar as alterações deste rascunho?'))return;
 const id=selectedAgentId;
 if(id===newAgentDraftId){
  clearAgentDraft(id);
  newAgentDraftId=null;
  newAgentDraft({stash:false});
 }else{
  const saved=allAgents().some(agent=>agent.metadata.id===id);
  clearAgentDraft(id,{keepTab:saved});
  selectAgent(saved?id:state.agents.activeAgentId,{stash:false});
 }
 await flushAgentDrafts();
 $('#agentStatus').textContent='Rascunho descartado.';
}
let agentStorageVersion=0;
async function writeAgent(action){
 if(agentWritePending||action==='save'&&!isCustom||action==='copy'&&!agentOriginal)return;
 const id=selectedAgentId;
 const draftSnapshot=agentFingerprint(currentAgent);
 const uiSnapshot=JSON.stringify(captureAgentDraftUi());
 const expected=agentOriginal;
 let agent;
 try{
  if(action==='delete'&&!confirm('Excluir o agente personalizado “'+currentAgent.metadata.name+'”?'))return;
  const operation=action==='save'&&!expected?'create':action;
  if(['save','copy','create'].includes(operation)){
   agent=clone(currentAgent);
   agent.metadata.isBuiltIn=false;
   if(operation==='copy'){
    agent.metadata.id='custom-'+crypto.randomUUID();
    if(currentAgent.metadata.isBuiltIn&&agent.metadata.name===expected.metadata.name)
     agent.metadata.name+=' (cópia)';
   }
   validateAgentDraft(agent);
  }
  agentWritePending=true;
  updateAgentEditor();
  const version=agentStorageVersion;
  const reply=await chrome.runtime.sendMessage({type:'OPTIONS_AGENT_WRITE',payload:{action:operation,id,agent,expected:operation==='save'||action==='delete'?expected:undefined}});
  if(!reply?.success)throw Error(reply?.error||'Falha ao atualizar o agente.');
  if(version===agentStorageVersion)state.agents=deepMerge(DEFAULTS.agents,reply.agents);
  const unchanged=agentFingerprint(currentAgent)===draftSnapshot&&JSON.stringify(captureAgentDraftUi())===uiSnapshot;
  if(operation==='save'||operation==='create'){
   clearAgentDraft(id,{keepTab:id!==newAgentDraftId});
   if(id===newAgentDraftId)newAgentDraftId=null;
   if(unchanged)selectAgent(id,{stash:false});
   else{
    agentOriginal=clone(agent);
    agentBaseline=draftSnapshot;
   }
  }else if(action==='copy'){
   if(unchanged)clearAgentDraft(id,{keepTab:true});
   selectAgent(agent.metadata.id,{stash:!unchanged});
  }else if(action==='delete'){
   clearAgentDraft(id);
   selectAgent(state.agents.activeAgentId,{stash:false});
  }
  updateAgentEditor();
  await flushAgentDrafts();
  $('#storageBadge').textContent='Armazenamento local · '+state.agents.customAgents.length+' personalizados';
  $('#agentStatus').textContent={save:'Alterações salvas.',create:'Agente salvo.',copy:'Agente salvo.',delete:'Agente excluído.',default:'Agente definido como padrão.'}[operation];
 }catch(error){
  $('#agentStatus').textContent=error.message;
 }finally{
  agentWritePending=false;
  updateAgentEditor();
 }
}
function setupAgentBindings(){
 for(const id of ['agentName','agentCategory','agentIcon','agentColor','agentDescription','ttsInstruction','sttInstruction','lensInstruction','lensReadingInstruction','pageInterpretationDirection','voice','ambience','rate','pitch','volume','bass','mid','treble','ambienceIntensity','agentSttModel','agentVisionModel','agentGeneralModel']){
  $('#'+id).addEventListener('input',pullAgentFromFields);
 }
 for(const [id,action] of Object.entries({saveAgent:'save',saveAsNew:'copy',deleteAgent:'delete',makeDefault:'default'})){
  $('#'+id).onclick=()=>writeAgent(action);
 }
 $('#discardAgentDraft').onclick=discardAgentDraft;
}
function b64ToBytes(b64){const clean=b64.replace(/^data:[^,]+,/,'').replace(/\s/g,'');if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(clean);const bin=atob(clean);const u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u}
function pcmToWav(pcm,sampleRate=24000){const out=new Uint8Array(44+pcm.length),v=new DataView(out.buffer),w=(o,s)=>{for(let i=0;i<s.length;i++)out[o+i]=s.charCodeAt(i)};w(0,'RIFF');v.setUint32(4,36+pcm.length,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,pcm.length,true);out.set(pcm,44);return out}
async function readResponse(res,label){const text=await res.text();let data=null;try{data=text?JSON.parse(text):null}catch{throw new Error(label+' retornou resposta não-JSON ('+(res.headers.get('content-type')||'sem content-type')+'): '+text.slice(0,240))}if(!res.ok){const msg=data?.error?.message||data?.message||text.slice(0,400)||res.statusText;throw new Error('HTTP '+res.status+': '+msg)}return data}
function orderChain(preferred,chain){const arr=[...chain];if(preferred){if(arr.includes(preferred))return [preferred,...arr.filter(x=>x!==preferred)];return [preferred,...arr]}return arr}
async function synthesizeCurrent(){
  pullAgentFromFields();
  const text=$('#ttsTestText').value.trim(),keys=getTtsApiKeys(state.api);
  if(!keys.length)throw new Error('Configure sua chave Gemini primeiro.');
  if(keys.length>9)throw new Error('Informe no máximo 9 chaves para a rotação Gemini.');
  if(!text)throw new Error('Digite um texto para testar.');
  return startLiveTtsPreview(text);
}
async function refreshTtsRanking(){
  try{
    const response=await chrome.runtime.sendMessage({type:'TTS_RANKING_GET',payload:{preferredModel:selectedTtsModel()}});
    if(!response?.success)throw new Error(response?.error||'Ranking indisponível.');
    const labels={'HEALTHY':'OK','UNKNOWN':'Sem histórico','TRANSIENT':'Transitório','QUOTA':'QUOTA','MODEL':'Modelo/permissão','AUTH':'Credencial'};
    $('#ttsRankingRows').innerHTML=(response.ranking||[]).map((pair,index)=>{const remaining=Math.max(0,pair.cooldownUntil-Date.now());return '<tr><td>'+(index+1)+'</td><td>'+esc(modelName(pair.model))+'</td><td>key#'+pair.keyIndex+'</td><td>'+esc(labels[pair.healthState]||pair.healthState)+(pair.lastHttpStatus&&pair.healthState!=='HEALTHY'?' ('+pair.lastHttpStatus+')':'')+'</td><td>'+(pair.latencyEma==null?'—':(pair.latencyEma/1000).toFixed(2)+' s')+'</td><td>'+(pair.lastUsedAt?esc(new Date(pair.lastUsedAt).toLocaleString()):'—')+'</td><td>'+(remaining?Math.ceil(remaining/1000)+' s':'—')+'</td></tr>';}).join('');
    $('#ttsRankingStatus').textContent=(response.ranking||[]).length+' pares; prioridade fixa entre modelos, aprendizado apenas entre chaves.';
  }catch(error){$('#ttsRankingStatus').textContent=error.message;}
}
function setupTtsRanking(){
  $('#ttsRankingRefresh').onclick=()=>refreshTtsRanking();
  $('#ttsRankingReset').onclick=async()=>{const response=await chrome.runtime.sendMessage({type:'TTS_RANKING_RESET'});if(!response?.success){$('#ttsRankingStatus').textContent=response?.error||'Falha ao resetar.';return;}await refreshTtsRanking();$('#ttsRankingStatus').textContent='Aprendizado TTS resetado. Chaves e configurações preservadas.';};
  chrome.storage.onChanged?.addListener((changes,area)=>{if(area==='local'&&(changes[TtsAdaptive.STORAGE_KEY]||changes.api))void refreshTtsRanking();});
  void refreshTtsRanking();
}
async function readTtsResponse(response,modelId,trace,controller){
  let limit;
  const terminal=response.status===400||response.status===422;
  try{
    const raw=terminal?await Promise.race([response.text(),new Promise((_,reject)=>{limit=setTimeout(()=>{const error=new Error('HTTP '+response.status+': payload inválido; body de erro não concluído em 250 ms.');error.httpStatus=response.status;controller.abort(error);reject(error);},250);})]):await response.text();
    trace.mark('HTTP_BODY_END');trace.mark('PARSE_START');
    let data;try{data=JSON.parse(raw.replace(/^\uFEFF/,''));}catch(error){if(response.ok)throw new Error('Resposta TTS não-JSON ('+response.status+').');}
    trace.mark('PARSE_END');
    if(!response.ok||data?.error){const error=new Error('HTTP '+response.status+': '+(data?.error?.message||raw.slice(0,400)));error.httpStatus=response.status;error.retryAfter=response.headers.get('retry-after')||data?.error?.details?.find(detail=>detail.retryDelay)?.retryDelay;error.ttsFatal=data?.error?.status==='INVALID_ARGUMENT';throw error;}
    return data;
  }finally{clearTimeout(limit);}
}
let lastTtsTrace=null;
function renderTtsTiming(trace){
  if(!trace?.enabled)return;
  lastTtsTrace=trace.snapshot();
  const rows=TtsConfig.traceRows(lastTtsTrace).map(row=>row.stage.padEnd(28)+(row.durationMs===null?'N/A':row.durationMs.toFixed(2)+' ms'));
  const attempts=lastTtsTrace.events.filter(event=>event.stage==='ATTEMPT_END').map(event=>'Tentativa '+event.attempt+' · '+event.modelId+' · chave '+event.keyIndex+' · '+event.durationMs.toFixed(2)+' ms · HTTP '+(event.httpStatus??'—')+' · '+(event.error||event.reason)+' · backoff '+event.delayMs+' ms · timeout '+event.timeoutMs+' ms');
  $('#ttsTimingReport').textContent=rows.concat([''],attempts).join('\n');
}
async function saveTtsTiming(trace){
  if(!trace?.enabled)return;renderTtsTiming(trace);
  try{await chrome.runtime.sendMessage({type:'TTS_DEBUG_STORE',payload:trace.snapshot()});}catch{}
}

function createImpulse(ctx,ambience,intensity){if(ambience==='none'||intensity<=0)return null;const secs={studio:.35,room:.75,warm:1.1,hall:1.8}[ambience]||.6,len=Math.floor(ctx.sampleRate*secs),buf=ctx.createBuffer(2,len,ctx.sampleRate);for(let c=0;c<2;c++){const d=buf.getChannelData(c);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,ambience==='hall'?2:3)}return buf}
async function playWithAgent(bytes,trace){if(activeAudioSource){try{activeAudioSource.stop()}catch{}}if(activeAudioCtx){try{await activeAudioCtx.close()}catch{}}const ctx=new AudioContext();activeAudioCtx=ctx;trace?.mark("AUDIO_LOAD_START");const resumed=ctx.resume();const arr=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),buffer=await ctx.decodeAudioData(arr),src=ctx.createBufferSource();await resumed;trace?.mark("AUDIO_LOAD_END");activeAudioSource=src;src.buffer=buffer;src.playbackRate.value=currentAgent.voice.rateMultiplier||1;if(src.detune)src.detune.value=1200*Math.log2(currentAgent.voice.pitchMultiplier||1);const bass=ctx.createBiquadFilter();bass.type='lowshelf';bass.frequency.value=250;bass.gain.value=currentAgent.voice.bass||0;const mid=ctx.createBiquadFilter();mid.type='peaking';mid.frequency.value=1200;mid.Q.value=.8;mid.gain.value=currentAgent.voice.mid||0;const treble=ctx.createBiquadFilter();treble.type='highshelf';treble.frequency.value=3500;treble.gain.value=currentAgent.voice.treble||0;const gain=ctx.createGain();activePreviewGain=gain;gain.gain.value=currentAgent.voice.volume??1;src.connect(bass);bass.connect(mid);mid.connect(treble);const intensity=(currentAgent.voice.ambienceIntensity??30)/100,impulse=createImpulse(ctx,currentAgent.voice.ambience||'none',intensity);if(impulse){const dry=ctx.createGain(),wet=ctx.createGain(),conv=ctx.createConvolver();dry.gain.value=1-Math.min(.75,intensity*.7);wet.gain.value=Math.min(.75,intensity*.75);conv.buffer=impulse;treble.connect(dry);treble.connect(conv);conv.connect(wet);dry.connect(gain);wet.connect(gain)}else treble.connect(gain);gain.connect(ctx.destination);src.onended=()=>{$('#ttsStatus').textContent='Concluído.'};trace?.mark('PLAY_CALLED',{reason:'AudioBufferSourceNode.start; esta rota não usa audio.play nem Blob'});const scheduledAt=ctx.currentTime;src.start();if(trace?.enabled){const audible=async()=>{if(activeAudioSource!==src||ctx.state==='closed')return;const stamp=ctx.getOutputTimestamp?.();if(ctx.state==='running'&&(stamp?stamp.contextTime>=scheduledAt&&stamp.contextTime>0:ctx.currentTime>scheduledAt)){trace.mark('AUDIO_STARTED',{reason:'relógio de saída WebAudio ativo; não é medição de som físico'});renderTtsTiming(trace);void saveTtsTiming(trace);return;}requestAnimationFrame(audible);};requestAnimationFrame(audible);}}
function setupTtsTest(){
  $('#testTts').onclick=async()=>{try{if(await synthesizeCurrent())$('#ttsStatus').textContent='Gerando via Gemini Live.';}catch(error){$('#ttsStatus').textContent='❌ '+error.message;}};
  $('#ttsDiagnosticTest').onclick=()=>$('#liveTest').click();
  $('#ttsDebugEnabled').checked=state.ttsDebugEnabled===true;
  if(state.logs?.ttsTraces?.[0])renderTtsTiming({enabled:true,snapshot:()=>state.logs.ttsTraces[0]});
  $('#ttsDebugEnabled').onchange=async()=>{state.ttsDebugEnabled=$('#ttsDebugEnabled').checked;await chrome.storage.local.set({ttsDebugEnabled:state.ttsDebugEnabled});};
  $('#stopTts').onclick=()=>$('#liveStop').click();
}

function setupSttTest(){$('#recordStt').onclick=toggleLiveSttTest;$('#copySttDiagnostics').onclick=copySttDiagnostics;$('#clearStt').onclick=()=>{$('#sttResult').textContent='O texto transcrito aparecerá aqui.';$('#sttStatus').textContent=''}}
async function copySttDiagnostics(){
 const button=$('#copySttDiagnostics'),status=$('#sttDiagnosticsStatus');if(button.disabled)return;button.disabled=true;status.textContent='Consultando diagnóstico STT…';
 try{
  const diagnostics=LiveSttDiagnostics.clean(await LiveSttDiagnostics.get());
  if(!diagnostics.jobs.length){status.textContent='Nenhum diagnóstico STT nesta sessão. Faça um ditado após recarregar a extensão.';return;}
  if(!navigator.clipboard?.writeText)throw Error('Clipboard indisponível');
  await navigator.clipboard.writeText(JSON.stringify(diagnostics,null,2));
  const job=diagnostics.jobs[0],capture=job.capture||{},transport=job.transport||{},result=job.result||{};
  const yesNo=value=>value===undefined?'não registrado':value?'sim':'não';
  status.textContent='Diagnóstico STT copiado. Último ditado: microfone aberto '+yesNo(capture.microphoneOpened)+'; sinal no PCM '+yesNo(capture.pcmSamples===undefined?undefined:capture.pcmSignalSamples>0)+'; PCM aceito pelo WebSocket local '+yesNo(transport.sentBytes===undefined?undefined:transport.sentBytes>0)+'; Gemini pronto '+yesNo(transport.setupComplete)+'; transcrição '+yesNo(transport.inputEvents===undefined?undefined:transport.inputEvents>0)+'; captura liberada '+yesNo(capture.released)+'; resultado '+(result.outcome||transport.outcome||'não registrado')+'. Sinal de áudio não comprova fala.';
 }catch{status.textContent='Não foi possível copiar o diagnóstico STT. Mantenha as opções abertas e focadas e tente novamente. Se persistir, recarregue a extensão e reabra as opções.';}
 finally{button.disabled=false;}
}

function archiveButton(label,handler){const button=document.createElement('button');button.className='btn ghost';button.type='button';button.textContent=label;button.onclick=handler;return button;}
function downloadArchiveBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
let archiveObjectUrls=[];
async function refreshArchives(){
 const taskBox=$('#archivedTaskList'),recoveryBox=$('#recoveryList');if(!taskBox||!recoveryBox)return;
 for(const url of archiveObjectUrls)URL.revokeObjectURL(url);archiveObjectUrls=[];
 taskBox.textContent='Carregando arquivo…';recoveryBox.textContent='Carregando recuperações…';
 try{
  const archive=TaskArchive.getDefault();
  const historyRead=Promise.all([archive.listTasks(),archive.listHistory()]).then(([tasks,history])=>{
   setActivityArchive(tasks,history);
   return [tasks,history];
  },error=>{
   activityArchiveError=true;
   renderHistory();
   throw error;
  });
  const [[tasks,history],activeRecoveries,archivedRecoveries]=await Promise.all([
   historyRead,chrome.runtime.sendMessage({type:'STT_RECOVERY_RECONCILE'}).catch(()=>{}).then(()=>SttRealtime.recovery.list()),archive.listRecoveries(),
  ]);
  const taskIds=new Set(tasks.map(record=>record.jobId)),rows=[...tasks.map(record=>({key:record.jobId,jobId:record.jobId,task:record.task,settings:record.settings||{},pinned:record.pinned===true,archivedAt:record.archivedAt})),...history.filter(record=>!record.jobId||!taskIds.has(record.jobId)).map(record=>({key:record.id,jobId:record.jobId,item:record.item,pinned:record.pinned===true,archivedAt:record.archivedAt}))];
  taskBox.replaceChildren();if(!rows.length)taskBox.textContent='Nenhuma tarefa arquivada.';
  for(const record of rows){const task=record.task,item=record.item,text=task?.workingText??task?.text??task?.partialText??item?.text??item?.previewText??'',type=String(task?.type||item?.type||'tarefa').toUpperCase(),timestamp=task?.updatedAt||task?.createdAt||item?.timestamp||record.archivedAt,settings=[record.settings?.modelId,record.settings?.voiceName].filter(Boolean).join(' · '),row=document.createElement('div'),meta=document.createElement('div'),content=document.createElement('div'),feedback=document.createElement('span');row.className='list-item';meta.className='log-meta';meta.textContent=`${type} · ${fmtDate(timestamp)}${settings?' · '+settings:''} · ${record.jobId||record.key}`;content.textContent=text;row.append(meta,content);
   if(text)row.append(archiveButton('Copiar',async()=>{try{await navigator.clipboard.writeText(text);feedback.textContent=' Texto copiado.';}catch{feedback.textContent=' Copie o texto manualmente.';}}));
   row.append(archiveButton('Exportar JSON',()=>downloadArchiveBlob(new Blob([JSON.stringify(task?{task,settings:record.settings||{}}:item,null,2)],{type:'application/json'}),`falamermo-${record.jobId||record.key}.json`)));
   if(record.jobId&&['STT','TTS'].includes(type)){row.append(archiveButton('Restaurar no HUD',async()=>{try{const result=await chrome.runtime.sendMessage({type:'HUD_GLOBAL_REOPEN',payload:{jobId:record.jobId}});if(!result?.success)throw Error(result?.error||'Falha ao restaurar tarefa.');globalHudPanel?.update(result.state);await chrome.runtime.sendMessage({type:'HUD_GLOBAL_COMMAND',payload:{jobId:record.jobId,action:'maximize'}});await refreshArchives();notice('Tarefa restaurada no HUD.');}catch(error){notice(error.message||'Não foi possível restaurar.','bad');}}));row.append(archiveButton('Reproduzir',async()=>{try{const opened=await chrome.runtime.sendMessage({type:'HUD_GLOBAL_REOPEN',payload:{jobId:record.jobId}});if(!opened?.success)throw Error(opened?.error||'Falha ao restaurar tarefa.');globalHudPanel?.update(opened.state);const played=await chrome.runtime.sendMessage({type:'HUD_GLOBAL_COMMAND',payload:{jobId:record.jobId,action:type==='STT'?'narrate':'play',expectedText:text}});if(!played?.success)throw Error(played?.error||'Falha ao reproduzir tarefa.');if(played.state)globalHudPanel?.update(played.state);notice('Reprodução iniciada.');}catch(error){notice(error.message||'Não foi possível reproduzir.','bad');}}));}
   row.append(archiveButton(record.pinned?'Desafixar':'Fixar',async()=>{try{if(record.task){const result=await chrome.runtime.sendMessage({type:'HUD_GLOBAL_PIN',payload:{jobId:record.jobId,pinned:!record.pinned}});if(!result?.success)throw Error(result?.error||'Falha ao alterar fixação.');}else await archive.setHistoryPinned(record.key,!record.pinned);await refreshArchives();}catch(error){notice(error.message||'Não foi possível alterar a fixação.','bad');}}));row.append(feedback);taskBox.append(row);
  }
  recoveryBox.replaceChildren();const allRecoveries=[...activeRecoveries.map(job=>({job,archived:false})),...archivedRecoveries.filter(job=>!activeRecoveries.some(active=>active.jobId===job.jobId)).map(job=>({job,archived:true}))];if(!allRecoveries.length)recoveryBox.textContent='Nenhuma recuperação de áudio retida.';
  for(const entry of allRecoveries){const job=entry.job,row=document.createElement('div'),meta=document.createElement('div'),feedback=document.createElement('span');row.className='list-item';meta.className='log-meta';meta.textContent=`${entry.archived?'ARQUIVADA':'ATIVA'} · ${job.state} · ${fmtDate(job.createdAt)} · ${job.bytes||0} bytes · ${job.jobId}`;row.append(meta,archiveButton('Exportar metadados',()=>downloadArchiveBlob(new Blob([JSON.stringify(job,null,2)],{type:'application/json'}),`stt-${job.jobId}-metadados.json`)));
   let loadedWave=null,audioElement=null;const loadWave=async()=>{if(!loadedWave)loadedWave=entry.archived?await SttRealtime.recovery.archivedWave(job.jobId):await SttRealtime.recovery.wave(job.jobId);return loadedWave;};row.append(archiveButton('Preparar áudio',async()=>{try{if(audioElement)return;const wave=await loadWave(),url=URL.createObjectURL(wave.blob);archiveObjectUrls.push(url);audioElement=document.createElement('audio');audioElement.controls=true;audioElement.preload='none';audioElement.src=url;audioElement.setAttribute('aria-label','Reproduzir recuperação STT '+job.jobId);row.insertBefore(audioElement,feedback);}catch(error){feedback.textContent=error.message||'Áudio indisponível.';}}),archiveButton('Exportar WAV',async event=>{
    const pending=job.state!=='recording'&&job.unresolvedSequences?.length?job.unresolvedSequences:[];
    if(event.shiftKey&&pending.length){
     const selected=window.prompt('Blocos sem resolução: '+pending.join(', ')+'. Informe um bloco para reenviar seu áudio ao Gemini.',String(pending[0]));
     if(selected===null)return;
     const sequence=Number(selected);
     if(!pending.includes(sequence)){feedback.textContent='Selecione um dos blocos listados.';return;}
     const button=event.currentTarget;
     button.disabled=true;feedback.textContent=' Reprocessando bloco '+sequence+'…';
     try{
      const result=await chrome.runtime.sendMessage({type:'STT_RECOVERY_REPLAY_BLOCK',payload:{jobId:job.jobId,sequence}});
      feedback.textContent=result?.success?' Bloco '+sequence+' recuperado. Texto para copiar: '+result.text:
       ' '+(result?.error||'Falha ao reprocessar o bloco.')+(result?.text?' Texto parcial: '+result.text:'');
     }catch(error){feedback.textContent=' '+(error.message||'Falha ao reprocessar o bloco.');}
     finally{button.disabled=false;}
     return;
    }
    try{const wave=await loadWave();downloadArchiveBlob(wave.blob,`stt-${job.jobId}.wav`);}
    catch(error){feedback.textContent=error.message||'Áudio indisponível.';}
   }));
   if(job.state!=='recording'&&job.unresolvedSequences?.length)row.lastElementChild.title='Clique para exportar WAV. Shift+clique para reprocessar um bloco no Gemini.';
   row.append(archiveButton(job.pinned?'Desafixar':'Fixar',async()=>{try{if(entry.archived)await archive.setRecoveryPinned(job.jobId,!job.pinned);else if(!await SttRealtime.recovery.pin(job.jobId,!job.pinned)&&!await archive.setRecoveryPinned(job.jobId,!job.pinned))throw Error('Recuperação não localizada.');await refreshArchives();}catch(error){notice(error.message||'Não foi possível alterar a fixação.','bad');}}));
   if(entry.archived)row.append(archiveButton('Restaurar',async()=>{try{await SttRealtime.recovery.restoreArchived(job.jobId);await refreshArchives();notice('Recuperação restaurada.');}catch(error){feedback.textContent=error.message||'Não foi possível restaurar.';}}));row.append(feedback);recoveryBox.append(row);
  }
 }catch(error){taskBox.textContent='Falha ao ler o arquivo: '+(error.message||String(error));recoveryBox.textContent='Falha ao ler recuperações: '+(error.message||String(error));}
}
function renderLogs(){const box=$('#logsList'),lvl=$('#logLevel').value,src=$('#logSource').value;let items=state.logs.items||[];if(lvl!=='all')items=items.filter(x=>x.level===lvl);if(src!=='all')items=items.filter(x=>x.source===src);box.innerHTML=items.length?'':'<div class="muted">Nenhum log com estes filtros.</div>';items.forEach(i=>{const d=document.createElement('div');d.className='list-item';d.innerHTML='<div class="log-meta"><span>'+esc(i.level||'')+'</span><span>'+esc(i.source||'')+'</span><span>'+esc(i.operation||'')+'</span><span>'+esc(fmtDate(i.timestamp))+'</span>'+(i.modelId?'<span class="code">'+esc(i.modelId)+'</span>':'')+(i.httpStatus?'<span>HTTP '+esc(i.httpStatus)+'</span>':'')+'</div><div>'+esc(i.message||'')+'</div>'+(i.errorDetails?'<details><summary class="muted">Detalhes</summary><pre style="white-space:pre-wrap">'+esc(i.errorDetails)+'</pre></details>':'');box.append(d)})}
async function saveApiSettings(){
  const apiKeys=parseApiKeys($('#apiKeys').value);
  if(apiKeys.length>9)throw new Error('Informe no máximo 9 chaves para a rotação Gemini.');
  const apiKey=$('#apiKey').value.trim()||apiKeys[0]||'';
  await saveNs('api',{apiKey,apiKeys});
  $('#apiKey').value=apiKey;
  $('#apiKeys').value=apiKeys.length?apiKeys.join(';')+';':'';
}
function setupApi(){
  $('#apiKey').value=state.api.apiKey||'';
  const keys=parseApiKeys(state.api.apiKeys);
  $('#apiKeys').value=keys.length?keys.join(';')+';':'';
  $('#apiKeysFile').onchange=async()=>{
    const input=$('#apiKeysFile'),file=input.files?.[0];
    if(!file)return;
    try{
      const imported=parseApiKeys(await file.text());
      if(imported.length>9)throw new Error('Informe no máximo 9 chaves para a rotação Gemini.');
      $('#apiKeys').value=imported.length?imported.join(';')+';':'';
      $('#apiStatus').textContent=imported.length+' chave(s) importada(s). Clique em Salvar chaves.';
    }catch(e){$('#apiStatus').textContent='❌ '+(e?.message||String(e))}
    finally{input.value=''}
  };
  $('#saveApi').onclick=async()=>{
    try{
      await saveApiSettings();
      const count=getTtsApiKeys(state.api).length;
      $('#apiStatus').textContent=count?count+' chave(s) para TTS, em ordem.':'Nenhuma chave configurada.';
      notice('Chaves salvas.');
    }catch(e){$('#apiStatus').textContent='❌ '+(e?.message||String(e))}
  };
  $('#testApi').onclick=async()=>{
    try{
      await saveApiSettings();
      $('#apiStatus').textContent='Testando chave principal…';
      const r=await chrome.runtime.sendMessage({type:'TEST_API_KEY',payload:{apiKey:state.api.apiKey}});
      $('#apiStatus').textContent=r?.success?'✅ Chave principal válida.':'❌ '+redactApiKeys(r?.error||'Chave recusada.',[...getTtsApiKeys(state.api),state.api.apiKey].filter(Boolean));
    }catch(e){$('#apiStatus').textContent='❌ '+redactApiKeys(e?.message||String(e),[...getTtsApiKeys(state.api),state.api.apiKey].filter(Boolean))}
  };
  $('#discoverModels').onclick=async()=>{$('#apiStatus').textContent='Consultando modelos…';try{const r=await chrome.runtime.sendMessage({type:'DISCOVER_MODELS'});if(r?.success){state.models.discoveredModels=Array.isArray(r.data)?r.data:[];$('#apiStatus').textContent='✅ '+state.models.discoveredModels.length+' modelos descobertos.'}else $('#apiStatus').textContent='❌ '+(r?.error||'Falha.')}catch(e){$('#apiStatus').textContent='❌ '+(e?.message||String(e))}};
  const saveRouteModel=async partial=>{
    try{await saveNs('models',partial);renderGlobalSummaries();notice('Modelo salvo.');}
    catch{notice('Não foi possível salvar o modelo.','bad');}
  };
  $('#globalTts').onchange=()=>saveRouteModel({livePrimary:{tts:$('#globalTts').value}});
  $('#globalStt').onchange=()=>saveRouteModel({livePrimary:{stt:$('#globalStt').value}});
  $('#globalVision').onchange=()=>saveRouteModel({translationModelId:$('#globalVision').value});
  $('#openAiStudio').onclick=()=>chrome.tabs.create({url:'https://aistudio.google.com/app/apikey'});
}
function setupHistory(){renderHistory();renderLogs();void refreshArchives();$('#refreshArchives').onclick=()=>void refreshArchives();$('#historyLimit').value=state.history.maxEntries||50;$('#historyRetention').value=state.history.retentionDays||365;$('#saveHistoryRetention').onclick=async()=>{const maxEntries=Math.max(1,Math.min(5000,Math.floor(Number($('#historyLimit').value)||50))),retentionDays=Math.max(1,Math.min(3650,Math.floor(Number($('#historyRetention').value)||365)));if((maxEntries<(state.history.maxEntries||50)||retentionDays<(state.history.retentionDays||365))&&!confirm('Reduzir os limites arquiva tarefas concluídas mais antigas nas próximas gravações. Deseja continuar?'))return;try{const result=await chrome.runtime.sendMessage({type:'HUD_HISTORY_RETENTION',payload:{maxEntries,retentionDays}});if(!result?.success)throw Error('Retenção não confirmada.');state.history=result.history;notice('Retenção salva; tarefas fora dos limites serão arquivadas automaticamente.');}catch{notice('Não foi possível salvar a retenção.');}};$('#clearHistory').onclick=async()=>{if(!confirm('Limpar todo o histórico e as tarefas concluídas, inclusive cópias arquivadas? Tarefas ativas e rascunhos não narrados serão preservados.'))return;try{const result=await chrome.runtime.sendMessage({type:'HUD_HISTORY_CLEAR'});if(!result?.success)throw Error(result?.error||'Limpeza não confirmada.');state.history=result.history;renderHistory();await refreshArchives();}catch{notice('Não foi possível limpar o histórico. Tente novamente.');}};$('#clearLogs').onclick=async()=>{if(confirm('Limpar todos os logs técnicos?')){state.logs.items=[];await chrome.storage.local.set({logs:state.logs});renderLogs()}};$('#logLevel').onchange=renderLogs;$('#logSource').onchange=renderLogs}
function setupMisc(){
 renderGlobalSummaries();
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local')return;
  if(changes.models?.newValue||changes.audio?.newValue||changes.ui?.newValue){
   for(const ns of ['models','audio','ui'])if(changes[ns]?.newValue)state[ns]=deepMerge(DEFAULTS[ns],changes[ns].newValue);
   renderGlobalSummaries();
   if(changes.ui){
    $('#dictationInsertion').value=state.ui.dictationInsertion==='realtime'?'realtime':'final';
    updateSttTransformationState();
    renderLensLanguage();
   }
   renderAgentInstructions();
  }
  if(changes.sttRecognition){
   state.sttRecognition=LiveConfig.normalizeSttRecognition(changes.sttRecognition.newValue);
   $('#sttRecognitionMode').value=state.sttRecognition.mode||'VERBATIM';
   choices.get('sttRecognitionMode').paint();
   renderSttRecognitionCompatibility();
   renderAgentInstructions();
  }
  if(changes.history){state.history=deepMerge(DEFAULTS.history,changes.history.newValue);renderHistory();}
  if(changes.logs){state.logs=deepMerge(DEFAULTS.logs,changes.logs.newValue);renderLogs();}
  if(changes.agents){
   agentStorageVersion++;
   const previousActive=state.agents.activeAgentId;
   const next=deepMerge(DEFAULTS.agents,changes.agents.newValue);
   const replacement=next.customAgents.find(agent=>agent.metadata.id===selectedAgentId);
   state.agents=next;
   const clean=agentOriginal&&!agentDrafts.get(selectedAgentId)?.agent;
   if(!agentWritePending&&clean&&next.activeAgentId!==previousActive&&next.activeAgentId!==selectedAgentId){
    selectAgent(next.activeAgentId,{stash:false});
   }else if(!agentWritePending&&clean&&isCustom&&agentFingerprint(replacement)!==agentFingerprint(agentOriginal)){
    selectAgent(replacement?selectedAgentId:next.activeAgentId,{stash:false});
   }else{
    if(!agentWritePending&&agentOriginal&&isCustom&&!replacement){
     clearAgentDraft(selectedAgentId);
     selectedAgentId='custom-'+crypto.randomUUID();
     currentAgent.metadata.id=selectedAgentId;
     agentOriginal=null;
    }
    updateAgentEditor();
   }
   $('#storageBadge').textContent='Armazenamento local · '+next.customAgents.length+' personalizados';
   renderHistory();
  }
 });
}
let livePreview=null,liveMic=null,liveSttJobId=null,liveSttCommitted='',globalHudPanel=null,lastArchiveUiNoticeId=0;
const completedSttPreviews=new Map();
const pendingSttPreviews=new Map();
function rememberSttPreview(jobId){completedSttPreviews.set(jobId,{status:'completed',inserted:false,reason:'OPTIONS_PREVIEW',microphoneReleased:true});while(completedSttPreviews.size>32)completedSttPreviews.delete(completedSttPreviews.keys().next().value);void chrome.runtime.sendMessage({type:'HUD_INSERTION_RESULT',payload:{jobId,inserted:false,reason:'OPTIONS_PREVIEW'}}).catch(error=>console.error('[STT preview result]',error?.name||'Error'));}
async function saveDictationInsertion(value){const mode=value==='realtime'?'realtime':'final',current=(await chrome.storage.local.get('ui')).ui||{};await chrome.storage.local.set({ui:{...current,dictationInsertion:mode}});state.ui={...current,dictationInsertion:mode};return mode;}
function setupSttRecognition(){
 const instructions=$('#sttRecognitionInstructions'),language=$('#sttRecognitionLanguage'),vocabulary=$('#sttRecognitionVocabulary');
 const save=$('#saveSttRecognition'),restore=$('#restoreSttInstructions'),status=$('#sttRecognitionStatus'),mode=$('#sttRecognitionMode');
 function paintSelectors(){
  for(const select of [mode,language])choices.get(select.id).paint();
 }
 function fill(preferences){
  instructions.value=preferences.instructions;
  language.value=preferences.language;
  mode.value=preferences.mode||'VERBATIM';
  vocabulary.value=preferences.customVocabulary.join('\n');
  paintSelectors();
 }
 fill(LiveConfig.normalizeSttRecognition(state.sttRecognition));
 async function persist(restoreInstructions=false){
  if(save.disabled)return;
  const controls=[instructions,language,vocabulary,mode,save,restore];
  let payload={restoreInstructions:true};
  if(!restoreInstructions){
   const terms=[...new Set(vocabulary.value.split('\n').map(term=>term.trim()).filter(Boolean))];
   if(terms.length>LiveConfig.STT_VOCABULARY_LIMIT){
    status.textContent='O vocabulário aceita até 1.000 termos distintos.';
    return;
   }
   payload={instructions:instructions.value,language:language.value,mode:mode.value,customVocabulary:terms};
  }
  controls.forEach(control=>{control.disabled=true;});
  paintSelectors();
  try{
   const reply=await chrome.runtime.sendMessage({type:'STT_RECOGNITION_SAVE',payload});
   if(!reply?.success)throw Error('STT_RECOGNITION_SAVE');
   state.sttRecognition=reply.preferences;
   if(restoreInstructions)instructions.value=reply.preferences.instructions;
   else fill(reply.preferences);
   renderSttRecognitionCompatibility();
   renderAgentInstructions();
   status.textContent=restoreInstructions?'Instruções padrão restauradas para os próximos ditados.':'Preferências salvas para os próximos ditados.';
  }catch{
   status.textContent='Não foi possível salvar as preferências de reconhecimento.';
  }finally{
   controls.forEach(control=>{control.disabled=false;});
   paintSelectors();
  }
 }
 $('#sttRecognitionForm').onsubmit=event=>{event.preventDefault();return persist();};
 restore.onclick=()=>persist(true);
}
async function startLiveTtsPreview(text){
 const previewAgent=clone(currentAgent);
 const options=LiveConfig.buildAgentLiveOptions(previewAgent,state.audio,state.models);
 LiveConfig.assertRouteModel(options.modelId,'tts');
 const setup=LiveConfig.buildLiveSessionConfig(options),turn=LiveConfig.buildLiveTurnMessage(text,options);
 $('#liveSetupPreview').textContent=JSON.stringify(setup,null,2);$('#liveTurnPreview').textContent=JSON.stringify(turn,null,2);
 $('#ttsPayloadModel').textContent=setup.setup.model+' · WebSocket Live';$('#ttsPayload').textContent=JSON.stringify({setup,turn},null,2);
 const playerId='options-live-'+crypto.randomUUID(),requestId=playerId+':1',preview={playerId,requestId};
 livePreview=preview;
 renderTestState();
 $('#liveTestStatus').textContent='Conectando…';
 try{
  const response=await chrome.runtime.sendMessage({type:'TTS_REQUEST',payload:{text,agentId:previewAgent.metadata.id,
   startedAt:Date.now(),previewAgent,
   playback:{playerId,requestId,volume:options.volume,playbackRate:options.playbackRate}}});
  if(livePreview!==preview)return;
  if(response?.cancelled){
   livePreview=null;
   renderTestState();
   $('#liveTestStatus').textContent='Parado · cancelado';
   return;
  }
  if(!response?.success)throw new Error(response?.error||'Falha no Live.');
  preview.ready=true;
  renderTestState();
  return response;
 }catch(error){
  if(livePreview!==preview)return;
  livePreview=null;
  renderTestState();
  throw error;
 }
}
function liveDraft(){currentAgent.live=LiveConfig.migrateAgent(currentAgent,state.models).live;return currentAgent.live;}
function renderLiveEditor(){
 const live=liveDraft(),model=LiveConfig.LIVE_TTS_MODELS.includes(live.preferredModel)?live.preferredModel:LiveConfig.DEFAULTS.ttsModelId;
 $('#liveModel').innerHTML='';for(const id of LiveConfig.LIVE_TTS_MODELS)$('#liveModel').add(new Option(LiveConfig.caps(id).displayName,id));$('#liveModel').value=model;
 $('#liveVoice').innerHTML='';for(const voice of LiveConfig.VOICES)$('#liveVoice').add(new Option(voice,voice));$('#liveVoice').value=live.voiceName||currentAgent.voice.preferredVoice||'Kore';
 $('#liveChunkSize').value=live.chunkSize||LiveConfig.DEFAULTS.chunkSize;$('#liveParallelism').value=live.parallelism||LiveConfig.DEFAULTS.maxParallelLiveSessions;
 $('#liveOutputTranscription').checked=live.outputTranscription===true;$('#liveJsonMode').value=live.jsonMode||'panel';
 $('#liveJson').value=typeof live.advancedJson==='string'?live.advancedJson:live.advancedJson?JSON.stringify(live.advancedJson,null,2):'';
 const thinking=$('#liveThinking');thinking.innerHTML='<option value="">Padrão</option>';for(const level of LiveConfig.caps(model).supportedThinkingLevels)thinking.add(new Option(level,level));thinking.value=live.thinkingLevel||'';
 $('#liveThinkingField').classList.toggle('hidden',!LiveConfig.caps(model).supportedThinkingLevels.length);
 $('#liveTranscriptionField').classList.toggle('hidden',!LiveConfig.caps(model).supportsOutputTranscription);
 const stt=live.stt||{};$('#liveSttModel').innerHTML='';for(const id of LiveConfig.LIVE_STT_MODELS)$('#liveSttModel').add(new Option(LiveConfig.caps(id).displayName,id));$('#liveSttModel').value=stt.preferredModel||LiveConfig.DEFAULTS.sttModelId;$('#liveSttTransform').checked=stt.transform===true||(stt.transform!==false&&currentAgent.metadata.id!=='narrator'&&Boolean(currentAgent.instructions.sttFormattingInstruction?.trim()));
 choices.get('liveVoice')?.paint();
 updateLiveSttCapabilities();updateLivePreview();
}
function updateSttTransformationState(){
 const realtime=state.ui?.dictationInsertion==='realtime';
 const transform=LiveConfig.agentSttTransformation(currentAgent,realtime);
 const field=$('#liveSttTransform');
 field.disabled=realtime;
 field.checked=!realtime&&transform.enabled;
 $('#liveSttTransformStatus').textContent=realtime?'A inserção em tempo real suspende a transformação da persona.':
  transform.enabled&&!transform.applied?'Adicione uma instrução ou vocabulário para aplicar a transformação.':'';
}
function renderSttRecognitionCompatibility(){
 const model=LiveConfig.caps(LiveConfig.DEFAULTS.sttModelId);
 const language=model.supportsInputLanguageCodes?'aceita dica de idioma':'usa detecção automática';
 const vocabulary=model.supportsCustomVocabulary?'aceita vocabulário personalizado':'mantém o vocabulário salvo para modelos compatíveis';
 $('#sttRecognitionCompatibility').textContent=model.displayName+' '+language+' e '+vocabulary+'. Modo '+(state.sttRecognition?.mode||'VERBATIM')+', com VAD local.';
}
function updateLiveSttCapabilities(){
 renderSttRecognitionCompatibility();
 updateSttTransformationState();
}
function syncLiveFields(){
 const live=liveDraft(),model=$('#liveModel').value,c=LiveConfig.caps(model);
 live.preferredModel=model;$('#agentTtsModel').value=model;live.voiceName=$('#liveVoice').value;currentAgent.voice.preferredVoice=live.voiceName;$('#voice').value=live.voiceName;live.chunkSize=clamp($('#liveChunkSize').value,120,10000,900);live.parallelism=clamp($('#liveParallelism').value,1,9,3);
 live.outputTranscription=$('#liveOutputTranscription').checked&&c.supportsOutputTranscription;
 live.thinkingLevel=c.supportedThinkingLevels.includes($('#liveThinking').value)?$('#liveThinking').value:null;
 live.jsonMode=$('#liveJsonMode').value;live.advancedJson=$('#liveJson').value.trim()||null;
 $('#liveThinkingField').classList.toggle('hidden',!c.supportedThinkingLevels.length);
 $('#liveTranscriptionField').classList.toggle('hidden',!c.supportsOutputTranscription);
 if(!c.supportedThinkingLevels.length)$('#liveThinking').value='';
 updateLivePreview();
 updateAgentEditor();
}
function buildLivePreview(){
 const options=LiveConfig.buildAgentLiveOptions(currentAgent,state.audio,state.models);
 const setup=LiveConfig.buildLiveSessionConfig(options),text=$('#liveTestText').value;
 const turn=text.trim()?LiveConfig.buildLiveTurnMessage(text,options):null;
 return{setup,turn};
}
function updateLivePreview(){try{const {setup,turn}=buildLivePreview();$('#liveSetupPreview').textContent=JSON.stringify(setup,null,2);$('#liveTurnPreview').textContent=JSON.stringify(turn,null,2);$('#liveJsonStatus').textContent='Setup Live válido. '+(currentAgent.live?.jsonMode==='complete'?'JSON Completo define voz e instruções; campos do painel não substituem esse JSON. ':'')+'O contrato de narração literal é aplicado também ao JSON.';$('#ttsPayloadModel').textContent=setup.setup.model+' · WebSocket Live';$('#ttsPayload').textContent=JSON.stringify({setup,turn},null,2);}catch(error){$('#liveJsonStatus').textContent='❌ '+error.message;$('#liveSetupPreview').textContent='Configuração inválida: '+error.message;$('#liveTurnPreview').textContent='';}}
function setupLiveOptions(){
 setupSttRecognition();
 const vadSelect=$('#sttVadDetector'),vadStatus=$('#sttVadDetectorStatus');
 chrome.storage.local.get('sttVadDetector').then(settings=>{
  vadSelect.value='hybrid';
 }).catch(()=>{vadStatus.textContent='Não foi possível carregar o detector.';});
 vadSelect.onchange=async()=>{
  const detector='hybrid';
  try{
   await chrome.storage.local.set({sttVadDetector:detector});
   vadStatus.textContent='Silero + TEN: dupla confirmação ativa.';
  }catch{vadStatus.textContent='Não foi possível salvar o detector.';}
 };
 $('#dictationInsertion').value=state.ui.dictationInsertion==='realtime'?'realtime':'final';$('#dictationInsertion').onchange=async()=>{try{await saveDictationInsertion($('#dictationInsertion').value);updateSttTransformationState();renderAgentInstructions();$('#dictationInsertionStatus').textContent='Preferência salva para os próximos ditados.';}catch(error){$('#dictationInsertionStatus').textContent='Não foi possível salvar a preferência.';console.error('[STT preference]',error?.name||'Error');}};
 if(globalThis.GlobalHud)globalHudPanel=GlobalHud.mount($('#globalHudPanel'),{send:message=>chrome.runtime.sendMessage(message),panel:true,surface:'options',onState:current=>{activityLiveJobs=new Map((current.jobs||[]).map(job=>[job.jobId,job]));if(current.notice&&current.noticeId!==lastArchiveUiNoticeId){lastArchiveUiNoticeId=current.noticeId;void refreshArchives();}}});

 for(const id of ['liveModel','liveVoice','liveChunkSize','liveParallelism','liveThinking','liveOutputTranscription','liveJsonMode','liveJson'])$('#'+id).addEventListener('input',syncLiveFields);
 $('#liveModel').addEventListener('change',()=>{const c=LiveConfig.caps($('#liveModel').value),select=$('#liveThinking');select.innerHTML='<option value="">Padrão</option>';for(const level of c.supportedThinkingLevels)select.add(new Option(level,level));syncLiveFields();});
 $('#liveTestText').addEventListener('input',updateLivePreview);
 $('#liveJsonExample').onclick=()=>{const options=LiveConfig.buildAgentLiveOptions(currentAgent,state.audio,state.models);$('#liveJson').value=JSON.stringify(LiveConfig.buildLiveSessionConfig({...options,jsonMode:'panel',advancedJson:null}),null,2);$('#liveJsonMode').value='complete';syncLiveFields();};
 $('#liveJsonFormat').onclick=()=>{try{$('#liveJson').value=JSON.stringify(JSON.parse($('#liveJson').value),null,2);syncLiveFields();}catch(error){$('#liveJsonStatus').textContent='❌ '+error.message;}};
 $('#liveJsonValidate').onclick=updateLivePreview;
 $('#liveTest').onclick=async()=>{try{await startLiveTtsPreview($('#liveTestText').value);}catch(error){$('#liveTestStatus').textContent='❌ '+error.message;}};
 $('#livePause').onclick=async()=>{
  const preview=livePreview;
  if(!preview?.ready||preview.commandPending)return;
  const operation=preview.paused?'RESUME':'PAUSE';
  preview.commandPending=true;
  renderTestState();
  try{
   const response=await chrome.runtime.sendMessage({type:'TTS_PLAYBACK_COMMAND',payload:{operation,playerId:preview.playerId,requestId:preview.requestId}});
   if(livePreview!==preview)return;
   if(!response?.success||response.status?.paused!==(operation==='PAUSE'))throw Error(response?.error||'O player não confirmou o controle.');
   preview.paused=response.status.paused;
   $('#liveTestStatus').textContent=preview.paused?'Pausado.':response.status.playbackState==='playing'?'Reproduzindo PCM':'Aguardando áudio…';
  }catch(error){if(livePreview===preview)$('#liveTestStatus').textContent=error.message;}
  finally{preview.commandPending=false;renderTestState();}
 };
 $('#liveStop').onclick=async()=>{
  const preview=livePreview,status=$('#liveTestStatus');
  if(!preview){status.textContent='Parado.';return;}
  try{
   const response=await chrome.runtime.sendMessage({type:'TTS_PLAYBACK_COMMAND',payload:{operation:'STOP',...preview}});
   if(livePreview!==preview)return;
   if(!response?.success)throw Error(response?.error||'O player não confirmou a parada.');
   livePreview=null;
   status.textContent='Parado.';
   renderTestState();
  }catch(error){if(livePreview===preview)status.textContent='❌ '+error.message;}
 };
 $('#liveSttModel').addEventListener('input',()=>{const stt=liveDraft().stt;stt.preferredModel=$('#liveSttModel').value;$('#agentSttModel').value=stt.preferredModel;updateLiveSttCapabilities();updateAgentEditor();});
 $('#liveSttTransform').addEventListener('input',()=>{if(state.ui?.dictationInsertion!=='realtime')liveDraft().stt.transform=$('#liveSttTransform').checked;updateAgentEditor();});
 $('#recordStt').onclick=toggleLiveSttTest;
 window.addEventListener('pagehide',()=>{if(livePreview)void chrome.runtime.sendMessage({type:'TTS_PLAYBACK_COMMAND',payload:{operation:'STOP',playerId:livePreview.playerId,requestId:livePreview.requestId}}).catch(()=>{});if(liveMic)void toggleLiveSttTest('origin-lost').catch(error=>console.error('[STT pagehide]',error?.name||'Error'));});
 chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
  if(message.type!=='STT_GLOBAL_PAUSE'||liveMic?.jobId!==message.payload?.jobId)return false;
  DictationRuntime.pauseCapture(liveMic,message.payload).then(sendResponse,error=>sendResponse({success:false,error:error.message}));
  return true;
 });
 chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{if(message.type!=='STT_GLOBAL_STOP'||liveMic?.jobId!==message.payload?.jobId)return false;void toggleLiveSttTest(message.payload?.stopReason).then(()=>sendResponse({success:true}),()=>sendResponse({success:false}));return true;});
 chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
  if(message.type!=='STT_GLOBAL_CANCEL'||message.origin?.page!=='options.html')return false;
  const jobId=message.payload?.jobId;
  const mic=pendingSttPreviews.get(jobId)||(liveMic?.jobId===jobId?liveMic:null);
  if(!mic){
   if(completedSttPreviews.get(jobId)?.microphoneReleased===true)sendResponse({success:true,jobId,microphoneReleased:true});
   return false;
  }
  mic.audioQueue?.close();
  if(liveSttJobId===jobId){liveSttJobId=null;$('#sttStatus').textContent='Encerrando…';}
  void releaseLiveSttTest(mic,'remote-cancel').then(async()=>{
   if(mic.context&&mic.context.state!=='closed')await mic.context.close();
   if(!liveSttJobId)$('#sttStatus').textContent='Parado · cancelado';
   pendingSttPreviews.delete(jobId);
   completedSttPreviews.set(jobId,{status:'cancelled',microphoneReleased:true});
   while(completedSttPreviews.size>32)completedSttPreviews.delete(completedSttPreviews.keys().next().value);
   sendResponse({success:true,jobId,microphoneReleased:true});
  }).catch(()=>sendResponse({success:false}));
  return true;
 });
 chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{if(message.type!=='STT_GLOBAL_STATUS')return false;const jobId=message.payload?.jobId,remembered=completedSttPreviews.get(jobId),pending=pendingSttPreviews.get(jobId)||(liveMic?.jobId===jobId?liveMic:null);if(!remembered&&!pending)return false;sendResponse({success:true,found:true,...(remembered||{capturePaused:pending.capturePaused===true,status:pending.released?'waiting':'recording',microphoneReleased:pending.released===true})});return false;});
 $('#clearStt').onclick=()=>{$('#sttResult').textContent='O texto transcrito aparecerá aqui.';$('#sttStatus').textContent='';};
 chrome.runtime.onMessage.addListener(message=>{
  if(message.type==='HUD_GLOBAL_STATE'){
   const current=message.state||message.payload?.state;
   const preview=livePreview&&current?.jobs?.find(job=>job.requestId===livePreview.requestId);
   if(preview?.status==='cancelling')$('#liveTestStatus').textContent='Encerrando…';
   if(preview?.status==='cancelled'){livePreview=null;$('#liveTestStatus').textContent='Parado · cancelado';}
   globalHudPanel?.update(current);
   renderTestState();
   return false;
  }
  if(message.type!=='LIVE_OPTIONS_EVENT')return false;
  const p=message.payload,sttPreviewEnded=pendingSttPreviews.get(p.jobId);
  if(pendingSttPreviews.has(p.jobId)&&['stt-final','stt-error','stt-cancelled'].includes(p.event)){
   const owned=pendingSttPreviews.get(p.jobId);
   owned.audioQueue?.close();
   void releaseLiveSttTest(owned,p.event==='stt-final'?'final-result':p.event==='stt-cancelled'?'remote-cancel':p.stopReason||'transport-error');
   if(p.event==='stt-final')rememberSttPreview(p.jobId);
   pendingSttPreviews.delete(p.jobId);
  }
  if(livePreview&&p.playerId===livePreview.playerId&&p.requestId===livePreview.requestId){
   const status=$('#liveTestStatus');
   if(p.event==='status')status.textContent=p.status+' · '+(p.modelId||'')+' '+(p.keyLabel||'');
   if(p.event==='setup-complete'){
    status.textContent='Sessão pronta · '+Math.round(p.setupCompleteMs)+' ms';
    if(p.actualSetup)$('#liveSetupPreview').textContent=JSON.stringify(p.actualSetup,null,2);
   }
   if(p.event==='first-pcm')status.textContent='Primeiro PCM recebido';
   if(['first-playback','play','pause'].includes(p.event)){
    livePreview.ready=true;
    livePreview.paused=p.event==='pause';
    status.textContent=livePreview.paused?'Pausado.':'Reproduzindo PCM';
   }
   if(p.event==='ranking'&&p.result!=='SUCCESS')status.textContent='Rotação de chaves · '+p.result+' · key#'+p.keyIndex;
   if(['ended','error','cancelled'].includes(p.event)){
    livePreview=null;
    status.textContent=p.event==='ended'?'Concluído.':p.event==='cancelled'?'Parado · cancelado':'❌ '+p.error;
   }
  }
  if(p.jobId===liveSttJobId){
   const status=$('#sttStatus'),result=$('#sttResult');
   if(p.event==='stt-connect-attempt')status.textContent='Conectando · '+p.modelId+' '+p.keyLabel;
   if(p.event==='stt-connect-error')status.textContent='Tentando próxima chave · '+p.keyLabel;
   if(p.event==='setup-complete')status.textContent='Sessão STT pronta · '+Math.round(p.setupCompleteMs)+' ms';
   if(p.event==='stt-audio-sent')status.textContent='PCM aceito pelo WebSocket local · '+p.bytes+' bytes';
   if(p.event==='stt-partial')result.textContent=typeof p.confirmedText==='string'?[p.confirmedText,p.partialText].filter(Boolean).join(' '):[liveSttCommitted,p.text].filter(Boolean).join(' ');
   if(p.event==='stt-segment'){
    liveSttCommitted=typeof p.confirmedText==='string'?p.confirmedText:[liveSttCommitted,p.text].filter(Boolean).join(' ');
    result.textContent=liveSttCommitted;
   }
   if(p.event==='stt-warning')status.textContent=p.warning;
   if(p.event==='stt-status')status.textContent=p.status==='Inserindo'?'Consolidando resultado…':p.status;
   if(p.event==='stt-transform-attempt'){
    const run=pendingSttPreviews.get(p.jobId);
    if(run)run.transformStarted=true;
    status.textContent='Transformando · '+p.modelId+' '+p.keyLabel;
   }
   if(['stt-final','stt-cancelled','stt-error'].includes(p.event)){
    if(p.event==='stt-final'){
     result.textContent=p.text||'Nenhuma fala reconhecida.';
     const summary=$('#sttRunConfig');
     if(sttPreviewEnded?.mode)summary.textContent='Este teste · '+sttPreviewEnded.mode+' · '+
       (sttPreviewEnded.transformStarted?'transformação aplicada':'sem transformação aplicada');
    }
    status.textContent=p.event==='stt-final'?'Concluído via Live':p.event==='stt-cancelled'?'Parado · cancelado':'❌ '+p.error;
    liveSttJobId=null;
   }
  }
  renderTestState();
  return false;
 });
}
function resampleLiveTest(input,sourceRate,state){return globalThis.DictationRuntime.resampleCapture(state,input,sourceRate);}
async function releaseLiveSttTest(mic=liveMic,stopReason='transport-error'){
 if(!mic)return;
 if(mic.releasing)return mic.releasing;
 globalThis.LiveSttDiagnostics?.ending(mic,stopReason);mic.unwatch?.();
 mic.closed=true;
 mic.flushed?.();
 const release=async()=>{
  mic.chunker?.cancel();mic.stream?.getTracks().forEach(track=>track.stop());
  mic.node?.disconnect();mic.source?.disconnect();mic.mute?.disconnect();
  if(mic.node)mic.node.port.onmessage=null;
  mic.released=true;
  const closed=Promise.resolve().then(()=>mic.context?.close()).catch(error=>console.error('[STT cleanup]',error));
  if(mic.reserved)await chrome.runtime.sendMessage({type:'HUD_CAPTURE_STATE',payload:{jobId:mic.jobId,microphoneReleased:true}}).catch(error=>console.error('[STT capture state]',error?.name||'Error'));
  if(liveMic===mic){liveMic=null;$('#recordStt').textContent='Iniciar gravação';}
  renderTestState();
  await closed;
  const vadRecovery=mic.vad?.cancel();
  void Promise.all([vadRecovery,mic.audioQueue?.closing]).then(results=>{
   if(results.includes(false)&&(!liveSttJobId||liveSttJobId===mic.jobId)){
    $('#sttStatus').textContent='PCM pendente. Mantenha as Opções abertas e tente iniciar o ditado para repetir a recuperação.';
   }
  }).catch(error=>console.error('[STT recovery]',error?.name||'Error'));
  void chrome.runtime.sendMessage({type:'STT_LOCAL_VAD',payload:{operation:'close',jobId:mic.jobId}}).catch(()=>{});
  globalThis.LiveSttDiagnostics?.capture(mic,'capture-released',{flushAcknowledged:mic.flushAcknowledged===true});
 };
 if(mic.openingMic&&!mic.stream)mic.releasing=mic.openingMic.catch(()=>{}).then(release);
 else if(mic.reservation&&!mic.reserved)mic.releasing=mic.reservation.catch(()=>null).then(result=>{mic.reserved=result?.success===true;return release();});
 else mic.releasing=release();
 return mic.releasing;
}
async function toggleLiveSttTest(stopReason='user-stop'){
 stopReason=stopReason==='origin-lost'?'origin-lost':'user-stop';
 if(liveMic){
  const mic=liveMic;if(mic.stopping||mic.closed)return;mic.stopping=true;
  globalThis.LiveSttDiagnostics?.ending(mic,stopReason);
  if(mic.starting){
   pendingSttPreviews.delete(mic.jobId);liveSttJobId=null;$('#sttStatus').textContent='Parando…';
   void releaseLiveSttTest(mic).then(()=>{
    if(!liveSttJobId)$('#sttStatus').textContent='Parado.';
    if(mic.reserved)return chrome.runtime.sendMessage({type:'STT_LIVE_CANCEL',payload:{jobId:mic.jobId,playerId:mic.jobId,microphoneReleased:mic.released===true}});
   }).catch(error=>console.error('[STT cancel]',error?.name||'Error'));
   return;
  }
  $('#sttStatus').textContent='Finalizando envio…';
  try{
  globalThis.LiveSttDiagnostics?.capture(mic,'capture-stopping');
  const flushed=new Promise(resolve=>{
   const timer=setTimeout(()=>{mic.metrics.flushTimeouts=(mic.metrics.flushTimeouts||0)+1;resolve(false);},1000);
   mic.flushed=()=>{clearTimeout(timer);resolve(mic.flushAcknowledged===true);};
   try{mic.node.port.postMessage({type:'flush'});}catch{mic.flushed();}
  });
  mic.stream.getTracks().forEach(track=>track.stop());
  const acknowledged=await flushed;
  if(!pendingSttPreviews.has(mic.jobId)||mic.closed)return;
  if(!acknowledged)globalThis.LiveSttDiagnostics?.capture(mic,'flush-timeout',{outcome:'FLUSH_TIMEOUT'});
  mic.node.port.onmessage=null;
  await globalThis.DictationRuntime.finishCaptureAudio(mic);
  await releaseLiveSttTest(mic);
  globalThis.LiveSttDiagnostics?.capture(mic,'queue-draining');await mic.audioQueue.drain();
  if(!pendingSttPreviews.has(mic.jobId))return;
  globalThis.LiveSttDiagnostics?.capture(mic,'capture-released',{flushAcknowledged:mic.flushAcknowledged===true});
  if(mic.metrics&&!mic.metrics.capturedBytes){pendingSttPreviews.delete(mic.jobId);if(liveSttJobId===mic.jobId){liveSttJobId=null;$('#sttStatus').textContent='Nenhum PCM capturado: verifique o microfone e AudioContext.';}void globalThis.LiveSttDiagnostics?.emit({jobId:mic.jobId,scope:'result',stage:'error',outcome:'NO_CAPTURE'});void chrome.runtime.sendMessage({type:'STT_LIVE_CANCEL',payload:{jobId:mic.jobId,playerId:mic.jobId,microphoneReleased:mic.released===true}}).catch(error=>console.error('[STT cancel]',error?.name||'Error'));return;}
  if(liveSttJobId===mic.jobId)$('#sttStatus').textContent='Aguardando Gemini…';
  const response=await chrome.runtime.sendMessage({type:'STT_LIVE_STOP',payload:{jobId:mic.jobId,playerId:mic.jobId,stopReason,microphoneReleased:true,...(!acknowledged?{incomplete:true}:{})}});if(!response?.success)throw new Error(response?.error||'Falha ao finalizar STT.');}
  catch(error){pendingSttPreviews.delete(mic.jobId);if(liveSttJobId===mic.jobId){liveSttJobId=null;$('#sttStatus').textContent='❌ '+error.message;}mic.audioQueue?.close();await releaseLiveSttTest(mic);void chrome.runtime.sendMessage({type:'STT_LIVE_CANCEL',payload:{jobId:mic.jobId,playerId:mic.jobId,microphoneReleased:mic.released===true}}).catch(failure=>console.error('[STT cancel]',failure?.name||'Error'));}
  return;
 }
 const runtime=globalThis.DictationRuntime;
 if(runtime.hasPendingCaptureRecovery()&&!await runtime.retryCaptureRecovery()){
  $('#sttStatus').textContent='PCM ainda retido. Mantenha as Opções abertas e tente novamente após liberar espaço.';
  return;
 }
 if(liveMic)return;
 const jobId='options-stt-'+crypto.randomUUID(),mic={jobId,startedAt:Date.now(),starting:true,pending:Promise.resolve()};liveMic=mic;liveSttJobId=jobId;liveSttCommitted='';pendingSttPreviews.set(jobId,mic);
 globalThis.LiveSttDiagnostics?.capture(mic,'starting');$('#sttStatus').textContent='Conectando ditado… Aguarde “Gravando” antes de falar.';
 const current=()=>liveMic===mic&&liveSttJobId===jobId&&!mic.closed;
 try{
  const previewAgent=clone(currentAgent),realtime=state.ui?.dictationInsertion==='realtime';
  const previewRecognition=LiveConfig.normalizeSttRecognition(state.sttRecognition);
  const transformation=LiveConfig.agentSttTransformation(previewAgent,realtime);
  mic.mode=previewRecognition.mode||'VERBATIM';
  $('#sttRunConfig').textContent='Este teste · '+mic.mode+' · '+(transformation.applied?'transformação configurada':'sem transformação');
  renderTestState();
  mic.reservation=chrome.runtime.sendMessage({type:'STT_CAPTURE_RESERVE',payload:{jobId,agentId:previewAgent.metadata.id,startedAt:mic.startedAt}});
  const reservation=await mic.reservation;
  if(!current())return;
  mic.reservation=null;
  if(!reservation?.success)throw new Error(reservation?.error||'Não foi possível reservar o microfone.');
  mic.reserved=true;
  mic.openingMic=navigator.mediaDevices.getUserMedia({audio:{channelCount:1}}).then(stream=>mic.stream=stream);
  await mic.openingMic;if(!current()){mic.stream.getTracks().forEach(track=>track.stop());return;}
  globalThis.LiveSttDiagnostics?.capture(mic,'microphone-open');
  const started=await chrome.runtime.sendMessage({type:'STT_LIVE_START',payload:{jobId,playerId:jobId,agentId:previewAgent.metadata.id,previewAgent,previewRecognition,realtime,chunked:true,distributed:true}});
  if(!current())return;
  if(!started?.success)throw new Error(started?.error||'Falha no STT Live.');
  const context=new AudioContext({latencyHint:'interactive'});mic.context=context;await context.audioWorklet.addModule(chrome.runtime.getURL('mic-capture-worklet.js'));if(!current())return;
  const source=context.createMediaStreamSource(mic.stream),node=new AudioWorkletNode(context,'gemini-mic-capture',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]}),mute=context.createGain();mic.source=source;mic.node=node;mic.mute=mute;mute.gain.value=0;
  globalThis.LiveSttDiagnostics?.capture(mic,'worklet-ready');
  mic.audioQueue=new globalThis.DictationRuntime.AudioQueue({metrics:mic.metrics||(mic.metrics={}),send:payload=>chrome.runtime.sendMessage({type:'STT_LIVE_AUDIO',payload}),
   preserve:runtime.captureRecoveryMessage(message=>chrome.runtime.sendMessage(message),jobId,'audio'),
   onHalt:()=>runtime.haltCapture(mic),
   onFailure:async error=>{if(!pendingSttPreviews.has(jobId))return;globalThis.LiveSttDiagnostics?.ending(mic,error.stopReason||(error.code==='ACK_TIMEOUT'?'ack-timeout':error.code==='BACKPRESSURE'?'backpressure':'queue-error'));globalThis.LiveSttDiagnostics?.capture(mic,error.code==='ACK_TIMEOUT'?'ack-timeout':'error',{outcome:error.code==='ACK_TIMEOUT'?'ACK_TIMEOUT':'CONNECTION'});void chrome.runtime.sendMessage({type:'HUD_CAPTURE_STATE',payload:{jobId,status:'error'}}).catch(failure=>console.error('[STT capture state]',failure?.name||'Error'));await releaseLiveSttTest(mic);pendingSttPreviews.delete(jobId);mic.audioQueue.close();if(liveSttJobId===jobId){liveSttJobId=null;$('#sttStatus').textContent='❌ '+error.message;}try{await chrome.runtime.sendMessage({type:'STT_LIVE_CANCEL',payload:{jobId,playerId:jobId,microphoneReleased:mic.released===true}});}catch(failure){console.error('[STT cancel]',failure?.name||'Error');}},onProgress:()=>{if(!mic.lastDiagnosticAt||Date.now()-mic.lastDiagnosticAt>=1000){mic.lastDiagnosticAt=Date.now();globalThis.LiveSttDiagnostics?.capture(mic,'capture-progress');}}});
  mic.chunker=new globalThis.SttRealtime.CapturePipeline({jobId,realtime:true,continuous:true,adaptive:realtime,submitAudioChunk:packet=>{if(!current())throw Error('A captura foi encerrada antes de assumir este pacote.');let raw='';for(let i=0;i<packet.pcm.length;i+=0x8000)raw+=String.fromCharCode(...packet.pcm.subarray(i,i+0x8000));const owned=mic.audioQueue.pushCaptured({jobId,playerId:jobId,sampleRate:16000,...(packet.activityEndOnly?{activityEndOnly:true,packetSequence:packet.packetSequence}:packet.endOnly?{endOnly:true}:{audioBase64:btoa(raw)}),chunk:packet.chunk},packet.pcm.byteLength);if(!owned)throw Error('Fila sem espaço para assumir este pacote PCM.');},onDiagnostic:packet=>globalThis.LiveSttDiagnostics?.capture(mic,packet.stage,packet)});
  const vadSend=(operation,extra={})=>chrome.runtime.sendMessage({type:'STT_LOCAL_VAD',payload:{operation,jobId,...extra}});
  if(!started.localVad)throw Error('Silero + TEN indisponíveis.');
  mic.vad=new SttVadLocal.CaptureVad({jobId,analyze:({pcm,seq,final})=>vadSend('analyze',{seq,final,pcm:btoa(String.fromCharCode(...pcm))}),recover:()=>vadSend('open'),
   consume:(pcm,d)=>mic.chunker.push(pcm,d.base||Boolean((mic.chunker.chunk||mic.chunker.pendingActivityEnd)&&d.continuation),d),
   preserve:runtime.captureRecoveryMessage(message=>chrome.runtime.sendMessage(message),jobId,'vad'),
   onFallback:reason=>{if(reason==='preserving'){mic.unwatch?.();mic.source?.disconnect();mic.node?.disconnect();mic.stream?.getTracks().forEach(track=>track.stop());}$('#sttStatus').textContent='Silero + TEN · '+reason+' · PCM retido';},onFailure:error=>mic.audioQueue.onFailure(error),
   onDecision:(d,m)=>{if(d.base&&!mic.firstVoice){mic.firstVoice=true;globalThis.LiveSttDiagnostics?.mark?.(jobId,'stt-first-voice');}const e=d.evidence||{};$('#sttStatus').textContent='Silero '+((e.sileroProbability||0)*100).toFixed(1)+'% · TEN '+((e.tenProbability||0)*100).toFixed(1)+'% · '+(d.base?'confirmado':'aguardando')+' · recuperações '+m.recoveries;globalThis.LiveSttDiagnostics?.capture(mic,'vad-decision',{detector:'dual',...e,deadlines:m.deadlines,recoveries:m.recoveries});}});
  mic.chunker.config.preRollMs=800;
  if(await mic.vad.prepare(vadSend('open'))!==true)throw Error('Silero + TEN ainda indisponíveis.');
  if(!current())return;
  node.port.onmessage=event=>{
   if(event.data?.type==='trace-frame'){mic.traceFrame=event.data;return;}
   globalThis.DiagnosticsTraceHooks?.worklet(mic);
   if(event.data?.type==='capture-paused')return;
   if(event.data?.type==='capture-gap'&&current() ){
    mic.missingInputFrames=(mic.missingInputFrames||0)+event.data.missingInputFrames;
    globalThis.LiveSttDiagnostics?.capture(mic,'capture-state');
    return;
   }
   if(event.data?.type==='flushed'){mic.flushAcknowledged=true;mic.flushed?.();return;}if(!current())return;
   try{
   const input=new Float32Array(event.data);globalThis.FalaMermoVisual?.observe(jobId,input);const bytes=resampleLiveTest(input,context.sampleRate,mic);runtime.captureFrame(mic,input.length);if(!bytes.length)return;if(globalThis.LiveSttDiagnostics?.observe)globalThis.LiveSttDiagnostics.observe(mic,input,bytes);else{const m=mic.metrics;m.capturedBytes=(m.capturedBytes||0)+bytes.byteLength;m.captureChunks=(m.captureChunks||0)+1;m.capturedFrames=(m.capturedFrames||0)+input.length;}let raw='';if(!mic.chunker)for(let i=0;i<bytes.length;i+=0x8000)raw+=String.fromCharCode(...bytes.subarray(i,i+0x8000));const audioBase64=mic.chunker?undefined:btoa(raw);
   if(mic.vad)mic.vad.push(bytes);else if(mic.chunker)throw Error('Dupla confirmação indisponível.');else mic.audioQueue.push({jobId,playerId:jobId,audioBase64,sampleRate:16000},bytes.byteLength);mic.pending=mic.audioQueue.tail;
   }catch(error){void Promise.resolve().then(()=>mic.audioQueue.onFailure(error)).catch(failure=>console.error('[STT capture]',failure?.name||'Error'));}
  };
  mic.unwatch=globalThis.DictationRuntime.watchCapture(mic,{onFailure:error=>mic.audioQueue.onFailure(error),onState:()=>globalThis.LiveSttDiagnostics?.capture(mic,'capture-state')});
  source.connect(node).connect(mute).connect(context.destination);
  await context.resume();if(!current())return;if(context.state!=='running')throw Error('AudioContext do microfone não está running: '+context.state);globalThis.LiveSttDiagnostics?.capture(mic,'capture-running');mic.starting=false;$('#recordStt').textContent='⏹ Parar e transcrever';$('#sttStatus').textContent='Gravando via Live…';$('#sttResult').textContent='';
 }catch(error){pendingSttPreviews.delete(jobId);await releaseLiveSttTest(mic,'startup-error');if(mic.reserved)void chrome.runtime.sendMessage({type:'STT_LIVE_CANCEL',payload:{jobId,playerId:jobId,microphoneReleased:mic.released===true}}).catch(()=>{});if(liveSttJobId===jobId){liveSttJobId=null;$('#sttStatus').textContent='❌ '+(error.message||String(error));}}
 finally{renderTestState();}
}
function setupOptionsTransparency(){
 for(const [key,property,scope=document.documentElement] of [
  ['optionsStructureTransparency','--options-structure-transparency'],
  ['optionsInteriorTransparency','--options-interior-transparency'],
  ['labContainerTransparency','--lab-container-transparency',$('#workspace-panel-agents')],
  ['labElementTransparency','--lab-element-transparency',$('#workspace-panel-agents')],
 ]){
  const input=$('#'+key),output=$('#'+key+'Value');
  let pending,timer;
  function render(raw){
   const level=Number.isFinite(raw)?Math.round(clamp(raw,0,100,0)):Number(input.defaultValue);
   input.value=String(level);
   output.textContent=level+'%';
   input.setAttribute('aria-valuetext',output.textContent);
   scope.style.setProperty(property,String(level/100));
  }
  async function save(){
   clearTimeout(timer);
   if(pending===undefined)return;
   const value=pending;
   pending=undefined;
   try{await chrome.storage.local.set({[key]:value});}
   catch{notice('Não foi possível salvar a transparência das Opções.','bad');}
  }
  render(state[key]);
  input.addEventListener('input',()=>{
   pending=Number(input.value);
   render(pending);
   clearTimeout(timer);
   timer=setTimeout(save,180);
  });
  input.addEventListener('change',save);
  window.addEventListener('pagehide',save);
 }
}
function setupStorageOverview(){
 const button=$('#refreshStorageOverview'),list=$('#storageOverviewData'),status=$('#storageOverviewStatus');
 const cacheInput=$('#storageTtsCacheMiB'),cacheStatus=$('#storageTtsCacheStatus'),saveCache=$('#saveStorageTtsCache');
 if(Number.isInteger(state.storageTtsCacheMiB)&&state.storageTtsCacheMiB>=1&&state.storageTtsCacheMiB<=256)
  cacheInput.value=state.storageTtsCacheMiB;
 saveCache.onclick=async()=>{
  if(!cacheInput.reportValidity()||!Number.isInteger(cacheInput.valueAsNumber))return;
  saveCache.disabled=true;
  try{
   await chrome.storage.local.set({storageTtsCacheMiB:cacheInput.valueAsNumber});
   cacheStatus.textContent='Limite salvo. Áudio protegido já em memória é preservado.';
  }catch{cacheStatus.textContent='Não foi possível salvar o limite.';}
  finally{saveCache.disabled=false;}
 };
 const format=bytes=>bytes>0&&bytes<10486?bytes+' B':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(bytes/(1024*1024))+' MiB';
 const sum=rows=>rows.reduce((bytes,row)=>bytes+(Number.isSafeInteger(row.bytes)&&row.bytes>=0?row.bytes:0),0);
 const serialized=rows=>new TextEncoder().encode(JSON.stringify(rows)).byteLength;
 button.onclick=async()=>{
  if(button.disabled)return;
  button.disabled=true;
  status.textContent='Medindo armazenamento…';
  try{
   const archive=TaskArchive.getDefault();
   const [active,archived,tasks,history,local,localBytes,sessionBytes,runtime]=await Promise.all([
    SttRealtime.recovery.list(),archive.listRecoveries(),archive.listTasks(),archive.listHistory(),
    chrome.storage.local.get(['history','storageTtsCacheMiB']),
    chrome.storage.local.getBytesInUse(null),chrome.storage.session.getBytesInUse(null),
    chrome.runtime.sendMessage({type:'STORAGE_OVERVIEW_RUNTIME'}).catch(()=>null),
   ]);
   const tts=runtime?.audio,recent=local.history?.recentItems||[];
   const pinned=[...active,...archived].filter(row=>row.pinned===true);
   const rows=[
    ['Áudio STT registrado',format(sum(active)+sum(archived))+' · '+active.length+' recuperações na área ativa e '+archived.length+' arquivadas'],
    ['Áudio STT fixado',format(sum(pinned))+' · '+pinned.length+' recuperações'],
    ['Histórico e tarefas',format(serialized([recent,tasks,history])+(runtime?.jobBytes||0))+' estimados · '+(recent.length+tasks.length+history.length+(runtime?.jobCount||0))+' registros'+(runtime?.success?' locais e de sessão':' locais; sessão indisponível')],
    ['Cache PCM do TTS',tts?.success?(tts.offscreenPresent?format(tts.bytes)+' contabilizados de '+format(tts.maxBytes)+' · '+tts.players+' players PCM':'Sem documento de áudio ativo'):'Medição indisponível'],
    ['Chrome Storage Local',format(localBytes)+' informados pelo Chrome'],
    ['Chrome Storage Session',format(sessionBytes)+' informados pelo Chrome'],
   ];
   function usage(label,used,limit,unit=String,protectedCount=0){
    if(!Number.isFinite(used)||!Number.isFinite(limit)||limit<=0)return;
    const percent=100*used/limit,left=limit-used;
    rows.push([label,unit(used)+' de '+unit(limit)+' · '+percent.toLocaleString('pt-BR',{maximumFractionDigits:2})+
     '% · '+(left<0?'excedente ':'restante ')+unit(Math.abs(left))+(protectedCount?' · protegidos '+protectedCount:''),percent]);
   }
   const recovery=SttRealtime.recovery,protectedActive=active.filter(r=>r.pinned||r.state==='recording').length;
   usage('PCM STT ativo · lógico',sum(active),recovery.maxTotalBytes,format,protectedActive);
   usage('Recuperações ativas',active.length,recovery.maxActiveJobs,String,protectedActive);
   active.forEach((row,i)=>usage('Ditado ativo '+(i+1),row.bytes,recovery.maxJobBytes,format,row.pinned||row.state==='recording'?1:0));
   usage('Histórico recente',recent.length,local.history?.maxEntries||50,String,recent.filter(r=>r.pinned).length);
   if(local.history)usage('Histórico · JSON',serialized(local.history),6*1024*1024,format);
   if(runtime?.success){
    usage('Tarefas da sessão',runtime.jobCount,runtime.jobLimit,String,runtime.protectedCount);
    usage('Estado da sessão · lógico',runtime.stateBytes,runtime.stateLimit,format);
   }
   if(tts?.success)usage('PCM TTS · memória',tts.bytes,tts.maxBytes??(local.storageTtsCacheMiB||64)*1024*1024,format);
   usage('Cota Chrome Storage Session',sessionBytes,chrome.storage.session.QUOTA_BYTES,format);
   if(!chrome.runtime.getManifest().permissions?.includes('unlimitedStorage'))
    usage('Cota Chrome Storage Local',localBytes,chrome.storage.local.QUOTA_BYTES,format);
   const estimate=await navigator.storage?.estimate?.().catch(()=>null);
   usage('Cota da origem estimada pelo Chrome · não mede disco livre',estimate?.usage,estimate?.quota,format);
   list.replaceChildren(...rows.flatMap(([name,value,percent])=>{
    const title=document.createElement('dt'),detail=document.createElement('dd');
    title.textContent=name;detail.textContent=value;
    if(percent!==undefined){
     const bar=document.createElement('progress');bar.max=100;bar.value=Math.min(100,percent);
     bar.setAttribute('aria-label',name);bar.setAttribute('aria-valuetext',value);
     bar.style.cssText='display:block;width:100%;height:8px;accent-color:'+(percent>90?'#ef4444':percent>70?'#eab308':'#22c55e');
     detail.append(bar);
    }
    return [title,detail];
   }));
   status.textContent='Consulta em '+new Date().toLocaleString('pt-BR')+'. A medição não executa limpeza.';
  }catch{
   status.textContent='Não foi possível medir todas as categorias. Tente novamente.';
  }finally{button.disabled=false;}
 };
}
async function main(){
 initTabs();
 initVoiceControls();
 await loadState();
 setupOptionsTransparency();
 setupLab();
 setupAgentCarousel();
 setupAgentIconChoices();
 setupColorCarousel();
 newAgentDraft();
 if(location.hash==='#sttRecognition')showOptionsArea('sttRecognition');
 document.addEventListener('visibilitychange',()=>{if(document.hidden)void flushAgentDrafts();});
 window.addEventListener('pagehide',()=>void flushAgentDrafts());
 setupAgentBindings();
 setupAgentNavigation();
 setupApi();
 setupTtsTest();
 setupTtsRanking();
 setupSttTest();
 setupHistory();
 setupStorageOverview();
 setupMisc();
 setupLiveOptions();
 $('#storageBadge').textContent='Armazenamento local · '+state.agents.customAgents.length+' personalizados';
}
main().catch(e=>{console.error(e);$('#storageBadge').textContent='Erro: '+(e?.message||String(e));$('#storageBadge').classList.add('bad')});
