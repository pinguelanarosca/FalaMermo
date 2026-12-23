'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// No real Gemini or microphone. The production MV3 route and RecoveryStore are used.
function installWireFixture(profiles){
    if(!globalThis.fixtureOriginalWebSocket){
        globalThis.fixtureOriginalWebSocket=WebSocket;
        globalThis.fixtureSttWireStats=[];
        const emit=LiveSttDiagnostics.emit;
        LiveSttDiagnostics.emit=packet=>{
            if(['activity-end','chunk-error','wire-closed'].includes(packet.stage))fixtureSttWireStats.push(packet);
            return emit(packet);
        };
        globalThis.fixtureSttWireWebSocket=class extends fixtureOriginalWebSocket{
            constructor(url){
                super(url);
                this.profile=fixtureSttProfiles[this.fixtureAccount]||'fast';
                this.created=performance.now();
                this.sampleAt=this.created;
                this.logicalBuffer=['stuck','temporary'].includes(this.profile)?131072:this.profile==='variable'?126976:0;
                this.observedBuffer=this.logicalBuffer;
                this.wire={bytes:0,packets:0,first:null,last:null,order:true,exact:true,lastType:null,ends:0,dropped:0};
                Object.defineProperty(this,'bufferedAmount',{get:()=>{
                    const now=performance.now(),lag=now-this.created;
                    this.firstBufferRead??=now;
                    const rate=this.profile==='stuck'?0:this.profile==='temporary'&&now-this.firstBufferRead<120?0:
                        this.profile==='variable'?(lag%170<110?32:4096):1000000;
                    this.logicalBuffer=Math.max(0,this.logicalBuffer-(now-this.sampleAt)*rate);
                    this.sampleAt=now;
                    return Math.floor(this.logicalBuffer);
                }});
            }
            send(raw){
                const input=JSON.parse(raw).realtimeInput;
                if(!input)return super.send(raw);
                if(this.readyState!==1){this.wire.dropped++;return;}
                if(this.profile==='throw'&&input.audio)throw Error('Falha controlada em send');
                this.logicalBuffer=this.bufferedAmount+raw.length;
                this.observedBuffer=Math.max(this.observedBuffer,this.logicalBuffer);
                const type=Object.keys(input)[0];
                this.wire.lastType=type;
                if(input.audio){
                    const data=atob(input.audio.data);
                    const seq=data.charCodeAt(0)+data.charCodeAt(1)*256;
                    for(let i=2;i<data.length;i++)if(data.charCodeAt(i)!==seq%251)this.wire.exact=false;
                    if(this.wire.last!==null&&seq!==this.wire.last+1)this.wire.order=false;
                    this.wire.first??=seq;this.wire.last=seq;
                    this.wire.bytes+=data.length;this.wire.packets++;
                }
                if(['activityEnd','audioStreamEnd'].includes(type))this.wire.ends++;
                super.send(raw);
                if(this.profile==='closing'&&input.audio)this.readyState=2;
                if(this.profile==='disconnect'&&input.audio)this.close(1006,'fixture');
            }
        };
    }
    globalThis.fixtureSttProfiles=profiles;
    globalThis.WebSocket=fixtureSttWireWebSocket;
    return fixtureSockets.length;
}

