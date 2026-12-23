'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
globalThis.crypto ??= require('node:crypto').webcrypto;
require('../diagnostics-trace-schema.js');require('../diagnostics-trace-producer.js');
const id=c=>c.repeat(32);
function fixture(){
 const old={chrome:globalThis.chrome,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout,now:Date.now};
 const timers=[],messages=[],listeners={};let clock=1000;
 globalThis.setInterval=(fn,ms)=>(timers.push({fn,ms}),timers.length);globalThis.clearInterval=()=>{};
 globalThis.setTimeout=(fn,ms)=>{if(ms===0)queueMicrotask(fn);return 1};globalThis.clearTimeout=()=>{};Date.now=()=>clock;
 const port={postMessage:m=>messages.push(structuredClone(m)),onMessage:{addListener:f=>listeners.message=f},onDisconnect:{addListener:f=>listeners.disconnect=f},disconnect(){}};
 globalThis.chrome={runtime:{connect:()=>port}};
 const producer=DiagnosticsTraceProducer.open({jobId:'sintetico',role:'offscreen'});
 const receive=m=>listeners.message(m),tick=ms=>timers.find(t=>t.ms===ms).fn();
 const bind=()=>receive({op:'bound',authorizationId:id('a'),taskId:id('b'),contextId:id('c'),bytes:1024*1024,events:16,state:'collecting',active:true});
 return {producer,messages,receive,tick,bind,advance:ms=>clock+=ms,clean(){producer.close(false);Object.assign(globalThis,{chrome:old.chrome,setInterval:old.setInterval,clearInterval:old.clearInterval,setTimeout:old.setTimeout,clearTimeout:old.clearTimeout});Date.now=old.now;}};
}
const event=(type,data={})=>Object.freeze({type,phase:'observed',availability:'available',data:Object.freeze(data)});
test('reserva contém tráfego volumoso e registra lacuna, preservando decisão',()=>{
 const f=fixture();try{f.bind();const heartbeat=f.messages.find(m=>m.op==='heartbeat');f.receive({op:'heartbeat-ack',id:heartbeat.id});
 for(let i=0;i<12;i++)assert.equal(f.producer.offer(event('wire.frame',{kind:'frame'})),true);
 assert.equal(f.producer.offer(event('wire.frame',{kind:'frame'})),false);
 assert.equal(f.producer.offer(event('decision.state',{kind:'decision-outcome',status:'reject',reason:'R01'})),true);
 f.tick(250);const batch=f.messages.find(m=>m.op==='batch');assert.ok(batch.events.some(e=>e.type==='decision.state'&&e.data.reason==='R01'));
 f.tick(2000);assert.ok(f.messages.some(m=>m.op==='heartbeat'&&m.gaps.some(g=>g.reason==='queue-capacity'&&g.from===13)));
 }finally{f.clean()}
});
test('lote sem recibo mantém identidade após cinco segundos e aceita confirmação tardia',()=>{
 const f=fixture();try{f.bind();const heartbeat=f.messages.find(m=>m.op==='heartbeat');f.receive({op:'heartbeat-ack',id:heartbeat.id});
 assert.equal(f.producer.offer(event('decision.state',{kind:'decision-outcome',status:'reject'})),true);f.tick(250);f.advance(5100);f.tick(250);f.tick(2000);
 const batches=f.messages.filter(m=>m.op==='batch');assert.ok(batches.length>=2);assert.equal(batches[0].id,batches.at(-1).id);
 assert.equal(f.messages.some(m=>m.op==='heartbeat'&&m.gaps.some(g=>g.reason==='batch-timeout')),false);
 f.receive({op:'receipt',id:batches[0].id});f.tick(250);assert.equal(f.messages.filter(m=>m.op==='batch').length,batches.length);
 }finally{f.clean()}
});
test('esquema restringe campos e remove canário de credencial',()=>{
 const s=globalThis.DiagnosticsTraceSchema;
 const data=s.traceData('decision.state',{kind:'decision-response',text:'api_key=SEGREDO_SINTETICO',unauthorized:'forbidden'});
 assert.equal(data.text,'[conteúdo removido]');assert.equal('unauthorized' in data,false);
});
test('decisão contextual registra requisição, resposta, parsing e rejeição sem chave',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');const source=fs.readFileSync(require.resolve('../offscreen.js'),'utf8');
 const code=source.slice(source.indexOf('const DECISION_MODELS='),source.indexOf('function distributedTransport('));
 const events=[];const fakeSecret='SYNTHETIC_FAKE_KEY_329',schema=globalThis.DiagnosticsTraceSchema;
 const context={AbortSignal,performance,JSON,Object,Number,Set,Error,Math,
  LiveConfig:{redactSecrets:(v,keys)=>keys.reduce((text,key)=>text.split(key).join('[chave ocultada]'),String(v))},
  FalaDiagnostics:{event(){}},DiagnosticsTraceHooks:{active:()=>true,emit:(_job,type,data,options)=>events.push({type,data:schema.traceData(type,structuredClone(data)),refs:options.refs})},
  fetch:async()=>({ok:true,json:async()=>({answers:{selection:{type:'choice',choice:'r01'}}})})};
 context.globalThis=context;vm.runInNewContext(code+'\nglobalThis.runDecision=decideSttBlock;',context);
 const result=await context.runDecision({controller:new AbortController(),payload:{jobId:'synthetic',apiKeys:[fakeSecret]}},{sequence:4,positionMs:10,candidates:['fala sintética'],context:'contexto '+fakeSecret},1);
 assert.equal(result.reason,'R01');assert.deepEqual(events.map(e=>e.data.kind).filter(k=>['decision-request','decision-response','decision-parsed','decision-outcome'].includes(k)),['decision-request','decision-response','decision-parsed','decision-outcome']);
 assert.ok(JSON.stringify(events).includes('fala sintética'));assert.ok(JSON.stringify(events).includes('r01'));assert.equal(JSON.stringify(events).includes(fakeSecret),false);
 assert.ok(events.every(e=>e.refs.block===4&&e.refs.attempt===1001));
});
test('exportador existente inclui decisão e lacuna sintéticas no ZIP',async()=>{
 require('../diagnostics-trace-export.js');const oldChrome=globalThis.chrome;globalThis.chrome={runtime:{getManifest:()=>({version:'synthetic'})}};
 try{
  const rows=[{eventId:id('d')+':1',taskId:id('b'),sourceId:id('d'),sourceSeq:1,wallMs:1,commitSeq:1,type:'decision.state',phase:'observed',availability:'available',refs:{block:id('e'),attempt:id('f')},data:{kind:'decision-outcome',status:'reject',reason:'R01'}}],chunks=[];
  await DiagnosticsTraceExport.exportTrace({lease:{id:id('a'),fence:1,selection:{index:'task'},sources:[]},signal:new AbortController().signal,streaming:false,onProgress:()=>{},openVolume:async()=>({write:async bytes=>chunks.push(Buffer.from(bytes)),close:async()=>{},abort:async()=>{}}),request:async command=>{
   if(command==='LOG_PAGE')return{events:rows,nextAfter:1};
   if(command==='LOG_GAPS')return{rows:[{reason:'batch-timeout',from:2,through:2}],nextAfter:null};
   if(command==='LOG_RECEIPTS')return{rows:[],nextAfter:null};throw Error(command);
  }});
  const zip=Buffer.concat(chunks);assert.ok(zip.includes(Buffer.from('events/0000001.jsonl')));assert.ok(zip.includes(Buffer.from('decision-outcome')));assert.ok(zip.includes(Buffer.from('"reason":"R01"')));assert.ok(zip.includes(Buffer.from('batch-timeout')));assert.ok(zip.includes(Buffer.from('"coverage":"partial"')));
 }finally{globalThis.chrome=oldChrome}
});
