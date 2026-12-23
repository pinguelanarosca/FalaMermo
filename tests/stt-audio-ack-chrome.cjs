'use strict';

const assert = require('node:assert/strict');

module.exports = async function ({content, evaluate, worker, locate, attach, waitFor, base, target}) {
    const send = (type, payload) => content(`chrome.runtime.sendMessage(${JSON.stringify({type, payload})})`);
    async function start(jobId) {
        const request = {jobId, playerId: jobId, generation: 1};
        assert.equal((await send('STT_CAPTURE_RESERVE', request)).success, true);
        assert.equal((await send('STT_LIVE_START', {...request, chunked: true, distributed: true})).success, true);
        return request;
    }
    function submit(request, packetSequence, {boundary = false, sequence = 1, startMs = 0, endMs = 100} = {}) {
        const payload = {
            ...request, sampleRate: 16000,
            ...(boundary ? {endOnly: true} : {audioBase64: Buffer.alloc(3200, 1).toString('base64')}),
            chunk: {jobId: request.jobId, chunkId: request.jobId + ':' + sequence, sequence, packetSequence,
                startMs, endMs, overlapMs: 0,
                ...(boundary ? {status: 'closed', cutReason: 'finalization'} : {status: 'streaming', speechAfterOverlap: true})},
        };
        return content(`(() => {
            const metrics = {}, failures = [];
            const queue = new DictationRuntime.AudioQueue({metrics, send: payload =>
                chrome.runtime.sendMessage({type:'STT_LIVE_AUDIO', payload}),
                onFailure: error => failures.push(error.code ?? null)});
            const snapshot = () => ({ackBytes: metrics.ackBytes || 0, ackChunks: metrics.ackChunks || 0, failures});
            queue.push(${JSON.stringify(payload)}, ${boundary ? 0 : 3200});
            globalThis.fixtureAckSnapshot = snapshot;
            globalThis.fixtureAckResult = queue.drain().catch(() => {}).then(snapshot);
        })()`);
    }
    const result = () => content('fixtureAckResult');
    const ok = (ackBytes, ackChunks = 1) => ({ackBytes, ackChunks, failures: []});
    const rejected = code => ({ackBytes: 0, ackChunks: 0, failures: [code]});
    const options = await target(base + 'options.html');
    const retained = jobId => evaluate(options.session, `SttRealtime.recovery.packets(${JSON.stringify(jobId)}).then(
        packets => packets.map(packet => ({sequence: packet.packetSequence, bytes: packet.pcm.byteLength})))`);
    const offscreen = () => waitFor('offscreen ativo', () => locate(base + 'offscreen.html'));
    const lost = await start('ack-offscreen-ausente');
    await offscreen();
    await evaluate(worker, 'chrome.offscreen.closeDocument()');
    await waitFor('offscreen fechado', async () => !(await locate(base + 'offscreen.html')));
    await submit(lost, 1);
    const missing = await result();
    assert.deepEqual(await retained(lost.jobId), []);
    assert.deepEqual(missing, rejected('STT_AUDIO_OFFSCREEN_UNAVAILABLE'));
    for (const type of ['STT_LIVE_STOP', 'STT_LIVE_CANCEL', 'STT_LIVE_CANCEL', 'STT_LIVE_STOP']) {
        assert.equal((await send(type, {...lost, microphoneReleased: true})).success, true);
    }
    assert.equal(await locate(base + 'offscreen.html'), undefined);
    console.log('PASS ausência real do offscreen: ACK 0, PCM retido 0 e STOP/CANCEL idempotentes');

    const stored = await start('ack-recovery-store');
    const session = await attach((await offscreen()).targetId);
    await evaluate(session, `(() => {
        const store = SttRealtime.recovery;
        const append = store.append.bind(store);
        store.maxJobBytes = 3200;
        store.append = async (...args) => {
            if (!globalThis.fixtureAckGate) await new Promise(resolve => { globalThis.fixtureAckGate = resolve; });
            return append(...args);
        };
    })()`);
    await submit(stored, 1);
    await waitFor('primeira escrita bloqueada antes do commit', () => evaluate(session, 'typeof fixtureAckGate === "function"'));
    assert.deepEqual(await content('fixtureAckSnapshot()'), ok(0, 0));
    assert.deepEqual(await retained(stored.jobId), []);
    await evaluate(session, 'fixtureAckGate()');
    assert.deepEqual(await result(), ok(3200));
    assert.deepEqual(await retained(stored.jobId), [{sequence: 1, bytes: 3200}]);
    await submit(stored, 2, {boundary: true});
    assert.deepEqual(await result(), ok(0));
    assert.deepEqual(await retained(stored.jobId), [{sequence: 1, bytes: 3200}]);
    console.log('PASS recibo após commit real do IndexedDB e fronteira sem bytes');

    // A terceira sequência abre outro bloco, mas o limite provoca abort da transação real.
    await submit(stored, 3, {sequence: 2, startMs: 100, endMs: 200});
    assert.deepEqual(await result(), rejected('RECOVERY_LIMIT'));
    assert.deepEqual(await retained(stored.jobId), [{sequence: 1, bytes: 3200}]);
    console.log('PASS transação rejeitada sem confirmação e PCM anterior preservado');
};
