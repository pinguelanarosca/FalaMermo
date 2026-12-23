'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {AudioQueue, retryCaptureRecovery, hasPendingCaptureRecovery} = require('../dictation-runtime.js');
const {CaptureVad} = require('../stt-vad-client.js');
const {audioAck} = require('./stt-audio-fixture.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return {promise, resolve};
};
const packet = seq => ({jobId: 'queue', chunk: {packetSequence: seq}, audioBase64: Buffer.alloc(3200, seq).toString('base64')});
const reply = (payload, entries) => audioAck(payload, entries || 3200);
const decision = item => ({ok: true, seq: item.seq, base: false, weak: false});

for (const caps of [{maxPendingChunks: 2}, {maxPendingBytes: 6400}]) {
    test('saturação ' + JSON.stringify(caps) + ' recusa entrada e despacha o que já aceitou', async () => {
        const metrics = {}, transmitted = [], failures = [];
        const queue = new AudioQueue({...caps, metrics, onFailure: error => failures.push(error.code),
            send: async payload => { transmitted.push(payload.chunk.packetSequence); return reply(payload); }});
        assert.deepEqual([1, 2, 3].map(seq => queue.push(packet(seq), 3200)), [true, true, false]);
        await assert.rejects(queue.drain(), {code: 'BACKPRESSURE'});
        assert.deepEqual(transmitted, [1, 2]);
        assert.deepEqual(failures, ['BACKPRESSURE']);
        assert.equal(metrics.queuedBytes, 6400);
        assert.equal(metrics.ackBytes, 6400);
        assert.equal(metrics.pendingBytes, 0);
        assert.equal(metrics.unownedRejectedBytes, 3200);
    });
}

test('falha em trânsito preserva o restante e mantém ACK tardio/duplicado fora da contabilização', async () => {
    const late = deferred(), transmitted = [], durable = new Map(), metrics = {};
    const preserve = async entries => {
        let existingBytes = 0, newBytes = 0;
        for (const entry of entries) {
            const seq = entry.payload.chunk.packetSequence;
            if (durable.has(seq)) existingBytes += entry.bytes;
            else { durable.set(seq, entry.payload.audioBase64); newBytes += entry.bytes; }
        }
        return {existingBytes, newBytes};
    };
    const queue = new AudioQueue({metrics, preserve, ackTimeoutMs: 5, send: async payload => {
        transmitted.push(payload.chunk.packetSequence);
        durable.set(payload.chunk.packetSequence, payload.audioBase64);
        return late.promise;
    }});
    queue.push(packet(1), 3200);queue.push(packet(2), 3200);
    await assert.rejects(queue.drain(), {code: 'ACK_TIMEOUT'});
    late.resolve(reply(packet(1)));
    await tick();
    assert.equal(metrics.ackBytes || 0, 0);
    assert.equal(metrics.recoveredAcceptedBytes, 6400);
    assert.equal(metrics.recoveryExistingBytes, 3200);
    assert.equal(metrics.recoveryNewBytes, 3200);
    assert.equal(metrics.pendingBytes, 0);
    assert.deepEqual(transmitted,[1]);
    assert.deepEqual([...durable.values()],[packet(1).audioBase64,packet(2).audioBase64]);
});

test('recibo já consumido não confirma a próxima sequência', async () => {
    const metrics={}, recovered=[];
    const q=new AudioQueue({metrics,send:async()=>reply(packet(1)),
        preserve:async entries=>{recovered.push(...entries.map(entry=>entry.payload.chunk.packetSequence));return {newBytes:3200};}});
    q.push(packet(1),3200);q.push(packet(2),3200);
    await assert.rejects(q.drain(), {code:'STT_AUDIO_INVALID_ACK'});
    assert.equal(metrics.ackBytes,3200);assert.equal(metrics.recoveredAcceptedBytes,3200);
    assert.deepEqual(recovered,[2]);
});

test('cancelamento antes do despacho preserva aceitos e reserva de captura sem transmissão', async () => {
    const submitted=[], recovered=[], metrics={};
    const q=new AudioQueue({maxPendingChunks:1,metrics,send:async p=>submitted.push(p),
        preserve:async entries=>{recovered.push(...entries.map(e=>e.payload.audioBase64));return {newBytes:6400};}});
    assert.equal(q.pushCaptured(packet(1),3200),true);
    assert.equal(q.pushCaptured(packet(2),3200),true);
    await q.close();
    await assert.rejects(q.drain(),{code:'BACKPRESSURE'});
    assert.deepEqual(submitted,[]);
    assert.deepEqual(recovered,[packet(1).audioBase64,packet(2).audioBase64]);
    assert.equal(metrics.recoveredAcceptedBytes,3200);assert.equal(metrics.recoveredRejectedBytes,3200);
    assert.equal(metrics.pendingBytes+metrics.overflowPendingBytes,0);
});

