'use strict';

const ACTIVITY_LABELS = {tts:'Narração', stt:'Ditado', lens:'Lens'};
const ACTIVITY_STATES = {completed:'Concluído', success:'Concluído', error:'Erro', cancelled:'Cancelado'};
let archivedActivities = [];
let activityArchiveError = false;
let activityLiveJobs = new Map();

function activityType(item) {
  const type = String(item.type || '').toLowerCase();
  return item.source === 'lens' || ['lens','vision'].includes(type) ? 'lens' : type;
}
function setActivityArchive(tasks, history) {
  archivedActivities = [
    ...tasks.filter(entry => entry.task?.historyStatus !== 'disabled').map(({task, settings, archivedAt}) => ({
      ...task, timestamp:task.lensAnalyzedAt || task.updatedAt || task.createdAt || archivedAt,
      ...(task.lensAnalyzedAt ? {status:'success',error:undefined, durationMs:Math.max(0,task.lensAnalyzedAt-task.createdAt)} : {}),
      agentName:settings?.agentSnapshot?.metadata?.name,
      sttMode:settings?.sttRecognition && (settings.sttRecognition.mode || 'VERBATIM'),
      lensLanguage:task.lensLanguage || settings?.outputLanguage,
    })),
    ...history.map(record => ({...record.item, archiveHistoryId:record.id, timestamp:record.item?.timestamp || record.archivedAt})),
  ];
  activityArchiveError = false;
  renderHistory();
}
function activityRecords() {
  const entries = new Map();
  for (const entry of [...archivedActivities, ...(state.history.recentItems || [])]) {
    const key = entry.jobId || entry.id;
    if (!key || !Object.hasOwn(ACTIVITY_LABELS, activityType(entry))) continue;
    entries.set(key, {...entries.get(key), archiveHistoryId:undefined, ...entry});
  }
  return [...entries.values()].sort((a,b) => (b.timestamp || 0) - (a.timestamp || 0));
}
function activityHeading(item) {
  if (item.source === 'interpretation') return 'Narração · Interpretação de seleção';
  if (item.source === 'translation') return 'Narração · Tradução';
  if (activityType(item) === 'lens' && item.lensMode) return item.lensMode === 'interpret' ? 'Lens · Interpretação' : 'Lens · Leitura Literal';
  return ACTIVITY_LABELS[activityType(item)];
}
function activityMetadata(item) {
  const agent = item.agentName || allAgents().find(persona => persona.metadata.id === item.agentId)?.metadata.name || item.agentId;
  return [
    item.timestamp ? fmtDate(item.timestamp) : '',
    agent,
    item.sttMode,
    item.lensLanguage === 'pt-BR' ? 'Tradução (PT-BR)' : item.lensLanguage === 'original' ? 'Original' : '',
    Number.isFinite(item.durationMs) ? new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(item.durationMs / 1000)+' s' : '',
    item.incomplete ? 'Resultado incompleto' : '',
  ].filter(Boolean);
}
function activityText(item) { return item.text || item.partialText || item.previewText || ''; }
function activityElement(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
function renderHistory() {
  const entries = activityRecords();
  for (const [type,id] of Object.entries({tts:'historyList', stt:'dictationHistory', lens:'lensHistory'})) {
    const target = document.getElementById(id);
    const activeKey = target.contains(document.activeElement) && document.activeElement.dataset.activityId;
    const rows = entries.filter(item => activityType(item) === type).map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'activity-entry';
      button.dataset.activityId = item.jobId || item.id;
      button.append(
        activityElement('strong', activityHeading(item)),
        activityElement('span', ACTIVITY_STATES[item.status] || item.status || 'Estado indisponível', 'muted'),
        activityElement('span', activityMetadata(item).join(' · '), 'activity-meta muted'),
        activityElement('span', activityText(item) || 'Sem texto registrado.', 'activity-preview'),
      );
      button.onclick = () => openActivity(item, button);
      return button;
    });
    if (!rows.length) rows.push(activityElement('p', 'Nenhuma atividade registrada.', 'activity-empty muted'));
    if (activityArchiveError) rows.push(activityElement('p', 'Arquivo local indisponível. São exibidos os resultados recentes.', 'muted'));
    target.replaceChildren(...rows);
    if (activeKey) rows.find(row => row.dataset.activityId === activeKey)?.focus({preventScroll:true});
  }
}
async function historyAction(type, payload) {
  const response = await chrome.runtime.sendMessage({type,payload});
  if (!response?.success) throw Error(response?.error || 'A tarefa está indisponível.');
  if (response.state) globalHudPanel?.update(response.state);
  return response;
}
function openActivity(item, trigger) {
  const dialog = $('#activityDetails'), body = $('#activityDetailsBody');
  const type = activityType(item), text = activityText(item);
  dialog.dataset.tone = type;
  $('#activityTitle').textContent = activityHeading(item);
  const metadata = [...activityMetadata(item), ACTIVITY_STATES[item.status] || item.status].filter(Boolean);
  body.replaceChildren(activityElement('p', metadata.join(' · '), 'muted'));
  if (type === 'lens') body.append(activityElement('p', 'Imagem da captura indisponível no histórico local.', 'muted'));
  if (text && !item.text && !item.partialText) body.append(activityElement('p', 'Este registro contém apenas a prévia armazenada.', 'muted'));
  body.append(activityElement('pre', text || 'Sem texto registrado.', 'instruction-text'));
  if (item.errorDetails || item.error) body.append(activityElement('p', item.errorDetails || item.error,'bad'));
  const actions = document.createElement('div');
  actions.className = 'row';
  const feedback = activityElement('p', '', 'status');
  feedback.setAttribute('role','status');
  const addAction = (label, action) => actions.append(archiveButton(label, async event => {
    const control = event.currentTarget;
    control.disabled = true;
    try { await action(control); }
    catch (error) { feedback.textContent = error.message || 'Ação indisponível.'; }
    finally { control.disabled = false; }
  }));
  if (text) addAction('Copiar texto', async () => {
    await navigator.clipboard.writeText(text);
    feedback.textContent = 'Texto copiado.';
  });
  if (item.jobId) {
    let pinned = item.pinned === true;
    addAction(pinned ? 'Desafixar' : 'Fixar', async button => {
      if (item.archiveHistoryId) {
        const updated = await TaskArchive.getDefault().setHistoryPinned(item.archiveHistoryId, !pinned);
        if (!updated) throw Error('O registro arquivado está indisponível.');
      } else {
        await historyAction('HUD_GLOBAL_PIN',{jobId:item.jobId,pinned:!pinned});
      }
      pinned = !pinned;
      button.textContent = pinned ? 'Desafixar' : 'Fixar';
      void refreshArchives();
    });
    addAction('Abrir nos controles de tarefa', async () => {
      await historyAction('HUD_GLOBAL_REOPEN',{jobId:item.jobId});
      dialog.close();
      showOptionsArea('history');
      $('#globalHudPanel').scrollIntoView({block:'start'});
    });
  }
  const job = activityLiveJobs.get(item.jobId);
  const playback = job?.type === 'STT' ? job.narration : job;
  if (type === 'tts' && ['playing','paused'].includes(playback?.status) && playback.progress?.availableEnd > 0) {
    let paused = playback.status === 'paused';
    addAction(paused ? 'Retomar áudio' : 'Pausar áudio', async button => {
      await historyAction('HUD_GLOBAL_COMMAND',{jobId:item.jobId,requestId:playback.requestId,action:paused ? 'resume' : 'pause'});
      paused = !paused;
      button.textContent = paused ? 'Retomar áudio' : 'Pausar áudio';
    });
  } else if (type === 'tts') {
    body.append(activityElement('p','Áudio indisponível neste registro.','muted'));
  }
  body.append(actions,feedback);
  dialog.addEventListener('close', () => {
    if (trigger.isConnected) trigger.focus({preventScroll:true});
    else document.querySelector('[data-activity][aria-selected="true"]')?.focus({preventScroll:true});
  }, {once:true});
  dialog.showModal();
}
