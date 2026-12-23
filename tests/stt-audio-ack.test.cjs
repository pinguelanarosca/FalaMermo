'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const {AudioQueue} = require('../dictation-runtime.js');

const packet = {
    jobId: 'ack-test', playerId: 'ack-test', operation: 'STT_LIVE_AUDIO',
    audioBase64: Buffer.alloc(3200).toString('base64'), chunk: {packetSequence: 1},
};
const sender = {tab: {id: 2}, documentId: 'editor'};

function playback(hasDocument, sendMessage) {
    const source = fs.readFileSync(require.resolve('../background.js'), 'utf8');
    const context = vm.createContext({chrome: {
        offscreen: {hasDocument},
        runtime: {sendMessage},
    }});
    vm.runInContext(source.replace(/^import .*?;$/gm, '')
        .replace('__require("extension/src/background/index.ts");', 'globalThis.load = __require;'), context);
    return context.load('extension/src/services/backgroundPlayback.ts').handlePlaybackCommand;
}

async function measure(send) {
    const metrics = {}, failures = [];
    const queue = new AudioQueue({metrics, send, onFailure: error => failures.push(error.code)});
    assert.equal(queue.push(packet, 3200), true);
    await queue.drain().catch(() => {});
    return {ackBytes: metrics.ackBytes || 0, ackChunks: metrics.ackChunks || 0, failures};
}

test('offscreen ausente não confirma áudio e mantém STOP/CANCEL idempotentes', async () => {
    const forwarded = [];
    const command = playback(async () => false, async message => forwarded.push(message));
    const result = await measure(payload => command(payload, sender));
    assert.equal(forwarded.length, 0);
    assert.deepEqual(result, {ackBytes: 0, ackChunks: 0, failures: ['STT_AUDIO_OFFSCREEN_UNAVAILABLE']});
    for (const operation of ['STT_LIVE_STOP', 'STT_LIVE_CANCEL']) {
        for (let i = 0; i < 2; i++) assert.equal((await command({...packet, operation}, sender)).success, true);
    }
    assert.equal(forwarded.length, 0);
});

test('desaparecimento entre hasDocument e envio tem código de falha de entrega', async () => {
    for (const sendMessage of [async () => { throw Error('Receiving end does not exist'); }, async () => undefined]) {
        const command = playback(async () => true, sendMessage);
        assert.deepEqual(await measure(payload => command(payload, sender)), {
            ackBytes: 0, ackChunks: 0, failures: ['STT_AUDIO_DELIVERY_FAILED'],
        });
    }
});

test('AudioQueue exige recibo específico com tarefa, sequência, tamanho e tipo', async () => {
    const ack = {jobId: packet.jobId, packetSequence: 1, bytes: 3200, kind: 'persisted'};
    for (const audioAck of [undefined, {...ack, packetSequence: 2}, {...ack, jobId: 'other'},
        {...ack, bytes: 0}, {...ack, kind: 'boundary'}]) {
        assert.deepEqual(await measure(async () => ({success: true, audioAck})), {
            ackBytes: 0, ackChunks: 0, failures: ['STT_AUDIO_INVALID_ACK'],
        });
    }
    assert.deepEqual(await measure(async () => ({success: true, audioAck: ack})), {
        ackBytes: 3200, ackChunks: 1, failures: [],
    });
});