test('invalidar a origem durante preservação não cria recuperação recursiva', async () => {
    const metrics={};let attempts=0, q;
    q=new AudioQueue({metrics,send:async()=>assert.fail('fechado antes do despacho'),preserve:async()=>{
        attempts++;
        void q.close();
        return {newBytes:3200};
    }});
    q.push(packet(1),3200);
    assert.equal(await q.close(),true);
    assert.equal(attempts,1);
    assert.equal(metrics.recoveredAcceptedBytes,3200);
    assert.equal(metrics.pendingBytes,0);
});

test('falhas consecutivas do VAD mantêm o frame de consumo e o seguinte até recuperar', async () => {
    let online=false, attempts=0, sent=0;
    const saved=[];
    const v=new CaptureVad({jobId:'vad',analyze:decision,
        async consume(){throw Error('falha no consumo');},
        async preserve(entries){
            attempts++;
            if(!online)throw Error('IndexedDB bloqueado');
            saved.push(...entries.map(e=>[e.captureSequence,[...e.pcm]]));
        },onDecision:()=>sent++});
    await v.prepare({ok:true});
    v.push(Uint8Array.of(1,2));v.push(Uint8Array.of(3,4));
    await tick();await v.ending;
    assert.equal(attempts,2);assert.equal(hasPendingCaptureRecovery(),true);
    assert.deepEqual(v.retained.map(e=>[...e.pcm]),[[1,2],[3,4]]);
    await v.cancel();
    online=true;
    assert.equal(await retryCaptureRecovery(),true);
    assert.equal(hasPendingCaptureRecovery(),false);
    assert.deepEqual(v.retained,[]);
    assert.deepEqual(saved,[[1,[1,2]],[2,[3,4]]]);
    assert.equal(sent,0);
});

test('VAD em preparação limita memória, rejeita pacote excedente e preserva os aceitos',async()=>{
    const saved=[];
    const v=new CaptureVad({jobId:'vad-limit',maxPackets:1,maxBytes:2,analyze:decision,
        consume:()=>assert.fail('não analisado'),preserve:async entries=>saved.push(...entries.map(e=>[...e.pcm]))});
    assert.equal(v.push(Uint8Array.of(1,2)),true);
    assert.equal(v.push(Uint8Array.of(3,4)),true);
    assert.equal(v.push(Uint8Array.of(5,6)),false);
    await v.ending;
    assert.equal(v.metrics.acceptedBytes,4);assert.equal(v.metrics.rejectedBytes,2);
    assert.deepEqual(saved,[[1,2],[3,4]]);
    assert.equal(v.metrics.peakBytes,4);
});

test('cancelamento do VAD espera o consumidor decidir a propriedade do frame em curso',async()=>{
    const accepted=deferred(), entered=deferred(), saved=[];
    const v=new CaptureVad({jobId:'vad-cancel',analyze:decision,
        consume:()=>{entered.resolve();return accepted.promise;},
        preserve:async entries=>saved.push(...entries.map(e=>[...e.pcm]))});
    await v.prepare({ok:true});
    v.push(Uint8Array.of(1,2));v.push(Uint8Array.of(3,4));
    await entered.promise;
    const closing=v.cancel();
    accepted.resolve(true);
    assert.equal(await closing,true);
    assert.deepEqual(saved,[[3,4]]);
    assert.equal(v.metrics.acceptedBytes,v.metrics.consumedBytes+v.metrics.recoveredBytes);
});

test('preservações rejeitadas de vários ditados compartilham um limite de memória', async()=>{
    let destinationReady=false, saved=0, accepted=0, rejected=0;
    const frame=new Uint8Array(3200);
    for(let job=0;job<9;job++){
        const v=new CaptureVad({jobId:'recovery-cap-'+job,analyze:decision,consume:()=>assert.fail('não analisado'),
            preserve:async entries=>{
                if(!destinationReady)throw Error('armazenamento bloqueado');
                saved+=entries.reduce((sum,entry)=>sum+entry.pcm.length,0);
            }});
        for(let seq=0;seq<100;seq++){
            if(v.push(frame))accepted+=frame.length;
            else rejected+=frame.length;
        }
        await v.blocked('destination');
    }
    assert.ok(accepted<=2*1024*1024);
    assert.ok(rejected>0);
    assert.equal(accepted+rejected,9*100*3200);
    destinationReady=true;
    assert.equal(await retryCaptureRecovery(),true);
    assert.equal(saved,accepted);
    assert.equal(hasPendingCaptureRecovery(),false);
});
