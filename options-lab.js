'use strict';

const NARRATION_SUGGESTIONS = {
  ttsAudioProfile: ['Acolhedor', 'Narrador profissional', 'Apresentador de podcast', 'Professor didático', 'Locutor cinematográfico'],
  ttsScene: ['Podcast', 'Audiolivro', 'Noticiário', 'Tutorial', 'Documentário'],
  ttsDelivery: ['Natural', 'Conversacional', 'Dramático', 'Didático', 'Teatral'],
  ttsEmotion: ['Sereno', 'Entusiasmado', 'Empático', 'Bem-humorado', 'Misterioso'],
  ttsAccent: ['Brasileiro neutro', 'Paulista', 'Carioca', 'Mineiro', 'Gaúcho'],
  ttsPace: ['Lento', 'Moderado', 'Acelerado', 'Dinâmico', 'Cadenciado'],
  ttsPauses: ['Mínimas', 'Naturais', 'Prolongadas', 'Dramáticas', 'Estratégicas'],
  ttsArticulation: ['Suave', 'Clara', 'Precisa', 'Marcada', 'Espontânea'],
  ttsPronunciation: ['Natural', 'Técnica', 'Formal', 'Regional', 'Adaptada a estrangeirismos'],
  ttsProsody: ['Uniforme', 'Suave', 'Expressiva', 'Melódica', 'Dramática'],
  ttsIntensity: ['Intimista', 'Suave', 'Equilibrada', 'Enfática', 'Vibrante'],
  ttsDirectorNotes: ['Priorizar naturalidade', 'Destacar palavras-chave', 'Valorizar diálogos', 'Enfatizar informações importantes', 'Preservar o estilo original'],
};

const STT_DIRECTIONS = {
  format: ['Formato do texto', [['Texto corrido', 'Mantenha o texto corrido.'], ['Parágrafos', 'Separe as ideias em parágrafos.'], ['Listas', 'Organize enumerações explícitas em listas.']]],
  punctuation: ['Pontuação', [['Preservar', 'Mantenha a pontuação da transcrição.'], ['Pontuar frases', 'Pontue as frases de acordo com o sentido.']]],
  corrections: ['Correções', [['Preservar palavras', 'Preserve as palavras reconhecidas.'], ['Erros evidentes', 'Corrija apenas erros ortográficos inequívocos, preservando o sentido.']]],
  terms: ['Termos específicos', [['Preservar termos', 'Mantenha nomes próprios, siglas e termos técnicos.'], ['Preservar grafia', 'Preserve a grafia original de nomes próprios, siglas e termos técnicos.']]],
};
const LENS_LITERAL_DIRECTIONS = {
  order: ['Ordem de leitura', [['Colunas', 'columns'], ['Linhas', 'lines']]],
  structure: ['Estrutura em foco', [['Tabelas', 'tables'], ['Listas', 'lists']]],
};
const LENS_INTERPRET_DIRECTIONS = {
  style: ['Estilo', [['Descritivo', 'Descreva os elementos visíveis e suas relações.'], ['Didático', 'Explique o que é visível em linguagem acessível.']]],
  depth: ['Profundidade', [['Resumida', 'Apresente apenas os pontos essenciais da imagem.'], ['Detalhada', 'Detalhe os elementos relevantes para entender a imagem.']]],
  focus: ['Contexto visual', [['Elementos visíveis', 'Limite as conclusões ao que pode ser observado.'], ['Contextualizar', 'Explique o contexto visual distinguindo inferências de observações.']]],
};

