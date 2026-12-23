'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const config=require('../live-config.js');
const {LiveSession,STT_WIRE_LIMITS}=require('../live-session-manager.js');
const {DistributedDictation}=require('../stt-realtime.js');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
const frame=Uint8Array.from({length:3200},(_,i)=>i%251);

function live({manual=true,state=1}={}){
    const wire=[];
    const session=new LiveSession({retire(){}},{mode:'dictation',modelId:config.DEFAULTS.sttModelId,vad:{disabled:manual}});
    session.ready=true;session.connectStartedAt=performance.now();
    session.socket={readyState:state,bufferedAmount:0,send(raw){if(this.readyState===1)wire.push(JSON.parse(raw).realtimeInput);}};
    return{session,wire,socket:session.socket};
}
const kinds=wire=>wire.map(item=>Object.keys(item)[0]);

test('OPEN aceita PCM e controles; CONNECTING, CLOSING e CLOSED não contam nenhum envio',()=>{
    const open=live();
    open.session.sendAudio(frame,16000,true);open.session.endAudio();
    assert.deepEqual(kinds(open.wire),['activityStart','audio','activityEnd']);
    assert.equal(open.session.sttSnapshot().websocketEnqueuedBytes,3200);
    for(const state of [0,2,3])for(const manual of [true,false]){
        const {session,wire}=live({manual,state});
        session.audioActivity=true;
        assert.throws(()=>session.sendAudio(frame),{code:'WS_NOT_OPEN',readyState:state});
        assert.throws(()=>session.endAudio(),{code:'WS_NOT_OPEN',readyState:state});
        assert.equal(session.sttSnapshot().websocketEnqueuedBytes,0);
        assert.equal(session.sttSnapshot().socketOpen,false);
        assert.deepEqual(wire,[]);
    }
});

test('mudança de estado entre activityStart e PCM mantém apenas o controle aceito',()=>{
    const {session,socket,wire}=live(),send=socket.send;
    socket.send=function(raw){send.call(this,raw);this.readyState=2;};
    assert.throws(()=>session.sendAudio(frame,16000,true),{code:'WS_NOT_OPEN'});
    assert.deepEqual(kinds(wire),['activityStart']);
    assert.equal(session.sttSnapshot().activityStarts,1);
    assert.equal(session.sttSnapshot().websocketEnqueuedBytes,0);
    assert.equal(session.sentNewSpeech,undefined);
});

test('falha síncrona preserva código original e não conta aceitação nem repete áudio',()=>{
    for(const code of [undefined,'FIXTURE_SEND']) {
        const {session,socket,wire}=live(),send=socket.send;
        const failure=Object.assign(Error('falha sintética'),{code});
        socket.send=function(raw){if(JSON.parse(raw).realtimeInput.audio)throw failure;send.call(this,raw);};
        assert.throws(()=>session.sendAudio(frame,16000,true),error=>code?error===failure:error.code==='WS_SEND_FAILED'&&error.cause===failure);
        assert.deepEqual(kinds(wire),['activityStart']);
        assert.equal(session.sttSnapshot().websocketEnqueuedBytes,0);
    }
});

test('drenagem temporária espera a marca baixa; desconexão, prazo e cancelamento são distintos',async()=>{
    const {session,socket}=live();
    const {highBytes,lowBytes}=STT_WIRE_LIMITS;
    socket.bufferedAmount=highBytes;
    let resumed=false;
    const writable=session.waitForSttWritable(frame.length).then(()=>{resumed=true;});
    socket.bufferedAmount=lowBytes+8192;
    await sleep(35);assert.equal(resumed,false);
    socket.bufferedAmount=lowBytes;
    await writable;assert.equal(resumed,true);
    assert.equal(session.sttSnapshot().wsDrainWaits,1);
    socket.bufferedAmount=highBytes;
    const disconnected=session.waitForSttWritable(frame.length);
    socket.readyState=3;
    await assert.rejects(disconnected,{code:'WS_NOT_OPEN'});
    socket.readyState=1;
    await assert.rejects(session.waitForSttWritable(frame.length,undefined,performance.now()+40),{code:'WS_DRAIN_TIMEOUT'});
    const abort=new AbortController(),reason=Object.assign(Error('cancelado'),{code:'CANCELLED'});
    const waiting=session.waitForSttWritable(frame.length,abort.signal);
    abort.abort(reason);
    await assert.rejects(waiting,error=>error===reason);
    assert.equal(session.sttSnapshot().websocketEnqueuedBytes,0);
});

