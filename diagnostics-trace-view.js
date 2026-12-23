(() => {
'use strict';
const get = id => document.getElementById('trace-' + id);
const command = async (name, payload = {}) => {
  const result = await chrome.runtime.sendMessage({ type: 'TRACE_DEVELOPMENT_' + name, ...payload });
  if (!result?.success) throw Error(result?.code || 'Operação indisponível');
  return result;
};
const notice = value => { get('progress').textContent = value; };
const messages = { unavailable: 'Sem trilha de desenvolvimento disponível', 'export-busy': 'Exportação em andamento ou tarefa indisponível',
  'lease-expired': 'O prazo da leitura venceu', 'operational-pressure': 'Pressão operacional suspendeu a exportação',
  'read-failed': 'A leitura falhou ou a tarefa foi excluída', busy: 'Consulta ocupada' };
const errorMessage = error => messages[error?.message] || error?.message || 'Falha na trilha de desenvolvimento';
let cursor, current, taskAfter, exporting, busy = false;
const refOptions = new Map(), scopes = new Map();

function selection() {
  const index = get('index').value, taskId = get('task').value, value = get('ref').value.trim();
  if (!/^[0-9a-f]{32}$/.test(taskId) || index !== 'task' && !/^[0-9a-f]{32}$/.test(value)) {
    throw Error('Selecione uma tarefa e informe o identificador do filtro.');
  }
  return { taskId, index, value };
}

function reset() {
  cursor = null;
  get('results').hidden = true;
  get('rows').textContent = '';
  get('next').disabled = true;
}

async function list(append) {
  if (busy || exporting) return;
  busy = true;
  try {
    const scopeId = get('scope').value.trim();
    if(scopeId&&!/^[0-9a-f]{32}$/.test(scopeId))throw Error('Informe o identificador completo do escopo.');
    const response = await command('LOG_LIST', { after: append ? taskAfter : undefined, scopeId });
    if (!append) { reset(); get('task').replaceChildren(); }
    for (const task of response.entries) {
      if(scopes.size<128)scopes.set(task.authorizationId,task.scopeMode||'escopo');
      get('task').append(new Option(
        task.kind + ' · ' + new Date(task.openedAt).toLocaleString('pt-BR') + ' · ' + task.id.slice(0, 8)
        + ' · escopo ' + task.authorizationId.slice(0, 8), task.id));
    }
    get('scopes').replaceChildren(...[...scopes].map(([id,mode])=>new Option(mode,id)));
    taskAfter = response.after;
    get('more-tasks').hidden = !taskAfter;
    notice(get('task').options.length ? get('task').options.length + ' tarefas listadas.' : 'Nenhuma tarefa registrada.');
  } catch (error) { notice(errorMessage(error)); }
  finally { busy = false; }
}

function updateRefs(events) {
  for (const event of events) for (const key of ['block','replica','session','revision']) {
    const id = event.refs?.[key];
    if (!id || refOptions.has(id)) continue;
    if (refOptions.size >= 192) refOptions.delete(refOptions.keys().next().value);
    refOptions.set(id, key + ' ' + (event.data?.[key === 'replica' ? 'copy' : key] ?? ''));
  }
  get('refs').replaceChildren(...[...refOptions].map(([id,label])=>new Option(label,id)));
}

async function query(next) {
  if (busy || exporting) return;
  busy = true;
  try {
    if (!next) {
      current = selection();
      if (!confirm('Mostrar os eventos e o conteúdo sensível da seleção nesta página?')) return;
    }
    const output = await command('LOG_QUERY', { ...(next ? cursor.selection : current), confirm: true,
      after: next ? cursor.after : 0, fence: next ? cursor.fence : undefined, coverage: !next });
    cursor = { selection: next ? cursor.selection : current, after: output.nextAfter, fence: output.commitFence };
    get('rows').textContent = (output.coverage ? 'Cobertura da tarefa no corte\n'+JSON.stringify(output.coverage,null,2)+'\n\n' : '')
      + output.events.map(event=>JSON.stringify(event,null,2)).join('\n\n');
    updateRefs(output.events);
    get('results').hidden = false;
    get('next').disabled = cursor.after >= cursor.fence;
    notice(output.events.length + ' eventos neste trecho · corte ' + output.commitFence + '.');
  } catch (error) { reset();notice(errorMessage(error)); }
  finally { busy = false; }
}

function blobSink(name, signal) {
  const parts = [];
  return {
    async write(bytes) { signal.throwIfAborted(); parts.push(bytes); },
    close() {
      signal.throwIfAborted();
      const blob = new Blob(parts, { type: 'application/zip' });
      parts.length = 0;
      return new Promise((resolve, reject) => {
        const button = get('save-volume'), url = URL.createObjectURL(blob);
        const done = () => {
          signal.removeEventListener('abort', aborted);
          button.onclick = null;
          button.hidden = true;
        };
        const aborted = () => { done(); URL.revokeObjectURL(url); reject(signal.reason); };
        signal.addEventListener('abort', aborted, { once: true });
        button.textContent = 'Salvar ' + name;
        button.hidden = false;
        button.onclick = () => {
          const link = document.createElement('a');
          link.href = url;
          link.download = name;
          link.click();
          button.disabled = true;
          setTimeout(() => {
            URL.revokeObjectURL(url);
            button.disabled = false;
            done();
            resolve();
          }, 1000);
        };
        notice('Volume pronto. Salve para avançar.');
      });
    },
    async abort() { parts.length = 0; }
  };
}

async function save() {
  if (busy || exporting) return;
  let lease, directory, controller;
  try {
    const selected = selection();
    if (!confirm('Exportar para um arquivo local? A seleção pode incluir áudio, transcrições e trechos do editor.')) return;
    controller = new AbortController();
    exporting = controller;
    get('cancel').hidden = false;
    if (typeof globalThis.showDirectoryPicker === 'function') {
      try { directory = await globalThis.showDirectoryPicker({ mode: 'readwrite' }); }
      catch (error) {
        if (error.name === 'AbortError') throw error;
        if (!confirm('A gravação direta está indisponível. Pausar a coleta e preparar volumes ZIP para download local?')) return;
      }
    } else if (!confirm('A coleta será pausada enquanto os volumes ZIP estiverem em preparação. Continuar?')) return;
    controller.signal.throwIfAborted();
    lease = await command('LOG_OPEN', { ...selected, confirm: true, fallback: !directory });
    lease.selection = selected;
    notice('Preparando a exportação no corte ' + lease.fence + '…');
    const openVolume = directory ? async name => {
      try {
        await directory.getFileHandle(name);
        throw Error('Já existe um volume com este nome no destino.');
      } catch(error) {
        if(error.name!=='NotFoundError')throw error;
      }
      const file = await directory.getFileHandle(name,{create:true});
      return file.createWritable();
    } : name => blobSink(name,controller.signal);
    await globalThis.DiagnosticsTraceExport.exportTrace({ request: command, lease, openVolume,
      streaming: Boolean(directory), signal: controller.signal,
      onProgress(part,more) { notice(part + ' volumes salvos' + (more ? '. Preparando o próximo…' : '.')); } });
  } catch (error) {
    notice(error?.name === 'AbortError' ? 'Exportação cancelada.' : errorMessage(error));
  } finally {
    if (lease) await command('LOG_CLOSE', { id: lease.id }).catch(() => {});
    exporting = null;
    get('cancel').hidden = true;
  }
}

get('list').onclick = () => void list(false);
get('more-tasks').onclick = () => void list(true);
get('scope').onchange = () => void list(false);
get('query').onclick = () => void query(false);
get('next').onclick = () => void query(true);
get('export').onclick = () => void save();
get('cancel').onclick = () => exporting?.abort();
get('task').onchange = () => { refOptions.clear(); get('refs').replaceChildren(); reset(); };
get('ref').onchange = reset;
get('index').onchange = () => { get('ref-label').hidden = get('index').value === 'task'; reset(); };
get('results').addEventListener('toggle', () => {
  if(!get('results').open && document.hidden)reset();
});
addEventListener('pagehide', () => { exporting?.abort(); reset(); });
})();