const choices = new Map();
function addChoice(input, readOptions, {custom = false} = {}) {
  const label = input.labels[0];
  const line = document.createElement('div');
  line.className = 'choice-line';
  const control = document.createElement('div');
  control.className = 'choice-control';
  control.setAttribute('role', 'group');
  const name = label.textContent;
  control.setAttribute('aria-label', name);
  const previous = document.createElement('button');
  const next = document.createElement('button');
  const output = document.createElement('output');
  output.id = input.id + '-choice';
  previous.type = next.type = 'button';
  previous.textContent = '‹';
  next.textContent = '›';
  previous.setAttribute('aria-label', name + ' · opção anterior');
  next.setAttribute('aria-label', name + ' · próxima opção');
  previous.setAttribute('aria-describedby', output.id);
  next.setAttribute('aria-describedby', output.id);
  control.append(previous, output, next);
  input.before(line);
  line.append(label, control);
  let extra;
  if (custom) {
    extra = document.createElement('div');
    extra.className = 'choice-extra';
    extra.inert = true;
    const content = document.createElement('div');
    input.before(extra);
    extra.append(content);
    content.append(input);
    input.classList.add('choice-custom');
    input.placeholder = 'Orientação personalizada';
  }
  let editing = false;
  let customValue = '';
  let openTimer;
  let focusOnOpen = false;
  let slide;
  function cancelOpening() {
    clearTimeout(openTimer);
    openTimer = undefined;
    focusOnOpen = false;
  }
  function paintCustom(isCustom) {
    if (!isCustom) {
      cancelOpening();
      extra.inert = true;
      label.htmlFor = previous.id;
    } else if (extra.inert && openTimer === undefined) {
      label.htmlFor = previous.id;
      openTimer = setTimeout(() => {
        openTimer = undefined;
        extra.inert = false;
        label.htmlFor = input.id;
        if (focusOnOpen && control.contains(document.activeElement)) input.focus({preventScroll:true});
        focusOnOpen = false;
      }, 3000);
    }
  }
  function paint() {
    const options = readOptions();
    const index = options.findIndex(option => option[1] === input.value);
    const isCustom = custom && (editing || (index < 0 && Boolean(input.value)));
    if (custom) paintCustom(isCustom);
    else {
      input.hidden = true;
      label.htmlFor = previous.id;
    }
    output.textContent = isCustom ? 'Personalizado' : options[index]?.[0] || input.value || 'Sem preferência';
    previous.disabled = next.disabled = input.disabled || options.length < 2;
  }
  previous.id = input.id + '-previous';
  function move(step) {
    if (input.disabled) return;
    const options = readOptions();
    const index = editing ? options.length : options.findIndex(option => option[1] === input.value);
    if (editing || (custom && index < 0)) customValue = input.value;
    const count = options.length + Number(custom);
    const nextIndex = ((index < 0 ? options.length : index) + step + count) % count;
    editing = custom && nextIndex === options.length;
    focusOnOpen = editing;
    input.value = editing ? customValue : options[nextIndex][1];
    input.dispatchEvent(new Event('input', {bubbles: true}));
    if (count > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      slide?.cancel();
      slide = output.animate([{translate: (step * 9) + 'px', opacity: .45}, {translate: '0px', opacity: 1}],
        {duration: 200, easing: 'ease-out'});
    }
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  control.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    move(event.key === 'ArrowRight' ? 1 : -1);
  };
  input.addEventListener('input', paint);
  choices.set(input.id, {paint, snapshot() {
    if (!custom) return;
    const raw = input.value !== input.value.trim() ? input.value : undefined;
    if (editing || customValue || raw !== undefined) return {editing, customValue, raw};
  }, reset(snapshot) {
    editing = snapshot?.editing === true;
    customValue = snapshot?.customValue || '';
    if (typeof snapshot?.raw === 'string') input.value = snapshot.raw;
    cancelOpening();
    if (extra) extra.inert = true;
    paint();
  }});
  paint();
}

function buildDirectionControls(container, definitions, custom, allowEmpty = true) {
  for (const [key, [name, options]] of Object.entries(definitions)) {
    const field = document.createElement('div');
    field.className = 'field';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.id = container.id + '-' + key;
    label.htmlFor = input.id;
    label.textContent = name;
    field.append(label, input);
    container.append(field);
    addChoice(input, () => allowEmpty ? [['Sem preferência', ''], ...options] : options, {custom});
    input.addEventListener('input', pullAgentFromFields);
  }
}
function syncDirectionControls(agent, fromFields) {
  const groups = [
    ['sttBuilder', 'sttDirections', STT_DIRECTIONS],
    ['lensLiteralBuilder', 'lensLiteralDirections', LENS_LITERAL_DIRECTIONS],
    ['lensInterpretBuilder', 'lensInterpretationDirections', LENS_INTERPRET_DIRECTIONS],
  ];
  for (const [id, property, definitions] of groups) {
    const values = agent.instructions[property] || {};
    for (const key of Object.keys(definitions)) {
      const input = $('#' + id + '-' + key);
      if (fromFields) {
        if (input.value.trim()) values[key] = input.value.trim();
        else delete values[key];
      } else {
        input.value = values[key] || '';
      }
    }
    if (fromFields && Object.keys(values).length) agent.instructions[property] = values;
    else if (fromFields) delete agent.instructions[property];
  }
  const vocabulary = $('#agentVocabulary');
  if (fromFields) {
    agent.live.stt.customVocabulary = [...new Set(vocabulary.value.split('\n').map(term => term.trim()).filter(Boolean))];
  } else {
    vocabulary.value = Array.isArray(agent.live.stt.customVocabulary) ? agent.live.stt.customVocabulary.join('\n') : '';
  }
}

