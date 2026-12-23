'use strict';
// NÃO EXECUTAR nesta etapa. Entradas exclusivamente sintéticas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
globalThis.crypto ??= webcrypto;
require('../diagnostics-trace-schema.js');
const s = globalThis.DiagnosticsTraceSchema;
const id = c => c.repeat(32);
function event(overrides = {}) {
  return { schema: 1, type: 'observation', role: 'content', sourceId: id('a'), sourceSeq: 1,
    eventId: `${id('a')}:1`, authorizationId: id('b'), taskId: id('c'), contextId: id('d'),
    wallMs: 1700000000000, monoUs: 42, phase: 'observed', availability: 'available', ...overrides };
}
function reject(value, origin = { sourceSeq: 1 }) {
  const result = s.createTraceValidator().validate(value, origin);
  assert.equal(result.ok, false); assert.equal(result.code, 'SCHEMA_REJECTED');
  assert.equal(result.gap.reason, 'schema-rejected'); assert.equal(result.gap.from, origin.sourceSeq);
  return result;
}
test('identidades aleatórias por namespace e sequências reservadas', () => {
  const ids = s.TRACE_NAMESPACES.map(name => s.newTraceId(name));
  assert.equal(new Set(ids).size, ids.length); ids.forEach(value => assert.match(value, /^[a-f0-9]{32}$/));
  assert.throws(() => s.newTraceId('credential'));
  const a = s.createTraceSource('content'), b = s.createTraceSource('content');
  assert.notEqual(a.sourceId, b.sourceId);
  const one = a.reserve(), two = a.reserve();
  assert.equal(one.sourceSeq, 1); assert.equal(two.sourceSeq, 2); assert.equal(a.reserved, 2);
  assert.equal(one.eventId, `${a.sourceId}:1`); assert.equal(two.eventId, `${a.sourceId}:2`);
});
test('valida versão, tipo, papel e autorização de papel por tipo', () => {
  assert.equal(s.createTraceValidator().validate(event()).ok, true);
  for (const bad of [{ schema: 2 }, { type: 'unknown' }, { role: 'external' },
    { type: 'replica.decision', role: 'content', stage: 'replica-arbitration', decision: 'accepted', refs: { block: id('e') } }]) reject(event(bad));
  assert.equal(s.createTraceValidator().validate(event({ type: 'replica.decision', role: 'offscreen',
    stage: 'replica-arbitration', decision: 'accepted', refs: { block: id('e') } })).ok, true);
});
test('identidades e sequências malformadas e vínculo de origem são recusados', () => {
  for (const bad of [{ sourceId: 'a' }, { taskId: 'private' }, { sourceSeq: 0 },
    { sourceSeq: Number.MAX_SAFE_INTEGER + 1 }, { eventId: `${id('a')}:2` }]) reject(event(bad));
  reject(event(), { sourceSeq: 2 });
  assert.equal(s.createTraceValidator().validate(event(), { sourceSeq: 1, role: 'offscreen' }).ok, false);
});
test('allowlist aninhada e canários sintéticos não são devolvidos em rejeições', () => {
  const canary = 'SYNTHETIC_TOKEN_ONLY_6d4c';
  for (const bad of [{ apiKey: canary }, { message: canary }, { refs: { packet: id('e'), token: canary } },
    { offset: { start: 0, end: 1, cookie: canary } }, { causedBy: [{ eventId: `${id('e')}:1`, relation: 'explicit', url: canary }] }]) {
    const result = reject(event(bad)); assert.equal(JSON.stringify(result).includes(canary), false);
  }
});
test('rejeições contam independentemente e informam sequência e lacuna desconhecida', () => {
  const v = s.createTraceValidator();
  const a = v.validate(event({ schema: 2 }), { sourceSeq: 7 });
  const b = v.validate(event({ schema: 2 }));
  assert.equal(v.rejected, 2); assert.equal(a.gap.from, 7); assert.equal(a.gap.through, 7);
  assert.equal(b.gap.from, null); assert.equal(b.gap.through, null);
});
test('offsets semiabertos aceitam limites válidos e rejeitam inversões e frações', () => {
  const v = s.createTraceValidator();
  for (const offset of [{ start: 0, end: 0 }, { start: 4, end: 10 }]) assert.equal(v.validate(event({ offset })).ok, true);
  for (const offset of [{ start: 3, end: 2 }, { start: -1, end: 1 }, { start: 0, end: 0.5 }, { start: 0 }]) reject(event({ offset }));
});
test('causalidade explícita ou inferida é limitada e não pode apontar para si', () => {
  const v = s.createTraceValidator();
  for (const relation of ['explicit', 'inferred']) assert.equal(v.validate(event({ causedBy: [{ eventId: `${id('e')}:9`, relation }] })).ok, true);
  for (const causedBy of [[{ eventId: `${id('a')}:1`, relation: 'explicit' }], [{ eventId: 'x', relation: 'explicit' }],
    [{ eventId: `${id('e')}:1`, relation: 'assumed' }], Array(17).fill({ eventId: `${id('e')}:1`, relation: 'explicit' })]) reject(event({ causedBy }));
});
test('referência PCM exige captura, offsets alinhados, comprimento e estado coerentes', () => {
  const v = s.createTraceValidator();
  const pcm = { type: 'pcm.packet', captureId: id('e'), refs: { packet: id('f') }, offset: { start: 0, end: 2 }, blob: { id: id('1'), offset: 0, length: 4 } };
  assert.equal(v.validate(event(pcm)).ok, true);
  for (const bad of [{ blob: { id: id('1'), offset: 1, length: 4 } }, { blob: { id: id('1'), offset: 0, length: 2 } },
    { blob: undefined }, { availability: 'redacted' }]) reject(event({ ...pcm, ...bad }));
  assert.equal(v.validate(event({ ...pcm, availability: 'unavailable', blob: undefined })).ok, true);
});
test('fases e disponibilidade são domínios fechados e ordem direcional independente', () => {
  const v = s.createTraceValidator();
  for (const phase of ['observed','enqueued','sent','remote-observed','applied','acknowledged']) assert.equal(v.validate(event({ phase })).ok, true);
  for (const availability of ['available','unavailable','out-of-scope','redacted']) assert.equal(v.validate(event({ availability })).ok, true);
  reject(event({ phase: 'complete' })); reject(event({ availability: 'unknown' }));
  reject(event({ phase: 'observed', directionSeq: 1 }));
  assert.equal(v.validate(event({ phase: 'sent', directionSeq: 1 })).ok, true);
});
test('resultado validado copia e congela referências aninhadas', () => {
  const input = event({ refs: { block: id('e') }, causedBy: [{ eventId: `${id('f')}:4`, relation: 'inferred' }] });
  const result = s.createTraceValidator().validate(input); assert.equal(result.ok, true);
  input.refs.block = id('1'); input.causedBy[0].relation = 'explicit';
  assert.equal(result.value.refs.block, id('e')); assert.equal(result.value.causedBy[0].relation, 'inferred');
  assert.equal(Object.isFrozen(result.value.causedBy[0]), true);
});

test('ordinal de tentativa distingue falha local de envio e observação remota', () => {
  const failure = { type: 'wire.frame', role: 'offscreen', data: { direction: 'out', status: 'local-error', attemptSeq: 1 } };
  const validated = s.createTraceValidator().validate(event(failure));
  assert.equal(validated.ok, true);
  assert.equal(validated.value.data.attemptSeq, 1);
  assert.equal(validated.value.directionSeq, undefined);
  reject(event({ ...failure, directionSeq: 1 }));
  reject(event({ ...failure, phase: 'sent' }));
  reject(event({ ...failure, data: { ...failure.data, direction: 'in' } }));
  reject(event({ ...failure, data: { ...failure.data, status: 'local-send-returned' } }));
  reject(event({ ...failure, data: { ...failure.data, attemptSeq: 0 } }));
  assert.equal(s.createTraceValidator().validate(event({ type: 'wire.frame', role: 'offscreen',
    phase: 'remote-observed', directionSeq: 1, data: { direction: 'in' } })).ok, true);
});
