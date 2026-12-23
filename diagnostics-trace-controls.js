(() => {
'use strict';
const element = id => document.getElementById('deep-' + id);
const states = { disabled: 'Desativado', armed: 'Armado', collecting: 'Coletando',
  degraded: 'Degradado', suspended: 'Suspenso', draining: 'Drenando', closed: 'Encerrado' };
const reasons = {
  'offscreen-context-unverified': 'documento offscreen não confirmado',
  'offscreen-grant-failed': 'autorização offscreen não entregue',
  'offscreen-not-associated': 'tarefa terminou sem produtor offscreen',
  'offscreen-disconnected': 'produtor offscreen desconectado',
  'operational-pressure': 'pressão do armazenamento operacional', 'estimate-unavailable': 'estimativa da origem indisponível',
  'quota-reserve': 'reserva de quota atingida', 'quota-write': 'gravação recusada por quota',
  'logical-limit': 'limite total atingido', 'task-limit': 'limite por tarefa atingido', 'offscreen-unavailable': 'contexto de áudio indisponível',
  'near-storage-limit': 'próximo do limite de armazenamento', 'writer-pressure': 'fila do escritor sob pressão',
  'source-limit': 'limite de origens', 'writer-unavailable': 'escritor indisponível',
  'database-blocked': 'aguardando fechamento de uma conexão do banco diagnóstico',
  'export-pause': 'coleta pausada durante exportação', 'delete-failed': 'exclusão do banco diagnóstico falhou', deleting: 'exclusão em andamento',
  integrity: 'falha de integridade', expiry: 'prazo expirado',
  'drain-uncertain': 'encerramento solicitado', 'context-lost': 'tarefa ou contexto encerrado'
};
const scopes = { next: 'próxima STT', active: 'tarefa selecionada', window: 'janela autorizada' };
const limits = ['totalMiB', 'warningMiB', 'taskMiB', 'ttlHours', 'originMiB', 'originEvents', 'writerMiB', 'writerEvents'];
const mib = value => value === null ? 'indisponível' : `${Math.max(0, value / (1024 * 1024)).toFixed(1)} MiB`;
const command = (type, details = {}) => chrome.runtime.sendMessage({ type: 'TRACE_DEVELOPMENT_' + type, ...details });
let current, busy = false, loaded = false;

function scopeFields() {
  const mode = element('mode').value;
  element('task-label').hidden = mode !== 'active';
  element('stt-label').hidden = mode !== 'window';
  element('tts-label').hidden = mode === 'next';
}

function render(state) {
  const selector = element('task'), selected = selector.value;
  const choices = Array.from(selector.options).map(option => option.value);
  if (choices.length !== state.jobs.length || state.jobs.some((job, index) => job.jobId !== choices[index])) {
    selector.replaceChildren(...state.jobs.map((job, index) => new Option(`${job.type} · tarefa ${index + 1}`, job.jobId)));
    if (state.jobs.some(job => job.jobId === selected)) selector.value = selected;
  }
  const editable = ['closed', 'disabled'].includes(state.phase) || !state.mode && !state.deleting;
  element('arm').disabled = !editable || state.deleting;
  element('stop').disabled = !state.mode || state.phase === 'draining' || state.deleting;
  element('delete').disabled = state.deleting;
  element('limits').disabled = state.deleting;
  for (const key of limits.slice(4)) element(key).disabled = !editable;
  if (!loaded) for (const key of limits) element(key).value = state.settings[key];
  loaded = true;
  const parts = [states[state.phase] ?? state.phase];
  if (state.mode) parts.push(`escopo ${scopes[state.mode]} (${state.types.join(', ')})`);
  if (state.rawPcm) parts.push('PCM de origem autorizado');
  if (state.expires) parts.push(`até ${new Date(state.expires).toLocaleTimeString('pt-BR')}`);
  if (state.offscreenNotice) parts.push(reasons[state.offscreenNotice] || state.offscreenNotice);
  else if (state.offscreenPending) parts.push('aguardando associação do offscreen');
  if (state.reason) parts.push(reasons[state.reason] || 'falha de diagnóstico');
  parts.push(`fila recebida ${state.queuedEvents} itens / ${mib(state.queuedBytes)} · ${state.sources} origens`);
  parts.push(`armazenamento ${mib(state.storedBytes)} / ${state.settings.totalMiB} MiB`);
  parts.push(`folga na origem ${mib(state.available)} · espaço físico ${mib(state.physicalAvailable)}`);
  parts.push(`lacunas ${state.gapCount}${state.gapCountIncomplete ? ' ou mais' : ''} · rejeições locais ${state.schemaRejected}`);
  if (state.expiredTasks) parts.push(`${state.expiredTasks} tarefas expiradas`);
  if (state.lastCommitAt) parts.push(`última gravação ${new Date(state.lastCommitAt).toLocaleTimeString('pt-BR')}`);
  const value = parts.join(' · ');
  if (element('status').textContent !== value) element('status').textContent = value;
}

async function refresh() {
  if (busy || document.hidden) return;
  busy = true;
  try {
    const response = await command('STATUS');
    if (response?.success) render(current = response);
    else if (!response?.busy) element('status').textContent = 'Estado da coleta de desenvolvimento indisponível.';
  } catch { element('status').textContent = 'Estado da coleta de desenvolvimento indisponível.'; }
  finally { busy = false; }
}

async function apply(action, details, success) {
  try {
    while (busy) await new Promise(resolve => setTimeout(resolve, 50));
    busy = true;
    const result = await command(action, details);
    element('feedback').textContent = result?.success ? success : 'A ação não pôde ser aplicada.';
    if (result?.success && action === 'LIMITS') loaded = false;
  } catch { element('feedback').textContent = 'A ação não pôde ser aplicada.'; }
  finally { busy = false; }
  void refresh();
}

element('mode').addEventListener('change', scopeFields);
element('arm').addEventListener('click', () => {
  const mode = element('mode').value, jobId = element('task').value, tts = element('tts').checked;
  const job = current?.jobs.find(item => item.jobId === jobId);
  const types = mode === 'active' ? (job ? [job.type] : []) :
    mode === 'next' ? ['STT'] : [...(element('stt').checked ? ['STT'] : []), ...(tts ? ['TTS'] : [])];
  const minutes = Number(element('minutes').value);
  if (!types.length || !Number.isInteger(minutes) || minutes < 1 || minutes > 480 || (types.includes('TTS') && !tts)) {
    element('feedback').textContent = 'Selecione o escopo e confirme a autorização TTS quando aplicável.';
    return;
  }
  if (confirm(`Autorizar coleta local de desenvolvimento por até ${minutes} min (${types.join(', ')})? Ela pode guardar áudio, transcrições e trechos do editor.`)) {
    void apply('ARM', { mode, jobId, types, tts, minutes, rawPcm: element('raw-pcm').checked && types.includes('STT'), confirm: true }, 'Autorização registrada.');
  }
});
element('stop').addEventListener('click', () => { void apply('STOP', {}, 'Encerramento solicitado.'); });
element('delete').addEventListener('click', () => {
  if (confirm('Excluir toda a trilha local de desenvolvimento? Arquivos salvos em outros locais ficam no destino.')) {
    void apply('DELETE', { confirm: true }, 'Exclusão solicitada.');
  }
});
element('limits').addEventListener('click', () => {
  const settings = Object.fromEntries(limits.map(key => [key, Number(element(key).value)]));
  void apply('LIMITS', { settings }, 'Limites registrados.');
});
document.addEventListener('visibilitychange', () => { void refresh(); });
scopeFields();
setInterval(() => { void refresh(); }, 2000);
void refresh();
})();