function syncSelectionInterpretation(agent, fromFields) {
  const direction = $('#selectionInterpretationDirection');
  const controls = Object.keys(SelectionInterpretation.fields).map(key => [
    key, $('#selectionInterpretationBuilder-' + key),
  ]);
  if (fromFields) {
    agent.instructions.selectionInterpretation = SelectionInterpretation.normalize({
      ...Object.fromEntries(controls.map(([key, input]) => [key, input.value])), direction: direction.value,
    });
  } else {
    const values = SelectionInterpretation.normalize(agent.instructions.selectionInterpretation);
    for (const [key, input] of controls) input.value = values[key];
    direction.value = values.direction;
  }
}

function renderAgentInstructions() {
  if (!currentAgent || !$('#instruction-tts')) return;
  renderInstructions($('#instruction-interpretation'), [
    ['Instrução enviada ao Gemini Live', SelectionInterpretation.buildInstruction(currentAgent)],
  ]);
  const voice = $('#ttsBuilderStatus');
  const live = currentAgent.live || {};
  renderInstructions($('#instruction-page-interpretation'), [
    ['Instrução efetiva enviada ao interpretador de páginas', PageInterpretation.buildInstruction(
      currentAgent, currentAgent.instructions?.pageInterpretationDirection,
    )],
  ]);
  renderInstructions($('#instruction-lens-interpretation'), [
    ['Interpretação visual · análise da imagem', LiveConfig.buildLensInstruction(
      LiveConfig.lensAnalysisOptions(currentAgent, 'interpret', state.ui?.lensOutputLanguage),
    )],
  ]);
  try {
    const options = LiveConfig.buildAgentLiveOptions(currentAgent, state.audio, state.models);
    const {setup} = LiveConfig.buildLiveSessionConfig(options);
    const json = live.jsonMode === 'override' && (typeof live.advancedJson === 'string' ? JSON.parse(live.advancedJson) : live.advancedJson);
    const overridden = live.jsonMode === 'complete' || json?.setup?.systemInstruction?.parts;
    voice.textContent = overridden ? 'O JSON Live define as instruções deste agente.' : 'Escolha sugestões ou escreva suas próprias orientações.';
    renderInstructions($('#instruction-tts'), [
      ['Voz · ' + (setup.generationConfig.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName || 'Padrão do modelo'),
        setup.systemInstruction.parts.map(part => part.text).join('\n\n')],
    ]);
  } catch (error) {
    renderInstructions($('#instruction-tts'), [['Configuração inválida', error.message]]);
    voice.textContent = 'Revise os parâmetros Live na Central Técnica.';
  }
  const realtime = state.ui?.dictationInsertion === 'realtime';
  const transformation = LiveConfig.agentSttTransformation(currentAgent, realtime);
  const mode = LiveConfig.normalizeSttRecognition(state.sttRecognition).mode || 'VERBATIM';
  const label = transformation.applied ? 'Transformação após o reconhecimento' : 'Instrução da persona (inativa nesta configuração)';
  renderInstructions($('#instruction-stt'), [[label, transformation.instruction || 'Sem instruções adicionais.']]);
  $('#sttTestConfig').textContent = 'Próximo teste · ' + mode + ' · ' + (transformation.applied ? 'com transformação' : 'sem transformação');
  const language = state.ui?.lensOutputLanguage;
  renderInstructions($('#instruction-lens'), [
    ['Leitura Literal · análise da imagem', LiveConfig.buildLensInstruction(LiveConfig.lensAnalysisOptions(currentAgent, 'literal', language))],
    ['Leitura Literal · direção para narrar o resultado', LiveConfig.lensInstructions(currentAgent).lensReadingInstruction],
  ]);
}
function renderInstructions(container, entries) {
  const nodes = [];
  for (const [title, text] of entries) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    const content = document.createElement('pre');
    content.className = 'instruction-text';
    content.textContent = text;
    nodes.push(heading, content);
  }
  container.replaceChildren(...nodes);
}