module.exports=async function({content,evaluate,worker,locate,attach,waitFor,base,target,call}){
    const send=(type,payload)=>content(`chrome.runtime.sendMessage(${JSON.stringify({type,payload})})`);
    const options=await target(base+'options.html');
    async function start(profiles,label){
        const jobId=randomUUID(), request={jobId,playerId:jobId,generation:1};
        const keys=Object.keys(profiles);
        await evaluate(worker,`chrome.storage.local.set({api:{apiKeys:${JSON.stringify(keys)}}})`);
        assert.equal((await send('STT_CAPTURE_RESERVE',request)).success,true);
        assert.equal((await send('STT_LIVE_START',{...request,chunked:true,distributed:true})).success,true);
        const page=await waitFor('offscreen',()=>locate(base+'offscreen.html'));
        const session=await attach(page.targetId);
        const start=await evaluate(session,`(${installWireFixture.toString()})(${JSON.stringify(profiles)})`);
        return {request,session,start,label};
    }
    const feed=(job,start,end,endOnly=false)=>content(`(async()=>{
        let ackBytes=0,maxAckMs=0;
        for(let seq=${start};seq<=${end};seq++){
            const closed=${endOnly};
            const bytes=new Uint8Array(closed?0:3200);
            if(!closed){bytes.fill(seq%251);new DataView(bytes.buffer).setUint16(0,seq,true);}
            const p=${JSON.stringify(job.request)};
            const before=performance.now();
            const result=await chrome.runtime.sendMessage({type:'STT_LIVE_AUDIO',payload:{...p,sampleRate:16000,
                ...(closed?{endOnly:true}:{audioBase64:btoa(String.fromCharCode(...bytes))}),
                chunk:{jobId:p.jobId,chunkId:p.jobId+':1',sequence:1,packetSequence:seq,startMs:0,endMs:(closed?seq-1:seq)*100,
                    overlapMs:0,status:closed?'closed':'streaming',speechAfterOverlap:true,...(closed?{cutReason:'finalization'}:{})}}});
            if(!result.success||result.audioAck?.bytes!==bytes.length||result.audioAck?.packetSequence!==seq)throw Error(JSON.stringify(result));
            ackBytes+=result.audioAck.bytes;
            maxAckMs=Math.max(maxAckMs,performance.now()-before);
        }
        return {ackBytes,maxAckMs};
    })()`);
    const wires=job=>evaluate(job.session,`fixtureSockets.slice(${job.start}).map(s=>({profile:s.profile,...s.wire,peak:s.observedBuffer}))`);
    const stats=job=>evaluate(job.session,`fixtureSttWireStats.filter(p=>p.jobId===${JSON.stringify(job.request.jobId)})`);
    const recover=job=>evaluate(options.session,`SttRealtime.recovery.packets(${JSON.stringify(job.request.jobId)}).then(packets=>{
        let exact=true,bytes=0;
        for(let i=0;i<packets.length;i++){
            const p=packets[i],seq=i+1,pcm=new Uint8Array(p.pcm);bytes+=pcm.length;
            exact=exact&&p.packetSequence===seq&&pcm.length===3200&&new DataView(p.pcm).getUint16(0,true)===seq&&pcm.subarray(2).every(value=>value===seq%251);
        }
        return {bytes,packets:packets.length,exact};
    })`);
    const cancel=job=>send('STT_LIVE_CANCEL',{...job.request,microphoneReleased:true});
    const stop=job=>send('STT_LIVE_STOP',{...job.request,microphoneReleased:true});
    const pass=(label,details)=>console.log('PASS '+label+' '+JSON.stringify(details));
    const finish=async(job,count)=>{
        await feed(job,count+1,count+1,true);
        assert.equal((await stop(job)).success,true);
        return waitFor('atividade encerrou depois do PCM '+job.label,async()=>{
            const current=await wires(job);
            return current.some(w=>w.ends>0)&&current;
        });
    };

    const {WebSocketServer}=require('ws');
    const server=new WebSocketServer({host:'127.0.0.1',port:0});
    try{
        await new Promise((resolve,reject)=>server.once('listening',resolve).once('error',reject));
        const received=[];
        server.on('connection',socket=>socket.on('message',body=>{
            const message=JSON.parse(body.toString());
            if(message.setup){socket.send(JSON.stringify({setupComplete:{}}));return;}
            received.push(message.realtimeInput);
        }));
        const native=await start({'fixture-native':'fast'},'loopback nativo');
        await evaluate(native.session,`globalThis.WebSocket=class extends fixtureNativeWebSocket{
            constructor(){super('ws://127.0.0.1:${server.address().port}/stt');}
        };true`);
        assert.equal((await feed(native,1,12)).ackBytes,38400);
        await feed(native,13,13,true);
        assert.equal((await stop(native)).success,true);
        await waitFor('activityEnd no servidor local',()=>received.some(packet=>packet.activityEnd));
        assert.deepEqual(received.map(packet=>Object.keys(packet)[0]),['activityStart',...Array(12).fill('audio'),'activityEnd']);
        let nativeBytes=0;
        for(const [index,packet] of received.slice(1,-1).entries()){
            const seq=index+1,bytes=Buffer.from(packet.audio.data,'base64'),expected=Buffer.alloc(3200,seq%251);
            expected.writeUInt16LE(seq);
            assert.deepEqual(bytes,expected);
            nativeBytes+=bytes.length;
        }
        assert.deepEqual(await recover(native),{bytes:nativeBytes,packets:12,exact:true});
        const local=await waitFor('contadores de WebSocket nativo',async()=>(await stats(native)).find(p=>p.stage==='activity-end'));
        assert.equal(local.websocketEnqueuedBytes,nativeBytes);
        await evaluate(native.session,'globalThis.WebSocket=fixtureSttWireWebSocket;true');
        await cancel(native);
        pass('WebSocket nativo com servidor local', {accepted:local.websocketEnqueuedBytes,serverReceived:nativeBytes,persisted:nativeBytes});
    }finally{
        for(const socket of server.clients)socket.terminate();
        await new Promise(resolve=>server.close(resolve));
    }

    const pair=await start({'fixture-slow':'stuck','fixture-fast':'fast'},'duas réplicas');
    const pairAck=await feed(pair,1,16);
    await waitFor('duas réplicas abertas',async()=>(await wires(pair)).length===2);
    const pairWire=await finish(pair,16);
    assert.equal(pairAck.ackBytes,51200);
    assert.deepEqual(await recover(pair),{bytes:51200,packets:16,exact:true});
    assert.equal(pairWire.find(w=>w.profile==='stuck').bytes,0);
    const fast=pairWire.find(w=>w.profile==='fast');
    assert.deepEqual([fast.bytes,fast.last,fast.order,fast.ends], [51200,16,true,1]);
    await cancel(pair);
    pass('réplica saudável avança enquanto a outra aguarda',pairWire);

    const transient=await start({'fixture-temporary':'temporary'},'drenagem temporária');
    const transientAck=await feed(transient,1,12);
    const [resumed]=await finish(transient,12);
    const transientStats=await waitFor('métricas de drenagem temporária',async()=>
        (await stats(transient)).find(p=>p.stage==='wire-closed'));
    assert.equal(transientAck.ackBytes,38400);
    assert.deepEqual(await recover(transient),{bytes:38400,packets:12,exact:true});
    assert.deepEqual([resumed.bytes,resumed.order,resumed.exact,resumed.ends,resumed.lastType],[38400,true,true,1,'activityEnd']);
    assert.ok(transientStats.wsDrainWaits>0);
    pass('congestionamento temporário drena antes de activityEnd',{
        ackBytes:transientAck.ackBytes,accepted:resumed.bytes,waitMs:Math.round(transientStats.wsDrainWaitMs)
    });

    const timeout=await start({'fixture-timeout':'stuck'},'prazo');
    const before=performance.now();
    assert.equal((await feed(timeout,1,4)).ackBytes,12800);
    await feed(timeout,5,5,true);
    assert.equal((await stop(timeout)).success,true);
    const failure=await waitFor('timeout de drenagem',async()=>(await stats(timeout)).find(p=>p.transportErrorCode==='WS_DRAIN_TIMEOUT'));
    assert.equal(failure.websocketEnqueuedBytes,0);
    assert.equal(failure.errorKind,'TIMEOUT');
    assert.deepEqual(await recover(timeout),{bytes:12800,packets:4,exact:true});
    assert.ok((await wires(timeout)).every(w=>w.bytes===0&&w.ends===0));
    pass('congestionamento persistente vence prazo sem liberar PCM', {elapsedMs:Math.round(performance.now()-before),waitMs:Math.round(failure.wsDrainWaitMs),peakWirePackets:failure.peakWirePackets});

    const aborted=await start({'fixture-cancel':'stuck'},'cancelamento');
    await feed(aborted,1,3);
    await waitFor('réplica em drenagem',async()=>(await wires(aborted)).length>0);
    const cancelAt=performance.now();
    assert.equal((await cancel(aborted)).success,true);
    assert.ok((await wires(aborted)).every(w=>w.bytes===0&&w.ends===0));
    assert.deepEqual(await recover(aborted),{bytes:9600,packets:3,exact:true});
    pass('cancelamento durante drenagem', {cancelMs:Math.round(performance.now()-cancelAt),persistedBytes:9600});

    for(const [profile,code,bytes,label] of [
        ['closing','WS_NOT_OPEN',3200,'conexão muda para CLOSING durante lote'],
        ['disconnect','WS_CLOSED',3200,'desconexão preserva código de fechamento'],
        ['throw','WS_SEND_FAILED',0,'exceção síncrona em send']
    ]){
        const job=await start({['fixture-'+profile]:profile},profile);
        await feed(job,1,3);
        const error=await waitFor(code,async()=>(await stats(job)).find(p=>p.transportErrorCode===code));
        assert.equal(error.websocketEnqueuedBytes,bytes);
        if(profile==='disconnect')assert.equal(error.closeCode,1006);
        assert.deepEqual(await recover(job),{bytes:9600,packets:3,exact:true});
        assert.ok((await wires(job)).every(w=>w.bytes===bytes&&w.ends===0&&w.dropped===0));
        assert.equal((await cancel(job)).success,true);
        pass(label, {code,closeCode:error.closeCode,accepted:bytes,persisted:9600});
    }

    const remote=await start({'fixture-remote':'fast'},'erro remoto');
    await feed(remote,1,2);
    await waitFor('réplica enviou',async()=>(await wires(remote)).some(w=>w.packets===2));
    await evaluate(remote.session,`fixtureSockets[${remote.start}].message({error:{code:503,status:'UNAVAILABLE'}})`);
    const provider=await waitFor('erro remoto identificado',async()=>(await stats(remote)).find(p=>p.transportErrorCode==='WS_REMOTE_ERROR'));
    assert.equal(provider.errorKind,'TRANSIENT');
    assert.equal(provider.httpStatus,503);
    assert.equal(provider.websocketEnqueuedBytes,6400);
    assert.deepEqual(await recover(remote),{bytes:6400,packets:2,exact:true});
    assert.equal((await cancel(remote)).success,true);
    pass('erro remoto preserva classificação e PCM', {code:provider.transportErrorCode,accepted:6400});

    for(const profile of ['fast','variable']){
        const soak=await start({['fixture-soak-'+profile]:profile},profile);
        await call('HeapProfiler.collectGarbage',{},soak.session);
        const count=1800,started=performance.now();
        const {usedSize:heapStart}=await call('Runtime.getHeapUsage',{},soak.session);
        let peakHeap=heapStart,ackBytes=0,maxAckMs=0;
        for(let index=1;index<=count;index+=30){
            const batch=await feed(soak,index,index+29);
            ackBytes+=batch.ackBytes;maxAckMs=Math.max(maxAckMs,batch.maxAckMs);
            peakHeap=Math.max(peakHeap,(await call('Runtime.getHeapUsage',{},soak.session)).usedSize);
        }
        const [accepted]=await finish(soak,count);
        assert.deepEqual([accepted.bytes,accepted.first,accepted.last,accepted.order,accepted.exact,accepted.ends,accepted.lastType],
            [count*3200,1,count,true,true,1,'activityEnd']);
        const retained=await recover(soak);
        assert.deepEqual(retained,{bytes:count*3200,packets:count,exact:true});
        await cancel(soak);
        const summary=(await stats(soak)).find(p=>p.stage==='wire-closed');
        assert.ok(summary.peakWirePcmBytes<=960000&&summary.peakWirePackets<=320);
        if(profile==='variable')assert.ok(summary.wsDrainWaits>0);
        pass('ditado prolongado '+profile,{packets:count,simulatedAudioSeconds:count/10,
            retained:retained.bytes,ackBytes,accepted:accepted.bytes,maxAckMs:Math.round(maxAckMs),
            elapsedMs:Math.round(performance.now()-started),heapStart,peakHeap,
            peakWirePackets:summary.peakWirePackets,peakWirePcmBytes:summary.peakWirePcmBytes,
            maxWireQueueWaitMs:Math.round(summary.maxWireQueueWaitMs),wsDrainWaits:summary.wsDrainWaits,
            wsDrainWaitMs:Math.round(summary.wsDrainWaitMs),wsMaxDrainWaitMs:Math.round(summary.wsMaxDrainWaitMs),wsBufferedPeak:Math.floor(summary.wsBufferedPeak)});
        await sleep(40);
    }
};
