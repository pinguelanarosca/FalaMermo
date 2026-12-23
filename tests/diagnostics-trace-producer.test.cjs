'use strict';
// Transporte e relógios simulados; não substituem testes MV3 reais.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
globalThis.crypto ??= webcrypto;
require('../diagnostics-trace-schema.js');
require('../diagnostics-trace-producer.js');
const id = c => c.repeat(32);
function fixture() {
  const old = { chrome: globalThis.chrome, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval,
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const messages = [], timers = [], listeners = {};
  globalThis.setInterval = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  globalThis.clearInterval = () => {};
  globalThis.setTimeout = (fn, ms) => { if (ms === 0) queueMicrotask(fn); return 1; }; globalThis.clearTimeout = () => {};
  const port = { onMessage: { addListener(fn) { listeners.message = fn; } }, onDisconnect: { addListener(fn) { listeners.disconnect = fn; } },
    postMessage(value) { messages.push(JSON.parse(JSON.stringify(value))); }, disconnect() {} };
  globalThis.chrome = { runtime: { connect() { return port; } } };
  const producer = DiagnosticsTraceProducer.open({ jobId: 'synthetic-task', role: 'content' });
  const receive = data => listeners.message(data);
  const bind = (bytes = 2 * 1024 * 1024, events = 1024) => receive({ op: 'bound', authorizationId: id('a'), taskId: id('b'), contextId: id('c'), bytes, events, state: 'collecting', active: true });
  const tick = ms => timers.find(t => t.ms === ms).fn();
  const clean = () => { producer.close(false); Object.assign(globalThis, old); };
  return { producer, messages, receive, bind, tick, clean };
}
const fields = extra => Object.freeze({ type: 'observation', phase: 'observed', availability: 'available', ...extra });
test('origem desligada não oferece eventos antes da autorização', () => {
  const f = fixture(); try { assert.equal(f.producer.active, false); assert.equal(f.producer.offer(fields()), false); assert.deepEqual(f.messages.map(m => m.op), ['bind']); } finally { f.clean(); }
});
test('canário em campo proibido não entra no lote IPC e gera lacuna', () => {
  const f = fixture(); try {
    f.bind(); const first = f.messages.find(m => m.op === 'heartbeat'); f.receive({ op: 'heartbeat-ack', id: first.id });
    assert.equal(f.producer.offer(fields({ token: 'SYNTHETIC_SECRET_ONLY_4c8b' })), true);
    f.tick(250); f.tick(2000);
    assert.equal(JSON.stringify(f.messages).includes('SYNTHETIC_SECRET_ONLY_4c8b'), false);
    assert.ok(f.messages.some(m => m.op === 'heartbeat' && m.gaps.some(g => g.reason === 'schema-rejected' && g.from === 1)));
  } finally { f.clean(); }
});
test('somente dois lotes transitam por origem e cada lote tem até 128 eventos', () => {
  const f = fixture(); try {
    f.bind(); for (let i = 0; i < 300; i++) assert.equal(f.producer.offer(fields()), true);
    f.tick(250); f.tick(250);
    const batches = f.messages.filter(m => m.op === 'batch'); assert.equal(batches.length, 2);
    assert.deepEqual(batches.map(b => b.events.length), [128, 128]);
    assert.equal(new Set(batches.flatMap(b => b.events.map(e => e.eventId))).size, 256);
  } finally { f.clean(); }
});
test('pressão por crédito registra lacuna sem reter conteúdo excedente', () => {
  const f = fixture(); try {
    f.bind(3072, 128); const first = f.messages.find(m => m.op === 'heartbeat'); f.receive({ op: 'heartbeat-ack', id: first.id });
    assert.equal(f.producer.offer(fields()), true); assert.equal(f.producer.offer(fields()), false);
    f.tick(2000); assert.ok(f.messages.some(m => m.op === 'heartbeat' && m.gaps.some(g => g.reason === 'queue-capacity' && g.from === 2)));
  } finally { f.clean(); }
});

test('PCM sintético trafega em fatias JSON de até 24 KiB', async () => {
  const f = fixture(); try {
    f.bind(); const data = new Uint8Array(48000); data[0] = 17;
    const packet = Object.freeze({ type: 'pcm.packet', phase: 'observed', availability: 'available',
      captureId: id('d'), refs: Object.freeze({ packet: id('e') }), offset: Object.freeze({ start: 0, end: 24000 }),
      blob: Object.freeze({ id: id('f'), offset: 0, length: 48000 }) });
    assert.equal(f.producer.offer(packet, { id: id('f'), data }), true); f.tick(250);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const chunks = f.messages.filter(m => m.op === 'chunk'); assert.equal(chunks.length, 2);
    assert.ok(chunks.every(m => Buffer.from(m.data, 'base64').length <= 24 * 1024));
    assert.ok(f.messages.some(m => m.op === 'batch' && m.blobIds.includes(id('f'))));
  } finally { f.clean(); }
});
test('drenagem congela ofertas e confirma lotes preparados e a fila antes de selar', () => {
  const f = fixture(); try {
    f.bind(); assert.equal(f.producer.offer(fields()), true); f.tick(250);
    assert.equal(f.producer.offer(fields()), true);
    const drain = id('9');
    f.receive({ op: 'drain', id: drain, until: Date.now() + 3000 });
    assert.equal(f.producer.offer(fields()), false);
    const ready = f.messages.find(m => m.op === 'drain-ready');
    assert.equal(ready.lastReserved, 2);
    assert.equal(f.messages.filter(m=>m.op==='batch').length,1);
    f.receive({ op: 'drain-accepted', id: drain });
    const batches=f.messages.filter(m=>m.op==='batch');
    assert.equal(batches.length,2);
    assert.deepEqual(batches.map(m=>m.events[0].sourceSeq),[1,2]);
    f.receive({ op:'heartbeat-ack', id:f.messages.find(m=>m.op==='heartbeat').id });
    f.receive({ op:'receipt', id:batches[0].id });
    assert.equal(f.messages.some(m=>m.sealed),false);
    f.receive({ op:'receipt', id:batches[1].id });
    const seal=f.messages.find(m=>m.sealed);
    assert.deepEqual({pending:seal.pending,lastReserved:seal.lastReserved},{pending:0,lastReserved:2});
  } finally { f.clean(); }
});

test('lote parcial pendente consome somente seus eventos no crédito da origem', () => {
  const f = fixture();
  try {
    f.bind(2 * 1024 * 1024, 128);
    assert.equal(f.producer.offer(fields()), true);
    f.tick(250);
    for (let i = 0; i < 127; i++) assert.equal(f.producer.offer(fields()), true);
    assert.equal(f.producer.offer(fields()), false);
    f.tick(250);
    assert.deepEqual(f.messages.filter(m => m.op === 'batch').map(m => m.events.length), [1, 127]);
  } finally { f.clean(); }
});

test('encerramento ocioso aguarda recibo do lote e confirma a fronteira', async () => {
  const f = fixture();
  try {
    f.bind();
    assert.equal(f.producer.offer(fields()), true);
    const settled = f.producer.finishWhenIdle();
    const heartbeat = f.messages.find(m => m.op === 'heartbeat');
    const batch = f.messages.find(m => m.op === 'batch');
    f.receive({ op: 'heartbeat-ack', id: heartbeat.id });
    assert.equal(f.messages.some(m => m.sealed), false);
    f.receive({ op: 'receipt', id: batch.id });
    const seal=f.messages.find(m=>m.sealed);
    assert.deepEqual({pending:seal.pending,lastReserved:seal.lastReserved},{pending:0,lastReserved:1});
    f.receive({ op: 'closed' });
    await settled;
  } finally { f.clean(); }
});


test('heartbeat em retry preserva a fronteira original do identificador', () => {
  const f = fixture();
  try {
    f.bind();
    assert.equal(f.producer.offer(fields()), true);
    f.tick(2000);
    const controls = f.messages.filter(m=>m.op==='heartbeat');
    assert.deepEqual(controls[0], controls[1]);
    f.receive({ op:'heartbeat-ack', id:controls[0].id });
    f.tick(2000);
    assert.equal(f.messages.findLast(m=>m.op==='heartbeat').lastReserved,1);
  } finally { f.clean(); }
});