let lensTestRun = null;
function readLensImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(file);
  });
}
async function runLensTest() {
  const file = $('#lensTestImage').files[0];
  const status = $('#lensTestStatus'), result = $('#lensTestResult');
  if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    status.textContent = 'Selecione uma imagem PNG, JPEG ou WebP de até 8 MB.';
    return;
  }
  const run = lensTestRun = {jobId:'options-lens-'+crypto.randomUUID(), sent:false};
  const previewAgent = clone(currentAgent), mode = $('#lensTestMode').value;
  const outputLanguage = state.ui.lensOutputLanguage || 'original';
  result.hidden = true;
  status.textContent = 'Preparando imagem…';
  renderTestState();
  try {
    const imageBase64 = await readLensImage(file);
    if (lensTestRun !== run) return;
    run.sent = true;
    status.textContent = 'Analisando via Lens Live…';
    const reply = await chrome.runtime.sendMessage({type:'OPTIONS_LENS_TEST', payload:{
      jobId:run.jobId, imageBase64, mimeType:file.type, previewAgent, mode, outputLanguage,
    }});
    if (lensTestRun !== run) return;
    if (reply?.cancelled) {
      status.textContent = 'Análise cancelada.';
    } else {
      if (!reply?.success) throw Error(reply?.error || 'Falha na análise Lens.');
      result.textContent = reply.data || LiveConfig.SELECTION_NO_TEXT;
      result.hidden = false;
      status.textContent = 'Análise concluída.';
    }
  } catch (error) {
    if (lensTestRun === run) status.textContent = error.message;
  } finally {
    if (lensTestRun === run) lensTestRun = null;
    renderTestState();
  }
}
async function cancelLensTest() {
  const run = lensTestRun;
  if (!run) return;
  if (run.sent) {
    const reply = await chrome.runtime.sendMessage({type:'OPTIONS_LENS_CANCEL',payload:{jobId:run.jobId}});
    if (lensTestRun !== run) return;
    if (!reply?.success) throw Error(reply?.error || 'O Lens não confirmou o cancelamento.');
  }
  lensTestRun = null;
  $('#lensTestStatus').textContent = 'Análise cancelada.';
  renderTestState();
}

let interpretationTestRun = null;
function finishInterpretationTest(run, message) {
  if (interpretationTestRun !== run) return;
  interpretationTestRun = null;
  $('#interpretSelectionStatus').textContent = message;
  renderTestState();
}
async function runInterpretationTest() {
  const text = $('#interpretSelectionText').value;
  const status = $('#interpretSelectionStatus');
  if (!text.trim()) {
    status.textContent = 'Digite o texto de teste.';
    return;
  }
  pullAgentFromFields();
  const run = interpretationTestRun = {jobId:'interpretation-'+crypto.randomUUID(), pending:true};
  const result = $('#interpretSelectionResult');
  result.hidden = true;
  result.textContent = '';
  status.textContent = 'Interpretando via Gemini Live…';
  renderTestState();
  try {
    const reply = await chrome.runtime.sendMessage({type:'INTERPRET_SELECTION',payload:{
      jobId:run.jobId, text, previewAgent:clone(currentAgent),
    }});
    if (interpretationTestRun !== run) return;
    run.pending = false;
    if (typeof reply?.data === 'string') {
      result.textContent = reply.data;
      result.hidden = false;
    }
    if (reply?.cancelled) finishInterpretationTest(run,'Interpretação cancelada.');
    else if (!reply?.success) finishInterpretationTest(run,reply?.error||'Falha na interpretação.');
    else if (run.terminal) finishInterpretationTest(run,run.terminal);
    else status.textContent = 'Resultado pronto. Narrando…';
  } catch (error) {
    finishInterpretationTest(run,error.message||'Falha na interpretação.');
  }
}
async function cancelInterpretationTest() {
  const run = interpretationTestRun;
  if (!run) return;
  const reply = await chrome.runtime.sendMessage({type:'OPTIONS_INTERPRET_CANCEL',payload:{jobId:run.jobId}});
  if (!reply?.success) throw Error(reply?.error||'Cancelamento não confirmado.');
  finishInterpretationTest(run,'Interpretação cancelada.');
}

