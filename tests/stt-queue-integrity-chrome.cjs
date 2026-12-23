'use strict';

const assert = require('node:assert/strict');

module.exports = async function ({content, evaluate, worker, locate, attach, waitFor, base, target}) {
    const send = (type, payload) => content(`chrome.runtime.sendMessage(${JSON.stringify({type, payload})})`);
    const options = await target(base + 'options.html');
    const read = jobId => evaluate(options.session, `SttRealtime.recovery.packets(${JSON.stringify(jobId)}).then(
        packets => packets.map(packet => [packet.packetSequence, Array.from(new Uint8Array(packet.pcm))]))`);
    const make = (jobId, seq) => ({
        jobId, playerId: jobId, generation: 1, sampleRate: 16000,
        audioBase64: Buffer.alloc(3200, seq).toString('base64'),
        chunk: {jobId, chunkId: jobId + ':1', sequence: 1, packetSequence: seq, startMs: 0, endMs: seq * 100,
            overlapMs: 0, status: 'streaming', speechAfterOverlap: true},
    });
    const stored = (seqs) => seqs.map(seq => [seq, Array(3200).fill(seq)]);
    async function start(jobId) {
        const request = {jobId, playerId: jobId, generation: 1};
        assert.equal((await send('STT_CAPTURE_RESERVE', request)).success,true);
        assert.equal((await send('STT_LIVE_START', {...request, chunked:true, distributed:true})).success,true);
        return request;
    }
    async function openWire() {
        const target = await waitFor('offscreen ativo', () => locate(base + 'offscreen.html'));
        const session = await attach(target.targetId);
        await evaluate(session, 'globalThis.fixtureVadWire=true; fixtureSockets.forEach(socket=>socket.fixtureAudio=[])');
        return session;
    }
    const wire = session => evaluate(session, 'fixtureSockets.flatMap(socket=>socket.fixtureAudio??[])');
    const cancel = request => send('STT_LIVE_CANCEL', {...request,microphoneReleased:true});
    async function queue(jobId, mode, sequences) {
        const packets = sequences.map(seq => make(jobId,seq));
        return content(`(async()=>{
            const runtime=DictationRuntime, metrics={};
            const request=message=>chrome.runtime.sendMessage(message);
            let releaseAck;
            const late=new Promise(resolve=>releaseAck=resolve);
            const queue=new runtime.AudioQueue({metrics,maxPendingChunks:${mode==='capacity'?2:320},ackTimeoutMs:800,
                preserve:runtime.captureRecoveryMessage(request,${JSON.stringify(jobId)},'audio'),
                send:async payload=>{
                    const result=await request({type:'STT_LIVE_AUDIO',payload});
                    if(${mode==='lost'}&&result.audioAck){
                        globalThis.fixtureLateAck=()=>releaseAck(result);
                        return late;
                    }
                    return result;
                }
            });
            const offers=${JSON.stringify(packets)}.map(payload=>queue.pushCaptured(payload,3200));
            if(${mode==='cancel'})await queue.close();
            let error=null;
            try{await queue.drain();}catch(reason){error=reason.code;}
            globalThis.fixtureQueueMetrics=metrics;
            return {offers,metrics,error};
        })()`);
    }
    const a=await start('integrity-capacity');
    const firstWire=await openWire();
    const saturated=await queue(a.jobId,'capacity',[1,2,3]);
    assert.equal(saturated.error,'BACKPRESSURE');
    assert.deepEqual(saturated.offers,[true,true,true]);
    assert.equal(saturated.metrics.queuedBytes,6400);
    assert.equal(saturated.metrics.ackBytes,6400);
    assert.equal(saturated.metrics.rejectedBytes,3200);
    assert.equal(saturated.metrics.recoveredRejectedBytes,3200);
    assert.equal(saturated.metrics.pendingBytes+saturated.metrics.overflowPendingBytes,0);
    assert.deepEqual(await read(a.jobId),stored([1,2,3]));
    assert.deepEqual(await wire(firstWire),[make(a.jobId,1).audioBase64,make(a.jobId,2).audioBase64]);
    assert.equal((await cancel(a)).success,true);
    console.log('PASS saturação: 6.400 bytes confirmados, 3.200 recuperados localmente, zero pendências');

    assert.equal(await evaluate(options.session,'SttRealtime.recovery.archiveOldest(null)'),true);
    const archivedRetry=await send('STT_RECOVER_PCM',{jobId:a.jobId,kind:'audio',packets:[make(a.jobId,3)]});
    assert.equal(archivedRetry.existingBytes,3200);assert.equal(archivedRetry.newBytes,0);
    assert.deepEqual(await read(a.jobId),[]);
    const archived=await evaluate(options.session,`TaskArchive.getDefault().packets(${JSON.stringify(a.jobId)}).then(
        packets=>packets.map(packet=>[packet.packetSequence,[...packet.pcm]]))`);
    assert.deepEqual(archived,stored([1,2,3]));
    console.log('PASS nova tentativa encontra a cópia arquivada sem recriar o journal ativo');

    const b=await start('integrity-lost-ack');
    const secondWire=await openWire();
    const missed=await queue(b.jobId,'lost',[1,2]);
    assert.equal(missed.error,'ACK_TIMEOUT');
    assert.equal(missed.metrics.ackBytes||0,0);
    assert.equal(missed.metrics.recoveredAcceptedBytes,6400);
    assert.equal(missed.metrics.recoveryExistingBytes,3200);
    assert.equal(missed.metrics.recoveryNewBytes,3200);
    assert.equal(missed.metrics.pendingBytes,0);
    await content('fixtureLateAck()');
    assert.equal(await content('fixtureQueueMetrics.ackBytes||0'),0);
    const records=[1,2].map(seq=>make(b.jobId,seq));
    const repeated=await send('STT_RECOVER_PCM',{jobId:b.jobId,kind:'audio',packets:records});
    assert.equal(repeated.existingBytes,6400);assert.equal(repeated.newBytes,0);
    const conflict=await send('STT_RECOVER_PCM',{jobId:b.jobId,kind:'audio',packets:[{...records[0],audioBase64:records[1].audioBase64}]});
    assert.equal(conflict.code,'RECOVERY_CONFLICT');
    const foreign=await evaluate(options.session,`chrome.runtime.sendMessage(${JSON.stringify({
        type:'STT_RECOVER_PCM',payload:{jobId:b.jobId,kind:'audio',packets:records}
    })})`);
    assert.equal(foreign.code,'RECOVERY_ORIGIN');
    assert.deepEqual(await read(b.jobId),stored([1,2]));
    assert.deepEqual(await wire(secondWire),[make(b.jobId,1).audioBase64]);
    assert.equal((await cancel(b)).success,true);
    console.log('PASS ACK perdido: 3.200 existentes + 3.200 novos; recibo tardio e recuperação repetida não duplicam PCM');

    const c=await start('integrity-close');
    const thirdWire=await openWire();
    const closed=await queue(c.jobId,'cancel',[1,2]);
    assert.equal(closed.metrics.forwardedBytes,0);
    assert.equal(closed.metrics.recoveredAcceptedBytes,6400);
    assert.deepEqual(await wire(thirdWire),[]);
    assert.deepEqual(await read(c.jobId),stored([1,2]));
    assert.equal((await cancel(c)).success,true);
    console.log('PASS cancelamento antes do despacho: 6.400 bytes no RecoveryStore e zero no WebSocket');

    const d=await start('integrity-offscreen');
    await openWire();
    await evaluate(worker,'chrome.offscreen.closeDocument()');
    await waitFor('offscreen fechado',async()=>!(await locate(base+'offscreen.html')));
    const unavailable=await queue(d.jobId,'normal',[1,2]);
    assert.equal(unavailable.error,'STT_AUDIO_OFFSCREEN_UNAVAILABLE');
    assert.equal(unavailable.metrics.recoveredAcceptedBytes,6400);
    assert.equal(unavailable.metrics.ackBytes||0,0);
    assert.deepEqual(await read(d.jobId),stored([1,2]));
    assert.equal((await cancel(d)).success,true);
    console.log('PASS offscreen ausente: recuperação local pelo background sem reabrir transporte');

    const e=await start('integrity-vad');
    const vadWire=await openWire();
    await evaluate(worker,'SttRealtime.recovery.maxTotalBytes=1');
    const held=await content(`(async()=>{
        const runtime=DictationRuntime, request=message=>chrome.runtime.sendMessage(message);
        const preserve=runtime.captureRecoveryMessage(request,${JSON.stringify(e.jobId)},'vad');
        let fail, attempts=0;
        const done=new Promise(resolve=>fail=resolve);
        const vad=new SttVadLocal.CaptureVad({jobId:${JSON.stringify(e.jobId)},
            analyze:item=>({ok:true,seq:item.seq,base:false,weak:false}),
            consume:()=>{throw Error('falha de consumo controlada');},
            preserve:entries=>{attempts++;return preserve(entries);},
            onFailure:fail
        });
        globalThis.fixtureRecoveryVad=vad;
        await vad.prepare({ok:true});
        vad.push(Uint8Array.of(1,2));vad.push(Uint8Array.of(3,4));
        const failure=await done;
        return {code:failure.code,attempts,held:vad.retained.map(entry=>[...entry.pcm])};
    })()`);
    assert.deepEqual(held,{code:'VAD_RECOVERY_FAILED',attempts:2,held:[[1,2],[3,4]]});
    assert.deepEqual(await read('vad-'+e.jobId),[]);
    await evaluate(worker,'SttRealtime.recovery.maxTotalBytes=256*1024*1024');
    assert.equal(await content('DictationRuntime.retryCaptureRecovery()'),true);
    assert.deepEqual(await read('vad-'+e.jobId),[[1,[1,2]],[2,[3,4]]]);
    assert.deepEqual(await wire(vadWire),[]);
    assert.equal(await content('fixtureRecoveryVad.retained.length'),0);
    assert.equal((await cancel(e)).success,true);
    console.log('PASS falhas consecutivas do VAD: 4 bytes recuperados, sem envio de áudio sem validação');
};
