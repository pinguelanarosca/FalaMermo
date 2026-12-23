'use strict';
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const test=require('node:test');
const vm=require('node:vm');

const offscreen=readFileSync(require.resolve('../offscreen.js'),'utf8');
const reviewSource=offscreen.slice(offscreen.indexOf('const DECISION_MODELS='),offscreen.indexOf('function distributedTransport('));
const replaySource=offscreen.slice(offscreen.indexOf('async function runBlockReplay('),offscreen.indexOf('async function replaySttBlock('));

function fixture(answers){
 const requests=[],replays=[];
 const context=vm.createContext({AbortController,AbortSignal,performance,Uint8Array,
  crypto:{randomUUID:()=>`replay-${replays.length+1}`},
  sttModelOrder:id=>[id],getSttScheduler:()=>({}),
  distributedTransport(d){
   const packets=[];
   replays.push({id:d.payload.jobId,controller:d.controller,replay:d.replay,packets});
   return {submitAudioChunk:async packet=>packets.push(packet),finish:async()=>({text:'saída espúria'}),cancel(){}};
  },
  fetch:async(_url,{body})=>{
   const request=JSON.parse(body);
   requests.push({...request,input:JSON.parse(request.input)});
   return Response.json({answers:{selection:{type:'choice',choice:answers.shift()}}});
  },
 });
 vm.runInContext(reviewSource+replaySource,context);
 const original=[{jobId:'original',sequence:2,pcm:Uint8Array.of(1,2),packetSequence:41,startMs:200,endMs:210},
  {jobId:'original',sequence:2,pcm:Uint8Array.of(3,4),packetSequence:42,startMs:200,endMs:220}];
 const d={controller:new AbortController(),payload:{jobId:'original',apiKeys:['fixture']},
  recovery:{packets:async(jobId,sequence)=>{assert.deepEqual([jobId,sequence],['original',2]);return original;}}};
 const block=(candidates,extra={})=>({sequence:2,positionMs:200,bytes:4,context:'Fala anterior',candidates,...extra});
 return {requests,replays,original,d,block,review:(candidates,extra)=>context.reviewSttBlock(d,block(candidates,extra))};
}

test('pedido VERBATIM conserva texto misto e repetições e informa a concordância sem a impor',async()=>{
 const f=fixture(['a','b']);
 const text='Tá, tá, I, eu blépt-blépt... e se';
 assert.equal((await f.review([text,text])).index,0);
 assert.equal((await f.review(['Tá…',text],{agreement:'DIVERGENT'})).index,1);
 const [same,different]=f.requests;
 assert.deepEqual(same.input,{mode:'VERBATIM',context:'Fala anterior',replicaAgreement:'IDENTICAL',A:text});
 assert.equal(different.input.B,text);
 assert.equal(different.input.replicaAgreement,'DIVERGENT');
 assert.match(same.questions.selection.instructions,/inventadas, repetições, hesitações/);
 assert.match(same.questions.selection.instructions,/nunca como exigência de continuidade/);
 assert.match(same.questions.selection.instructions,/concordância entre réplicas favorece a aceitação/);
 assert.equal(f.replays.length,0);
});

test('códigos antigos de incompatibilidade de idioma e de texto curto não descartam a hipótese',async()=>{
 const f=fixture(['r04','r05']);
 const result=await f.review(['Hi!','Hi!']);
 assert.equal(result.arbiter,'local');
 assert.equal(result.rounds,undefined);
 assert.equal(f.replays.length,0);
 for(const {questions:{selection:{criteria}}} of f.requests){
  assert.equal(Object.hasOwn(criteria,'r04'),false);
  assert.equal(Object.hasOwn(criteria,'r05'),false);
 }
});

test('rejeição legítima sobrevive à concordância e abre nova execução com os bytes originais',async()=>{
 const f=fixture(['r01','r02']);
 const result=await f.review(['saída espúria','saída espúria']);
 assert.deepEqual(Array.from(result.rounds),['R01','R02']);
 assert.equal(f.requests[1].input.replicaAgreement,'NO_ALTERNATIVE');
 assert.equal(f.replays.length,1);
 const [replay]=f.replays;
 assert.notEqual(replay.id,f.d.payload.jobId);
 assert.notEqual(replay.controller,f.d.controller);
 assert.equal(replay.replay,true);
 assert.deepEqual(replay.packets.map(p=>Array.from(p.pcm)),[[1,2],[3,4],[]]);
 assert.deepEqual(replay.packets.map(p=>p.chunk.packetSequence),[1,2,3]);
 assert.equal(replay.packets.at(-1).endOnly,true);
});