function renderTestState() {
  const card = $('#labTest');
  if (!card) return;
  const mode = card.dataset.tone;
  card.dataset.running = String(Boolean({tts:livePreview,stt:liveSttJobId,interpret:interpretationTestRun,lens:lensTestRun}[mode]));
  $('#liveTest').disabled = Boolean(livePreview||interpretationTestRun);
  $('#interpretSelectionTest').disabled = Boolean(livePreview||interpretationTestRun);
  $('#interpretSelectionCancel').disabled = !interpretationTestRun;
  $('#testTts').disabled = Boolean(livePreview);
  $('#livePause').disabled = !livePreview?.ready || livePreview.commandPending === true;
  $('#livePause').textContent = livePreview?.paused ? 'Retomar' : 'Pausar';
  $('#liveStop').disabled = !livePreview;
  $('#lensTest').disabled = Boolean(lensTestRun);
  $('#lensCancel').disabled = !lensTestRun;
}

function setupLab() {
  for (const [id, suggestions] of Object.entries(NARRATION_SUGGESTIONS)) {
    addChoice($('#'+id), () => [['Sem preferência',''], ...suggestions.map(value => [value,value])], {custom:true});
  }
  for (const id of ['liveVoice', 'lensOutputLanguage', 'ambience', 'lensTestMode', 'agentCategory',
    'sttRecognitionMode', 'sttRecognitionLanguage']) {
    const input = $('#'+id);
    addChoice(input, () => [...input.options].map(option => [option.textContent, option.value]));
  }
  buildDirectionControls($('#sttBuilder'), STT_DIRECTIONS, true);
  buildDirectionControls($('#lensLiteralBuilder'), LENS_LITERAL_DIRECTIONS, false);
  buildDirectionControls($('#lensInterpretBuilder'), LENS_INTERPRET_DIRECTIONS, true);
  const interpretationOptions = Object.fromEntries(Object.entries(SelectionInterpretation.fields).map(([key, [label, values]]) => [
    key, [label, values.map(value => [value, value])],
  ]));
  buildDirectionControls($('#selectionInterpretationBuilder'), interpretationOptions, false, false);
  $('#selectionInterpretationDirection').addEventListener('input', pullAgentFromFields);
  $('#agentVocabulary').addEventListener('input', pullAgentFromFields);
  $('#lensOutputLanguage').addEventListener('input', async event => {
    const value = event.target.value;
    try {
      const response = await chrome.runtime.sendMessage({type:'HUD_QUICK_SETTING',payload:{setting:'lensOutputLanguage',value}});
      if (!response?.success) throw Error(response?.error || 'Falha ao salvar o idioma do Lens.');
    } catch (error) {
      renderLensLanguage();
      notice(error.message, 'bad');
    }
  });
  $('#copyInstructions').onclick = async () => {
    const sections = $$('.instruction-item').map(section => section.querySelector('summary').textContent + '\n' +
      [...section.querySelectorAll('h3,pre')].map(node => node.textContent).join('\n'));
    try {
      await navigator.clipboard.writeText(sections.join('\n\n'));
      notice('Instruções copiadas.');
    } catch {
      notice('Não foi possível acessar a área de transferência.', 'bad');
    }
  };
  $('#lensTest').onclick = runLensTest;
  $('#lensCancel').onclick = () => cancelLensTest().catch(error => { $('#lensTestStatus').textContent = error.message; });
  $('#interpretSelectionTest').onclick = runInterpretationTest;
  $('#interpretSelectionCancel').onclick = () => cancelInterpretationTest().catch(error => {
    $('#interpretSelectionStatus').textContent = error.message;
  });
  chrome.runtime.onMessage.addListener(message => {
    const run = interpretationTestRun, event = message.payload;
    if (message.type !== 'LIVE_OPTIONS_EVENT' || !run || event?.jobId !== run.jobId) return;
    if (event.event === 'generation-complete') run.check = event.narrationCheck;
    const terminal = {
      ended:run.check||'Narração concluída.', cancelled:'Interpretação cancelada.',
      error:event.error||'Falha ao narrar o resultado.',
    }[event.event];
    if (terminal) {
      run.terminal = terminal;
      if (!run.pending) finishInterpretationTest(run,terminal);
    }
  });
  window.addEventListener('pagehide', () => {
    if (lensTestRun?.sent) void chrome.runtime.sendMessage({type:'OPTIONS_LENS_CANCEL',payload:{jobId:lensTestRun.jobId}}).catch(()=>{});
    if (interpretationTestRun) void chrome.runtime.sendMessage({type:'OPTIONS_INTERPRET_CANCEL',payload:{jobId:interpretationTestRun.jobId}}).catch(()=>{});
  });
  renderLensLanguage();
  renderTestState();
}

function renderLensLanguage() {
  $('#lensOutputLanguage').value = state.ui.lensOutputLanguage || 'original';
  choices.get('lensOutputLanguage').paint();
}
