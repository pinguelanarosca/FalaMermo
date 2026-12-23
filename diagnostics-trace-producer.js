/* Producer for later instrumentation. Nothing connects or collects until open() is called. */
(() => {
'use strict';
const schema = globalThis.DiagnosticsTraceSchema;
const PORT = 'falamermo-development-trace';
const LIMIT = 256 * 1024;
const CHUNK = 24 * 1024;
const MAX_EVENTS = 128;
const GAP_COUNT = 64;
const encoder = new TextEncoder();

function open({ jobId, role, offscreenDocumentId, onState = () => {}, connectPort = () => chrome.runtime.connect({ name: PORT }) }) {
  const source = schema.createTraceSource(role);
  const validator = schema.createTraceValidator();
  let port, stopped = false, active = false, metadataOnly = false, identity, limits;
  let queue = [], pending = new Map(), losses = [], control = null, used = 0;
  let flushTimer, beatTimer, reconnectTimer, lastEventId, idleFinish, closing;
  const safeState = state => { try { onState(state); } catch { /* Diagnostic client callback. */ } };
  const send = message => { try { port?.postMessage(message); } catch { /* Retry or reconnect handles it. */ } };

  function mark(reason, seq, through = seq) {
    schema.addGap(losses, schema.gap(reason, seq, through), GAP_COUNT);
    // Do not wait for the periodic heartbeat when no control is in flight.
    if (!control) heartbeat();
  }

  function heartbeat(sealed = false) {
    if (!port || !identity) return;
    control ??= { op: 'heartbeat', id: schema.newTraceId('request'), gaps: losses.splice(0),
      lastReserved: source.reserved, pending: queue.length +
        [...pending.values()].reduce((count, batch) => count + batch.events.length, 0), sealed };
    send(control);
  }

  function offersAvailable() {
    return Boolean(identity && limits && active && !stopped && !closing);
  }

  function offer(fields, pcm) {
    if (!offersAvailable()) return false;
    const reserved = source.reserve();
    // Caller intentionally supplies immutable fields and gives the trace exclusive
    // ownership of the binary view. Otherwise the observation is marked as missing.
    if (!Object.isFrozen(fields) || typeof fields !== 'object' || fields === null
      || !['refs', 'blob', 'offset', 'causedBy', 'data'].every(key => fields[key] === undefined || Object.isFrozen(fields[key]))
      || (fields.causedBy && (!Array.isArray(fields.causedBy) || fields.causedBy.length > 16
        || fields.causedBy.some(cause => !Object.isFrozen(cause))))
      || (pcm && (!(pcm.data instanceof Uint8Array) || !schema.validId(pcm.id)
        || !pcm.data.byteLength || pcm.data.byteLength > LIMIT || pcm.data.byteLength % 2
        || (globalThis.SharedArrayBuffer && pcm.data.buffer instanceof SharedArrayBuffer)))) {
      mark('schema-rejected', reserved.sourceSeq);
      return false;
    }
    const dataCost = Object.values(fields.data || {}).reduce((sum, value) => sum + (typeof value === 'string' ? value.length * 4 : 64), 0);
    const charge = 3072 + dataCost + (pcm?.data.byteLength || 0) * 4;
    const positions = queue.length + [...pending.values()].reduce((count, batch) => count + batch.events.length, 0);
    // Keep bounded headroom for forensic decisions and terminal state. A full
    // critical reserve can still overflow; the existing heartbeat reports it.
    const bulk = ['pcm.packet', 'vad.score', 'wire.frame'].includes(fields.type);
    const reserveBytes = bulk && limits.bytes >= 65536 ? Math.floor(limits.bytes / 4) : 0;
    const reserveEvents = bulk && limits.events >= 16 ? Math.floor(limits.events / 4) : 0;
    if (metadataOnly && pcm || used + charge > limits.bytes - reserveBytes || positions >= limits.events - reserveEvents) {
      if (pcm && fields.type === 'pcm.packet' && used + 3072 <= limits.bytes - reserveBytes && positions < limits.events - reserveEvents) {
        mark('queue-capacity', reserved.sourceSeq);
        used += 3072;
        queue.push({ reserved, fields, redacted: true, charge: 3072, wallMs: Date.now(), monoUs: Math.floor(performance.now() * 1000) });
      } else mark('queue-capacity', reserved.sourceSeq);
      return false;
    }
    used += charge;
    if (pcm?.copy) pcm = { id: pcm.id, data: new Uint8Array(pcm.data) };
    lastEventId = reserved.eventId;
    queue.push({ reserved, fields, pcm, charge, wallMs: Date.now(), monoUs: Math.floor(performance.now() * 1000) });
    return true;
  }

  function makeBatch() {
    if (!queue.length) return null;
    const batch = { id: schema.newTraceId('request'), events: [], blobs: new Map(), charge: 0,
      first: Infinity, last: 0, started: Date.now(), delay: 100, sending: false, rejected: [] };
    let size = 0;
    while (queue.length && batch.events.length + batch.rejected.length < MAX_EVENTS) {
      const record = queue[0];
      const { reserved, wallMs, monoUs, pcm } = record;
      const input = { ...record.fields, ...reserved, ...identity, schema: schema.TRACE_SCHEMA, wallMs, monoUs };
      if (input.refs) {
        input.refs = Object.freeze(Object.fromEntries(Object.entries(input.refs).map(([ns, value]) => [
          ns, Number.isSafeInteger(value) ? schema.indexedRef(identity.taskId, ns, value) : value
        ])));
      }
      if (record.redacted) {
        delete input.blob;
        input.availability = 'unavailable';
      }
      const checked = validator.validate(input, reserved);
      if (!checked.ok || (pcm && checked.value.blob?.id !== pcm.id)) {
        queue.shift();
        used -= record.charge;
        mark('schema-rejected', reserved.sourceSeq);
        continue;
      }
      const blob = pcm?.data;
      if (blob && batch.blobs.has(pcm.id) && batch.blobs.get(pcm.id) !== blob) {
        queue.shift();
        used -= record.charge;
        mark('conflict', reserved.sourceSeq);
        continue;
      }
      const addition = encoder.encode(JSON.stringify(checked.value)).byteLength + 8
        + (blob && !batch.blobs.has(pcm.id) ? blob.byteLength : 0);
      if (addition > LIMIT) {
        queue.shift();
        used -= record.charge;
        mark('queue-capacity', reserved.sourceSeq);
        continue;
      }
      if (size + addition > LIMIT) break;
      queue.shift();
      size += addition;
      batch.first = Math.min(batch.first, reserved.sourceSeq);
      batch.last = reserved.sourceSeq;
      batch.charge += record.charge;
      batch.events.push(checked.value);
      if (blob) batch.blobs.set(pcm.id, blob);
    }
    return batch.events.length ? batch : null;
  }

  const yieldWork = () => new Promise(resolve => setTimeout(resolve, 0));

  async function attempt(batch) {
    if (!port || stopped || batch.sending || !pending.has(batch.id)) return;
    const route = port;
    batch.sending = true;
    try {
      for (const [id, blob] of batch.blobs) {
        for (let start = 0; start < blob.byteLength; start += CHUNK) {
          if (port !== route || stopped || !pending.has(batch.id)) return;
          const slice = blob.subarray(start, start + CHUNK);
          const data = btoa(String.fromCharCode(...slice));
          send({ op: 'chunk', batchId: batch.id, id, size: blob.byteLength, offset: start, data });
          await yieldWork();
        }
      }
      if (port === route && !stopped && pending.has(batch.id)) {
        send({ op: 'batch', id: batch.id, events: batch.events, blobIds: [...batch.blobs.keys()] });
      }
    } finally {
      batch.sending = false;
      const delay = Math.min(2000, Math.max(100, Math.round(batch.delay * (0.8 + Math.random() * 0.4))));
      batch.next = Date.now() + delay;
      batch.delay = Math.min(2000, batch.delay * 2);
      if (pending.has(batch.id) && !stopped) batch.retry = setTimeout(flush, delay);
    }
  }

  function dropBatch(batch, reason) {
    pending.delete(batch.id);
    clearTimeout(batch.retry);
    used -= batch.charge;
    for (const event of batch.events) mark(reason, event.sourceSeq);
  }

  function flush() {
    if (stopped || !identity || !port || closing?.drainId && !closing.accepted) return;
    const now = Date.now();
    if (closing?.deadline && now >= closing.deadline) return;
    for (const batch of pending.values()) {
      // An unacknowledged batch keeps its identity and credit until a receipt
      // or an explicit terminal condition; elapsed wall time is not evidence
      // that the writer failed to commit it.
      if ((active || closing) && (!batch.next || now >= batch.next)) void attempt(batch);
    }
    while (pending.size < 2 && (active || closing) && queue.length) {
      const batch = makeBatch();
      if (!batch) break;
      pending.set(batch.id, batch);
      void attempt(batch);
    }
    if (!closing) return;
    if (control) heartbeat();
    else if (!queue.length && !pending.size) heartbeat(true);
  }

  function finishWhenIdle() {
    if (idleFinish) return idleFinish.done;
    if (!identity || stopped) return Promise.resolve();
    closing ??= {};
    let resolve;
    const done = new Promise(value => { resolve = value; });
    const complete = () => {
      clearTimeout(idleFinish.timer);
      idleFinish = null;
      resolve();
    };
    idleFinish = { done, complete, timer: setTimeout(complete, 500) };
    flush();
    return done;
  }

  function receive(message) {
    if (stopped) return;
    switch (message.op) {
      case 'bound':
        identity = { authorizationId: message.authorizationId, taskId: message.taskId, contextId: message.contextId };
        limits = { bytes: message.bytes, events: message.events };
        active = message.active;
        metadataOnly = message.state === 'degraded';
        flushTimer ??= setInterval(flush, 250);
        beatTimer ??= setInterval(heartbeat, 2000);
        heartbeat();
        safeState(active ? 'collecting' : 'suspended');
        flush();
        break;
      case 'state':
        if (!closing && active && !message.active && message.state==='suspended')mark('storage-pressure',null,null);
        active = message.active;
        metadataOnly = message.state === 'degraded';
        if (identity) safeState(message.state);
        break;
      case 'receipt': {
        const batch = pending.get(message.id);
        if (!batch) break;
        if (message.error) {
          dropBatch(batch, message.error === 'capacity' ? 'storage-pressure' : 'writer-failed');
        } else {
          pending.delete(message.id);
          clearTimeout(batch.retry);
          used -= batch.charge;
        }
        if (closing) flush();
        else if (message.error) heartbeat();
        break;
      }
      case 'heartbeat-ack':
        if (control?.id !== message.id) break;
        control = null;
        if (closing) flush();
        else if (losses.length) heartbeat();
        break;
      case 'finish-request':
        closing ??= {};
        if (!closing.drainId) closing.deadline = message.until;
        flush();
        break;
      case 'drain':
        closing = { drainId: message.id, deadline: message.until, accepted: false };
        // Reconfirm a frontier for this drain even if a task-level seal was in flight.
        if (control?.sealed) {
          for (const gap of control.gaps) schema.addGap(losses, gap, GAP_COUNT);
          control = null;
        }
        send({ op: 'drain-ready', id: message.id, lastReserved: source.reserved });
        safeState('draining');
        break;
      case 'drain-accepted':
        if (message.id !== closing?.drainId) break;
        closing.accepted = true;
        flush();
        break;
      case 'closed':
        close();
        break;
    }
  }

  function connect() {
    if (stopped) return;
    try {
      port = connectPort();
      const route = port;
      route.onMessage.addListener(receive);
      route.onDisconnect.addListener(() => {
        if (port !== route) return;
        port = null;
        active = false;
        safeState('suspended');
        if (!stopped && identity && !closing?.drainId) {
          reconnectTimer = setTimeout(connect, 250);
        } else close();
      });
      send({ op: 'bind', jobId, role, sourceId: source.sourceId,
        ...(role === 'offscreen' ? { offscreenDocumentId } : {}) });
    } catch { close(); }
  }

  function close() {
    if (stopped) return;
    idleFinish?.complete();
    stopped = true;
    active = false;
    clearInterval(flushTimer);
    clearInterval(beatTimer);
    clearTimeout(reconnectTimer);
    queue = [];
    for (const batch of pending.values()) clearTimeout(batch.retry);
    pending.clear();
    losses = [];
    control = null;
    used = 0;
    try { port?.disconnect(); } catch { /* Extension context can be invalidated. */ }
    safeState('closed');
  }

  connect();
  return Object.freeze({ offer, close, finishWhenIdle, get active() { return offersAvailable(); },
    get lastEventId() { return lastEventId; }, get metadataOnly() { return metadataOnly; } });
}

globalThis.DiagnosticsTraceProducer = Object.freeze({ open });
})();