function packet(jobId,seq,endOnly=false){
    return {endOnly,pcm:endOnly?new Uint8Array():frame,chunk:{
        jobId,chunkId:jobId+':1',sequence:1,packetSequence:seq,status:endOnly?'closed':'streaming',
        startMs:0,endMs:(endOnly?seq-1:seq)*100,overlapMs:0,speechAfterOverlap:true,
        ...(endOnly?{cutReason:'finalization'}:{})
    }};
}
function adapter(fixture,lane,closed){
    return {writable:bytes=>fixture.session.waitForSttWritable(bytes,lane.signal),
        send:(pcm,speech)=>fixture.session.sendAudio(pcm,16000,speech),end:()=>fixture.session.endAudio(),
        confirm(){},timeoutMs:5000,close(error){closed.push([lane.copy,error?.code]);}};
}

test('uma réplica congestionada não bloqueia a captura, a saudável ou activityEnd em ordem',async()=>{
    const slow=live(),healthy=live(),persisted=[],closed=[];
    slow.socket.bufferedAmount=STT_WIRE_LIMITS.highBytes;
    const d=new DistributedDictation({jobId:'replicas',wireCloseDrainMs:80,retain:async p=>persisted.push(p.pcm.slice()),
        openLane:async lane=>adapter(lane.copy===1?slow:healthy,lane,closed)});
    for(let i=1;i<=3;i++)await d.submitAudioChunk(packet(d.jobId,i));
    await d.submitAudioChunk(packet(d.jobId,4,true));
    const result=d.finish();
    try{
        assert.equal(persisted.length,3);
        assert.deepEqual(kinds(healthy.wire),['activityStart','audio','audio','audio','activityEnd']);
        assert.deepEqual(slow.wire,[]);
        await sleep(110);
        assert.ok(closed.some(([copy,code])=>copy===1&&code==='WS_DRAIN_TIMEOUT'));
        assert.equal(d.wireSnapshot().pendingWireBytes,0);
    }finally{d.cancel();await result.catch(()=>{});}
});

test('escoa em lotes cooperativos e faz activityEnd depois do último PCM pendente',async()=>{
    const opening=deferred(),socket=live(),closed=[];
    const d=new DistributedDictation({jobId:'backlog',copies:1,wireBurstPackets:2,retain:async()=>{},
        openLane:async lane=>{await opening.promise;return adapter(socket,lane,closed);}});
    for(let i=1;i<=6;i++)await d.submitAudioChunk(packet(d.jobId,i));
    await d.submitAudioChunk(packet(d.jobId,7,true));
    try{
        opening.resolve();await tick();
        assert.deepEqual(kinds(socket.wire),['activityStart','audio','audio']);
        for(let i=0;i<25&&!socket.wire.at(-1)?.activityEnd;i++)await sleep(5);
        assert.deepEqual(kinds(socket.wire),['activityStart',...Array(6).fill('audio'),'activityEnd']);
        assert.equal(d.wireSnapshot().peakWirePackets,6);
        assert.equal(d.wireSnapshot().wireCopyBytes,19200);
        assert.equal(d.wireSnapshot().pendingWireBytes,0);
    }finally{d.cancel();}
});

test('cancelamento durante espera libera a fila sem enviar PCM ou activityEnd',async()=>{
    const socket=live(),closed=[];
    socket.socket.bufferedAmount=STT_WIRE_LIMITS.highBytes;
    const d=new DistributedDictation({jobId:'cancel',copies:1,retain:async()=>{},
        openLane:async lane=>adapter(socket,lane,closed)});
    await d.submitAudioChunk(packet(d.jobId,1));
    await d.submitAudioChunk(packet(d.jobId,2,true));
    const result=d.finish();d.cancel();
    await assert.rejects(result,{code:'CANCELLED'});
    socket.socket.bufferedAmount=0;
    await tick();
    assert.deepEqual(socket.wire,[]);
    assert.equal(d.wireSnapshot().pendingWireBytes,0);
});
