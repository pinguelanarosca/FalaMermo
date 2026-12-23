/* Boundary observations only. Grants arrive from the existing task coordinator. */
(() => {
'use strict';
const schema = globalThis.DiagnosticsTraceSchema;
const tasks = new Map();
const extensionRoot = globalThis.chrome?.runtime?.getURL?.('');
const href = globalThis.location?.href || '';
const role = typeof document === 'undefined' ? 'background' :
  href.startsWith(extensionRoot + 'offscreen.html') ? 'offscreen' :
  href.startsWith(extensionRoot + 'options.html') ? 'options' : 'content';

function attach(jobId, { rawPcm = false, connectPort, resumed = false, offscreenDocumentId } = {}) {
  if (tasks.has(jobId) || tasks.size >= 8) return;
  try {
    const task = { rawPcm, aliases: new Map(), slot: 0, frames: 0, samples: 0, sourceSamples: 0,
      capture: schema.newTraceId('capture'), last: new Map() };
    tasks.set(jobId, task);
    task.producer = globalThis.DiagnosticsTraceProducer.open({ jobId, role, connectPort, offscreenDocumentId, onState(state) {
      if (state === 'closed') { if (tasks.get(jobId) === task) tasks.delete(jobId); }
      else if ((state === 'collecting' || state === 'degraded') && !task.started) {
        task.started = true;
        emit(jobId, 'lifecycle.state', { kind: resumed?'source-revalidated':'source-bound', status: role }, { availability: 'unavailable' });
      }
    } });
  } catch { tasks.delete(jobId); }
}

function active(jobId) {
  return tasks.get(jobId)?.producer?.active === true;
}

function alias(jobId, namespace, key) {
  const task = tasks.get(jobId);
  if (!task?.producer?.active || key === undefined || key === null) return undefined;
  // The map is scoped to an authorized task. Callers pass identities or slot
  // ordinals, never a credential or a derived identifier.
  const index = namespace + ':' + key;
  let value = task.aliases.get(index);
  if (!value && task.aliases.size < 512) {
    try { value = schema.newTraceId(namespace); } catch { return undefined; }
    task.aliases.set(index, value);
  }
  return value;
}

function emit(jobId, type, data, { refs, phase = 'observed', availability, follow, remember, directionSeq } = {}) {
  const task = tasks.get(jobId);
  if (!task?.producer?.active) return;
  try {
    const limited = task.producer.metadataOnly ? Object.fromEntries(Object.entries(data)
      .filter(([key]) => !['text','text2','text3','instruction','vocabulary'].includes(key))) : data;
    const clean = schema.traceData(type, limited);
    const changedText = ['text','text2','text3','instruction','vocabulary'].some(key => typeof data[key] === 'string' && data[key] !== clean?.[key]);
    const fragments = limited === data ? ['text','text2','text3','instruction','vocabulary']
      .filter(key => typeof data[key] === 'string' && data[key] !== clean?.[key] && !schema.containsCredential(data[key])) : [];
    const delivery = fragments.length ? schema.newTraceId('delivery') : undefined;
    const keys = Object.freeze(Object.fromEntries(Object.entries({ ...refs, ...(delivery ? {delivery} : {}) })
      .filter(([, value]) => schema.validId(value) || Number.isSafeInteger(value) && value >= 0)));
    const cause = follow && task.last.get(follow);
    const fields = { type, phase, availability: availability || (limited !== data ? 'unavailable' : changedText ? 'redacted' : 'available'), data: clean, refs: keys };
    if (directionSeq) fields.directionSeq = directionSeq;
    if (type === 'replica.decision') {
      fields.stage = 'replica-arbitration';
      fields.decision = Number.isInteger(data.selected) ? 'accepted' : 'rejected';
    }
    if (cause) fields.causedBy = Object.freeze([Object.freeze({ eventId: cause, relation: 'explicit' })]);
    const offered = task.producer.offer(Object.freeze(fields));
    const parent = offered ? task.producer.lastEventId : undefined;
    if (offered && remember) {
      if (task.last.size >= 256) task.last.delete(task.last.keys().next().value);
      task.last.set(remember, parent);
    }
    if (offered) for (const key of fragments) {
      const text = data[key], count = Math.ceil(text.length / 4000);
      for (let part = 0; part < count; part++) {
        const fragment = schema.traceData('text.fragment', { kind:type, status:key, sequence:part, count, bytes:text.length, text:text.slice(part * 4000, (part + 1) * 4000) });
        task.producer.offer(Object.freeze({ type:'text.fragment', phase, availability:'available', refs:keys, data:fragment,
          causedBy:Object.freeze([Object.freeze({ eventId:parent, relation:'explicit' })]) }));
      }
    }
  } catch { /* Observations never modify the operation being observed. */ }
}

function pcm(jobId, bytes, meta = {}) {
  const task = tasks.get(jobId);
  if (!task?.producer?.active || !bytes?.byteLength) return;
  try {
    const kind = meta.kind || 'capture-pcm';
    const source = kind === 'origin-pcm';
    const word = source ? 4 : 2;
    const samples = bytes.byteLength / word;
    const frame = meta.frames ?? ++task.frames;
    const start = meta.start ?? (source ? task.sourceSamples : task.samples);
    if (meta.start === undefined) {
      if (source) task.sourceSamples += samples;
      else task.samples += samples;
    }
    const refs = Object.freeze({ packet: meta.packet ?? frame,
      ...(meta.block === undefined ? {} : { block: meta.block }), frame });
    const data = schema.traceData('pcm.packet', { ...meta, kind, frames: frame,
      sampleFormat: source ? 'f32le' : 's16le', rateHz: meta.rateHz ?? 16000, channels: meta.channels ?? 1 });
    const base = { type: 'pcm.packet', captureId: task.capture, phase: 'observed',
      availability: 'available', refs, data, bytes: bytes.byteLength,
      offset: Object.freeze({ start, end: start + samples }) };
    if (!Number.isInteger(samples)) return;
    if (source && !task.rawPcm) {
      task.producer.offer(Object.freeze({ ...base, availability: 'out-of-scope' }));
      return;
    }
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sliceBytes = 64 * 1024, limit = Math.min(view.length, schema.MAX_BLOB);
    for (let offset=0;offset<limit;offset+=sliceBytes) {
      const slice=view.subarray(offset,Math.min(offset+sliceBytes,limit));
      const id=schema.newTraceId('packet');
      const range=Object.freeze({start:start+offset/word,end:start+(offset+slice.length)/word});
      task.producer.offer(Object.freeze({ ...base, bytes:slice.length, offset:range,
        blob: Object.freeze({id,offset:0,length:slice.length}) }),{id,data:slice,copy:true});
    }
    if(limit<view.length)task.producer.offer(Object.freeze({...base,availability:'unavailable',bytes:view.length-limit,
      offset:Object.freeze({start:start+limit/word,end:start+samples})}));
  } catch { /* A capture buffer remains owned by audio production. */ }
}

function microphone(capture, kind, requestedChannels) {
  if (!active(capture?.jobId)) return;
  try {
    const track = capture.stream?.getAudioTracks?.()[0];
    const settings = track?.getSettings?.() || {};
    const missing = capture.missingInputFrames;
    emit(capture.jobId, 'capture.state', { kind, requestedChannels, rateHz: capture.context?.sampleRate,
      sourceRate: settings.sampleRate, sourceChannels: settings.channelCount, channels: capture.node?.channelCount,
      echo: settings.echoCancellation, noise: settings.noiseSuppression, gain: settings.autoGainControl, missing });
    if (kind === 'worklet-ready') worklet(capture);
  } catch { /* Devices may omit settings. */ }
}

function worklet(capture) {
  const enabled = active(capture?.jobId);
  if (enabled === Boolean(capture?.traceClockEnabled) || !capture?.node) return;
  try {
    capture.node.port.postMessage({ type: 'trace-clock', enabled });
    capture.traceClockEnabled = enabled;
  } catch { /* Disconnected port. */ }
}

function editor(jobId, insertion, data, text, before) {
  if (!active(jobId)) return;
  try {
    const element = insertion?.element || insertion?.target?.element;
    if (!element) return;
    const control = element.tagName === 'TEXTAREA' || element.tagName === 'INPUT';
    // Read an owned region only in a locally classified text entry control.
    const tags = [element.type, element.autocomplete, element.name, element.id, element.getAttribute?.('aria-label')];
    const sensitive = tags.some(value => typeof value === 'string' &&
      /pass|senha|secret|token|otp|one-time|auth|log-?in|user.?name|e-?mail|pay|card|cc-|payment|cart[aã]o|pin|celular|phone/i.test(value));
    const authForm = element.form?.querySelector?.('input[type="password"],input[autocomplete="one-time-code"]');
    const safe = !sensitive && !authForm && (element.tagName === 'TEXTAREA' ||
      (element.tagName === 'INPUT' && element.type === 'text' && !element.form && element.autocomplete === 'off'));
    const start = insertion.start, end = insertion.end;
    const owned = safe && insertion.hasOwned && Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) && end - start === insertion.applied?.length &&
      typeof element.value === 'string' && element.value.startsWith(insertion.applied, start);
    const region = owned ? insertion.applied : undefined;
    const selectionStart = control ? element.selectionStart : undefined;
    const selectionEnd = control ? element.selectionEnd : undefined;
    emit(jobId, 'editor.state', { ...data, targetKind: control ? 'control' : 'editable',
      start: selectionStart ?? undefined, end: selectionEnd ?? undefined,
      focused: element.ownerDocument?.activeElement === element,
      text: safe ? text : undefined, text2: region, text3: safe ? before : undefined },
      { refs: { revision: data.revision, block: data.sequence }, availability: safe ? undefined : 'out-of-scope',
        phase: data.kind === 'applied' && data.inserted ? 'applied' : 'observed',
        follow: data.kind === 'applied' ? 'editor:' + data.revision : undefined,
        remember: data.kind === 'attempt' ? 'editor:' + data.revision : undefined });
    return region;
  } catch { /* Selection and targets may become stale. */ }
}

if (role !== 'background') {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'TRACE_DEVELOPMENT_GRANT' || message.targetRole !== role || sender.id !== chrome.runtime.id || sender.tab ||
      (sender.documentId && sender.url !== chrome.runtime.getURL('background.js'))) return false;
    if (role === 'offscreen' && (typeof message.offscreenDocumentId !== 'string' || !message.offscreenDocumentId)) return false;
    if (typeof message.jobId !== 'string') return false;
    attach(message.jobId, { rawPcm: message.rawPcm === true,
      resumed: message.resumed === true, offscreenDocumentId: message.offscreenDocumentId });
    if (role === 'offscreen') respond({ received: true });
    return false;
  });
}

function finishOffscreen() {
  if (role === 'offscreen' && tasks.size) return Promise.all([...tasks.values()].map(task => task.producer.finishWhenIdle()));
}

globalThis.DiagnosticsTraceHooks = Object.freeze({ attach, active, alias, emit, pcm, microphone, worklet, editor, finishOffscreen });
})();
