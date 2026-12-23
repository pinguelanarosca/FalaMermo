/* Visual adapter only: consumes task state and an optional normalized level. */
(function (global) {
  'use strict';
  // Níveis efêmeros: não entram no estado persistido nem no catálogo de tarefas.
  const levels = new Map(), listeners = new Set(), pending = new Map();
  const renderType = { dictation: 'stt', narration: 'tts', lens: 'lens', interpret: 'interpret', translate: 'translate' };
  const processing = new Set(['analyzing','translating','transforming','connecting','waiting']);
  function notify(jobId) { for (const fn of listeners) { try { fn(jobId); } catch {} } if (rail?.job?.jobId === jobId) updateRail(rail.element, rail.job, true); }
  function key(jobId, kind) { return kind + ':' + jobId; }
  function receive(message, sender) {
    if (sender?.id !== global.chrome?.runtime?.id || sender?.url?.split(/[?#]/)[0] !== global.chrome.runtime.getURL('background.js')) return;
    if (message?.type !== 'HUD_AUDIO_LEVEL' || typeof message.jobId !== 'string' || !['stt','tts'].includes(message.kind) || !Number.isFinite(message.level) || message.level < 0 || message.level > 1) return;
    const k = key(message.jobId, message.kind), previous = levels.get(k);
    if (previous) clearTimeout(previous.timer);
    const sample = { level: message.level, requestId: message.requestId, expires: performance.now() + 350 };
    sample.timer = setTimeout(() => { if (levels.get(k) === sample) { levels.delete(k); notify(message.jobId); } }, 350);
    levels.set(k, sample); notify(message.jobId);
  }
  global.chrome?.runtime?.onMessage?.addListener(receive);
  function observe(jobId, input) {
    if (typeof jobId !== 'string' || !input?.length) return;
    const old = pending.get(jobId), now = performance.now();
    if (old && (old.busy || now - old.at < 50)) return;
    let sum = 0; for (let i = 0; i < input.length; i++) { const v = input[i]; if (Number.isFinite(v)) sum += v * v; }
    const level = Math.min(1, Math.sqrt(sum / input.length));
    const item = { at: now, busy: true }; pending.set(jobId, item);
    try { Promise.resolve(global.chrome.runtime.sendMessage({type:'HUD_AUDIO_SAMPLE',kind:'stt',jobId,level})).catch(()=>{}).finally(()=>{ item.busy=false; }); } catch { item.busy=false; }
  }
  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function freshLevel(sample) {
    return sample && performance.now() < sample.expires ? sample.level : 0;
  }
  function state(job) {
    if (!job) return null;
    const type = renderType[global.GlobalHud?.taskType(job)] ?? (job.type === 'TTS' ? 'tts' : null);
    if (!type) return null;

    const audio = job.type === 'STT' ? job.narration : job;
    const capture = job.type === 'STT' && job.status === 'recording' && !job.capturePaused
      && job.microphoneReleased !== true;
    const playback = audio?.status === 'playing' && audio.progress?.outputActive === true
      && audio.progress?.signalActive === true && audio.progress?.workletPaused !== true
      && audio.progress?.outputMuted !== true && audio.progress?.contextState === 'running';
    const working = type !== 'stt' && type !== 'tts'
      && (processing.has(job.status) || processing.has(audio?.status));
    // A identidade da tarefa e a origem do PCM são independentes.
    const input = capture ? freshLevel(levels.get(key(job.jobId, 'stt'))) : 0;
    const output = playback && audio.requestId ? levels.get(key(job.jobId, 'tts')) : null;
    const level = Math.max(input, output?.requestId === audio?.requestId ? freshLevel(output) : 0);
    const capturing = capture && (input > .0015 || job.captureTelemetry?.confirmed === true);
    return { type, active: capturing || playback || working, level };
  }
  function mount(canvas, options) {
    if (!global.FalaMermoAnimations) return null;
    return global.FalaMermoAnimations.mount(canvas, options);
  }
  let rail = null;
  function updateRail(element, job, visible) {
    if (!element) return;
    const next = visible ? state(job) || { type:'ambient', active:false, level:0 } : null;
    if (rail && (!next || rail.element !== element)) destroyRail();
    if (!next) return;
    if (!rail) {
      const canvas = element.ownerDocument.createElement('canvas'); canvas.className = 'fm-animation-rail';
      element.insertBefore(canvas, element.querySelector('.ext-hud-glass')?.nextSibling || element.firstChild);
      const instance = mount(canvas, { ...next, variant: 'hud', orientation: 'vertical' });
      if (!instance) { canvas.remove(); return; }
      rail = { element, canvas, instance, job };
    }
    rail.job = job;
    rail.instance.setState(next);
  }
  function destroyRail() {
    if (!rail) return;
    rail.instance.destroy();
    rail.canvas.remove();
    rail = null;
  }
  global.addEventListener('pagehide', destroyRail, { once: true });
  global.FalaMermoVisual = Object.freeze({ state, mount, updateRail, observe, subscribe });
})(window);
