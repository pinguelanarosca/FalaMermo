/* Contrato compartilhado por páginas, content scripts e service worker. */
(() => {
'use strict';
const TRACE_SCHEMA = 1;
const TRACE_NAMESPACES = Object.freeze([
  'authorization', 'task', 'capture', 'context', 'source', 'frame', 'packet',
  'block', 'replica', 'attempt', 'session', 'request', 'revision', 'target', 'delivery'
]);
const ROLES = new Set(['background', 'offscreen', 'content', 'worker', 'worklet', 'options']);
const MIC = ['content', 'options', 'worker', 'worklet'];
const REMOTE = ['offscreen'];
const EVENT_FIELDS = Object.freeze({
  'capture.state': [MIC, 'kind requestedChannels rateHz channels sourceRate sourceChannels echo noise gain missing frames samples end'],
  'pcm.packet': [[...MIC, ...REMOTE], 'kind rateHz channels sampleFormat frames renderFrame sourceSamples sourceStart sourceEnd packet sequence block final'],
  'vad.decision': [MIC, 'kind sequence silero ten sileroGate tenGate decision base continuation rescue final start end frames discarded preRollMs deadlines recoveries elapsedMs status'],
  'vad.score': [REMOTE, 'kind sequence silero ten sileroGate tenGate frames start end elapsedMs'],
  'block.state': [[...MIC, ...REMOTE], 'kind block packet sequence start end preRollMs postRollMs silenceCutMs overlapMs durationMs bytes final status reason'],
  'queue.state': [MIC, 'kind packet block sequence bytes queuedBytes pendingBytes waitingMs elapsedMs status reason'],
  'session.state': [REMOTE, 'kind mode model slot block copy sequence attempt code elapsedMs reason status'],
  'session.setup': [REMOTE, 'kind mode model voice languageCodes modalities instruction vocabulary configuration temperature topP topK maxOutputTokens thinkingBudget thinkingLevel inputTranscription outputTranscription automaticActivityDetection prefixPaddingMs silenceDurationMs activityHandling turnCoverage resumeConfigured'],
  'wire.frame': [REMOTE, 'kind attemptSeq wireBytes sizeUnit model direction encoding pcmBytes packet block copy rateHz bufferedBytes elapsedMs eventTypes hasInput hasInterim hasOutput turnComplete generationComplete interrupted waiting tokens final text text2 policy status code'],
  'admission.state': [REMOTE, 'kind model slot block copy attempt status code rps rpm rpd units inflight elapsedMs fallback tpmLimit retryMs quota429'],
  'replica.hypothesis': [REMOTE, 'kind block copy final text hasOffsets startMs endMs coverage bytes status code'],
  'replica.decision': [REMOTE, 'kind block requested admitted fed conclusive failed divergent degraded selected coverage reason criteria candidateCount outcome elapsedMs'],
  'replica.candidate': [REMOTE, 'kind block copy text eligible coverage startMs endMs bytes final negative explicitEmpty score reason'],
  'decision.state': [REMOTE, 'kind block attempt sequence model status reason code elapsedMs text text2 text3 criteria outcome justification'],
  'text.fragment': [[...MIC, ...REMOTE, 'background'], 'kind status sequence count bytes text'],
  'merge.state': [REMOTE, 'kind block sequence revision text text2 text3 overlapMs durationMs status reason uncertain final'],
  'revision.state': [[...MIC, ...REMOTE, 'background'], 'kind revision block sequence text text2 final provisional elapsedMs status'],
  'editor.state': [['content', 'background'], 'kind revision sequence attempt start end targetKind focused inserted final provisional text text2 text3 elapsedMs status reason manual'],
  'storage.state': [['background', 'offscreen'], 'kind packet sequence from through bytes count elapsedMs status reason code'],
  'lifecycle.state': [['background', 'offscreen', 'content', 'options'], 'kind status reason elapsedMs count'],
  'tts.state': [REMOTE, 'kind block sequence model sampleRate channels bytes durationMs elapsedMs status reason text']
});
const TYPES = Object.freeze({ observation: new Set(ROLES),
  ...Object.fromEntries(Object.entries(EVENT_FIELDS).map(([type, [roles]]) => [type, new Set(roles)]))
});
const TEXT_FIELDS = new Set(['text', 'text2', 'text3', 'instruction', 'vocabulary']);
const TAG_FIELDS = new Set(['kind', 'sampleFormat', 'slot', 'status', 'reason', 'mode', 'model', 'voice', 'sizeUnit', 'direction', 'encoding',
  'policy', 'justification', 'code', 'coverage', 'targetKind', 'configuration', 'criteria', 'outcome', 'thinkingLevel', 'activityHandling', 'turnCoverage']);
const LIST_FIELDS = new Set(['languageCodes', 'modalities', 'eventTypes']);
const BOOL_FIELDS = new Set(['echo','noise','gain','base','continuation','rescue','final','inputTranscription','outputTranscription',
  'automaticActivityDetection','resumeConfigured','hasInput','hasInterim','hasOutput','turnComplete','generationComplete','interrupted',
  'waiting','fallback','hasOffsets','degraded','eligible','negative','explicitEmpty','uncertain','provisional','focused','inserted','manual']);
const tagPattern = /^[a-z0-9][a-z0-9_./,+ -]{0,149}$/i;
const credentialPattern = /(?:AIza[0-9A-Za-z_-]{16,}|ya29\.[\w-]+|sk-(?:proj-)?[0-9A-Za-z_-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}|(?:https?|wss?):\/\/[^\s]+|\b(?:Bearer|Basic)\s+\S+|(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|authorization|cookie|password|senha|client[-_ ]?secret|secret)\s*["']?\s*[:=])/i;
const stringAllowance = 5461;

function cleanValue(key, value, scrub) {
  if (key === 'code' && Number.isInteger(value) && value >= 0 && value <= 9999) return value;
  if (TEXT_FIELDS.has(key)) {
    if (typeof value !== 'string') return undefined;
    if (!scrub) return value.length <= stringAllowance && !credentialPattern.test(value) ? value : undefined;
    return credentialPattern.test(value.slice(0, stringAllowance + 160)) ? '[conteúdo removido]' : value.slice(0, stringAllowance);
  }
  if (TAG_FIELDS.has(key)) return typeof value === 'string' && tagPattern.test(value) && !credentialPattern.test(value) ? value : undefined;
  if (LIST_FIELDS.has(key)) {
    if (!Array.isArray(value) || value.length > 16 || !value.every(item => typeof item === 'string'
      && /^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/.test(item) && !credentialPattern.test(item))) return undefined;
    return Object.freeze([...value]);
  }
  if (BOOL_FIELDS.has(key) || key === 'decision') return typeof value === 'boolean' ? value : undefined;
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

function traceData(type, value, scrub = true) {
  if (!Object.hasOwn(EVENT_FIELDS, type) || !plain(value)) return undefined;
  const fields = EVENT_FIELDS[type][1].split(' ');
  const clean = {};
  let textBudget = stringAllowance;
  for (const [key, raw] of Object.entries(value)) {
    if (raw === undefined && scrub) continue;
    if (!fields.includes(key)) { if (scrub) continue; return undefined; }
    const item = cleanValue(key, raw, scrub);
    if (item === undefined) { if (scrub) continue; return undefined; }
    if (TEXT_FIELDS.has(key)) {
      if (!scrub && item.length > textBudget) return undefined;
      clean[key] = item.slice(0, textBudget);
      textBudget -= clean[key].length;
    } else clean[key] = item;
  }
  return Object.freeze(clean);
}
const PHASES = new Set(['observed', 'enqueued', 'sent', 'remote-observed', 'applied', 'acknowledged']);
const AVAILABILITY = new Set(['available', 'unavailable', 'out-of-scope', 'redacted']);
const DECISIONS = new Set(['accepted', 'rejected', 'superseded', 'pending']);
const RELATIONS = new Set(['explicit', 'inferred']);
const FIELDS = new Set(['schema', 'type', 'role', 'sourceId', 'sourceSeq', 'eventId',
  'authorizationId', 'taskId', 'captureId', 'contextId', 'wallMs', 'monoUs',
  'phase', 'availability', 'refs', 'offset', 'relation', 'decision', 'causedBy',
  'stage', 'directionSeq', 'blob', 'bytes', 'data']);
const REFS = new Set(TRACE_NAMESPACES.filter(x => !['authorization', 'task', 'capture', 'context', 'source'].includes(x)));
const idPattern = /^[0-9a-f]{32}$/;
const safeInteger = n => Number.isSafeInteger(n) && n >= 0;
const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o) && (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
const keysAllowed = (o, allowed) => plain(o) && Object.keys(o).every(k => allowed.has(k));

function newTraceId(namespace) {
  if (!TRACE_NAMESPACES.includes(namespace)) throw new TypeError('INVALID_NAMESPACE');
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

// Sequência é reservada antes da oferta; uma reserva rejeitada continua sendo uma lacuna.
function createTraceSource(role) {
  if (!ROLES.has(role)) throw new TypeError('INVALID_ROLE');
  const sourceId = newTraceId('source');
  let seq = 0;
  return Object.freeze({ sourceId, role, reserve() {
    if (seq >= Number.MAX_SAFE_INTEGER) throw new RangeError('SEQUENCE_EXHAUSTED');
    const sourceSeq = ++seq;
    return Object.freeze({ sourceId, sourceSeq, eventId: `${sourceId}:${sourceSeq}`, role });
  }, get reserved() { return seq; } });
}

const BLOB_FIELDS = new Set(['id', 'offset', 'length']);
const OFFSET_FIELDS = new Set(['start', 'end']);
const CAUSE_FIELDS = new Set(['eventId', 'relation']);
const MAX_BLOB = 256 * 1024;
const GAP_REASONS = new Set([
  'schema-rejected', 'queue-capacity', 'batch-timeout', 'conflict', 'blob-unavailable',
  'storage-pressure', 'writer-failed', 'context-lost', 'outside-scope',
  'drain-uncertain', 'corrupt', 'expiry', 'disconnected'
]);
const validId = value => typeof value === 'string' && idPattern.test(value);
const validSeq = value => Number.isSafeInteger(value) && value > 0;
const eventKey = value => typeof value === 'string' && /^[0-9a-f]{32}:[1-9][0-9]{0,15}$/.test(value)
  && validSeq(Number(value.slice(33)));
const isRole = role => ROLES.has(role);
const validBlob = ref => keysAllowed(ref, BLOB_FIELDS) && validId(ref.id)
  && safeInteger(ref.offset) && validSeq(ref.length) && ref.offset + ref.length <= MAX_BLOB
  && ref.offset % 2 === 0 && ref.length % 2 === 0;

function gap(reason, from, through = from) {
  if (!GAP_REASONS.has(reason) || (from !== null && !validSeq(from))
    || (through !== null && (!validSeq(through) || from === null || through < from))) return null;
  return Object.freeze({ reason, from, through, count: through === null ? null : through - from + 1 });
}

function addGap(ranges, next, limit = 256) {
  const prior = ranges.at(-1);
  if (prior?.from !== null && prior?.through !== null && next.from !== null
    && prior?.reason === next.reason && next.from >= prior.from && next.from <= prior.through + 1) {
    ranges[ranges.length - 1] = gap(next.reason, prior.from, next.through === null ? null : Math.max(prior.through, next.through));
  } else if (ranges.length < limit) {
    ranges.push(next);
  } else {
    ranges.splice(0, ranges.length, gap('queue-capacity', null, null));
  }
}

// Somente campos tipados. Texto autorizado é limitado e saneado. URLs livres,
 // autenticação, exceções e objetos de protocolo brutos ficam fora do IPC.
function createTraceValidator() {
  let rejected = 0;
  return Object.freeze({ get rejected() { return rejected; }, validate(event, origin) {
    const fail = () => {
      rejected++;
      const seq = validSeq(origin?.sourceSeq) ? origin.sourceSeq : null;
      return Object.freeze({ ok: false, code: 'SCHEMA_REJECTED', gap: gap('schema-rejected', seq) });
    };
    if (!keysAllowed(event, FIELDS) || event.schema !== TRACE_SCHEMA
      || typeof event.type !== 'string' || !Object.hasOwn(TYPES, event.type) || !TYPES[event.type].has(event.role)) return fail();
    if (!validId(event.sourceId) || !validSeq(event.sourceSeq) || event.eventId !== `${event.sourceId}:${event.sourceSeq}`) return fail();
    if (!['authorizationId', 'taskId', 'contextId'].every(k => validId(event[k]))) return fail();
    if (event.captureId !== undefined && !validId(event.captureId)) return fail();
    if (origin && ['authorizationId', 'taskId', 'contextId', 'sourceId', 'role', 'sourceSeq']
      .some(k => origin[k] !== undefined && origin[k] !== event[k])) return fail();
    if (!safeInteger(event.wallMs) || !safeInteger(event.monoUs) || !PHASES.has(event.phase)
      || !AVAILABILITY.has(event.availability)) return fail();
    if (event.type === 'replica.decision') {
      if (event.stage !== 'replica-arbitration' || !DECISIONS.has(event.decision) || !validId(event.refs?.block)) return fail();
    } else if (event.stage !== undefined || event.decision !== undefined) return fail();
    if (event.type === 'pcm.packet') {
      if (!validId(event.captureId) || !validId(event.refs?.packet) || !event.offset) return fail();
      if (event.availability === 'available' ? !validBlob(event.blob) : event.blob !== undefined) return fail();
    } else if (event.blob !== undefined) return fail();
    if (event.bytes !== undefined && !safeInteger(event.bytes)) return fail();
    if (event.directionSeq !== undefined && (!validSeq(event.directionSeq) || !['sent', 'remote-observed'].includes(event.phase))) return fail();
    if (event.relation !== undefined && !RELATIONS.has(event.relation)) return fail();
    if (event.refs !== undefined && (!keysAllowed(event.refs, REFS) || !Object.values(event.refs).every(validId))) return fail();
    if (event.offset !== undefined && (!keysAllowed(event.offset, OFFSET_FIELDS) || !safeInteger(event.offset.start)
      || !safeInteger(event.offset.end) || event.offset.end < event.offset.start)) return fail();
    if (event.blob && (event.offset.end - event.offset.start) * (event.data?.sampleFormat === 'f32le' ? 4 : 2) !== event.blob.length) return fail();
    if (event.causedBy !== undefined && (!Array.isArray(event.causedBy) || event.causedBy.length > 16
      || event.causedBy.some(cause => !keysAllowed(cause, CAUSE_FIELDS) || !eventKey(cause.eventId)
        || cause.eventId === event.eventId || !RELATIONS.has(cause.relation)))) return fail();
    if (event.data?.attemptSeq !== undefined && (event.type !== 'wire.frame' || event.phase !== 'observed'
      || event.data.direction !== 'out' || event.data.status !== 'local-error' || !validSeq(event.data.attemptSeq))) return fail();
    const data = event.data === undefined ? undefined : traceData(event.type, event.data, false);
    if (event.data !== undefined && !data) return fail();
    const value = { ...event };
    if (data) value.data = data;
    for (const field of ['refs', 'offset', 'blob']) {
      if (value[field]) value[field] = Object.freeze({ ...value[field] });
    }
    if (value.causedBy) value.causedBy = Object.freeze(value.causedBy.map(cause => Object.freeze({ ...cause })));
    return Object.freeze({ ok: true, value: Object.freeze(value) });
  } });
}

// Numeric sequence keys are scoped to a task and namespace. Secrets never enter this mapping.
function indexedRef(taskId, namespace, sequence) {
  const ordinal = TRACE_NAMESPACES.indexOf(namespace);
  const suffix = BigInt('0x' + taskId.slice(16)) ^ (BigInt(ordinal) << 55n) ^ BigInt(sequence);
  return taskId.slice(0, 16) + suffix.toString(16).padStart(16, '0');
}

globalThis.DiagnosticsTraceSchema = Object.freeze({
  TRACE_SCHEMA, TRACE_NAMESPACES, MAX_BLOB, newTraceId, createTraceSource, createTraceValidator,
  validId, validSeq, isRole, gap, addGap, traceData, indexedRef,
  containsCredential: value => typeof value === 'string' && credentialPattern.test(value)
});
})();
