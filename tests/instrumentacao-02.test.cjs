'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
globalThis.crypto ??= require('node:crypto').webcrypto;
require('../diagnostics-trace-schema.js');require('../diagnostics-trace-producer.js');
const id=c=>c.repeat(32);
test('lacuna acumulada durante controle pendente é enviada imediatamente após ACK',()=>{
 const old=globalThis.chrome,messages=[],handlers={};
 const port={postMessage:message=>messages.push(structuredClone(message)),onMessage:{addListener:f=>handlers.message=f},onDisconnect:{addListener:f=>handlers.disconnect=f},disconnect(){}};
 globalThis.chrome={runtime:{connect:()=>port}};
 const p=DiagnosticsTraceProducer.open({jobId:'synthetic',role:'offscreen'});
 try{
  handlers.message({op:'bound',authorizationId:id('a'),taskId:id('b'),contextId:id('c'),bytes:3072,events:128,state:'collecting',active:true});
  const initial=messages.find(m=>m.op==='heartbeat');
  const e=Object.freeze({type:'observation',phase:'observed',availability:'available'});
  assert.equal(p.offer(e),true);assert.equal(p.offer(e),false);
  assert.equal(messages.filter(m=>m.op==='heartbeat').length,1);
  handlers.message({op:'heartbeat-ack',id:initial.id});
  const next=messages.filter(m=>m.op==='heartbeat').at(-1);
  assert.notEqual(next.id,initial.id);assert.ok(next.gaps.some(g=>g.reason==='queue-capacity'&&g.from===2));
 }finally{p.close();globalThis.chrome=old}
});
test('justificativa R01 e origem local são emitidas sem modificar a escolha',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');const source=fs.readFileSync(require.resolve('../offscreen.js'),'utf8');const code=source.slice(source.indexOf('const DECISION_MODELS='),source.indexOf('function distributedTransport('));
 const events=[];let mode='reject';const context={AbortSignal,performance,JSON,Object,Number,Set,Error,Math,
  LiveConfig:{redactSecrets:v=>String(v)},FalaDiagnostics:{event(){}},DiagnosticsTraceHooks:{active:()=>true,emit:(_j,t,d,o)=>events.push({type:t,data:structuredClone(d),refs:structuredClone(o.refs)})},
  fetch:async()=>mode==='reject'?{ok:true,json:async()=>({answers:{selection:{type:'choice',choice:'r01'}}})}:{ok:false,status:503,body:{cancel:async()=>{}}}};
 context.globalThis=context;vm.runInNewContext(code+'\nglobalThis.runDecision=decideSttBlock;',context);
 const d={controller:new AbortController(),payload:{jobId:'synthetic',apiKeys:['dummy']}};
 const first=await context.runDecision(d,{sequence:4,positionMs:1,candidates:['synthetic'],context:''},1);
 assert.equal(first.reason,'R01');const reject=events.find(e=>e.data.kind==='decision-outcome');assert.equal(reject.data.status,'reject');assert.match(reject.data.text,/assinatura conhecida de alucinação/);
 events.length=0;mode='fallback';const result=await context.runDecision(d,{sequence:4,positionMs:1,candidates:['synthetic'],context:''},1);
 assert.equal(result.arbiter,'local');assert.ok(events.some(e=>e.data.kind==='decision-local-fallback'&&e.data.reason==='attempts-exhausted'));
});
