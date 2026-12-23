'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const schema=fs.readFileSync(require.resolve('../diagnostics-trace-schema.js'),'utf8');
const hooks=fs.readFileSync(require.resolve('../diagnostics-trace-hooks.js'),'utf8');
function fixture(){
 const events=[];let seq=0;
 const port={active:true,metadataOnly:false,offer(event){events.push(structuredClone(event));this.lastEventId='a'.repeat(32)+':'+(++seq);return true}};
 const c=vm.createContext({crypto:require('node:crypto').webcrypto,console,document:{},location:{href:'chrome-extension://mock/offscreen.html'},chrome:{runtime:{getURL:()=> 'chrome-extension://mock/',onMessage:{addListener(){}}}},DiagnosticsTraceProducer:{open:()=>port}});
 vm.runInContext(schema,c);vm.runInContext(hooks,c);c.DiagnosticsTraceHooks.attach('job');return {c,events,port};
}
test('fragmentos correlacionados reconstroem campos sintéticos longos sem truncar',()=>{
 const {c,events}=fixture();const text='α😀fala '.repeat(2200),other='contexto '.repeat(1000);
 c.DiagnosticsTraceHooks.emit('job','decision.state',{kind:'decision-request',text,text2:other});
 const parent=events[0],fragments=events.slice(1);assert.equal(parent.availability,'redacted');assert.ok(parent.refs.delivery);
 for(const [key,expected] of [['text',text],['text2',other]]){
  const rows=fragments.filter(e=>e.data.status===key).sort((a,b)=>a.data.sequence-b.data.sequence);
  assert.equal(rows.map(x=>x.data.text).join(''),expected);assert.equal(rows.length,rows[0].data.count);
  assert.ok(rows.every(x=>x.refs.delivery===parent.refs.delivery&&x.causedBy[0].eventId==='a'.repeat(32)+':1'));
 }
});
test('credencial depois do limite e em fronteira não é copiada em fragmentos',()=>{
 const {c,events}=fixture(),secret='api_key=SECRET_SINTETICO';const text='x'.repeat(7000)+secret+'y'.repeat(5000);
 c.DiagnosticsTraceHooks.emit('job','decision.state',{kind:'decision-request',text});
 assert.equal(events.some(e=>e.type==='text.fragment'),false);assert.equal(JSON.stringify(events).includes(secret),false);
});
test('modo degradado não emite fragmentos com texto',()=>{
 const {c,events,port}=fixture();port.metadataOnly=true;
 c.DiagnosticsTraceHooks.emit('job','decision.state',{kind:'decision-request',text:'sintético '.repeat(1000)});
 assert.equal(events.length,1);assert.equal(events[0].availability,'unavailable');assert.equal(events[0].data.text,undefined);
});
test('Decision observa corpos HTTP sintéticos originais e preserva parser, rejeição e cancelamento',async()=>{
 const source=fs.readFileSync(require.resolve('../offscreen.js'),'utf8');const code=source.slice(source.indexOf('const DECISION_MODELS='),source.indexOf('function distributedTransport('));
 const events=[],requests=[];let mode='success';
 const success=' { "answers" : { "selection" : { "type" : "choice", "choice" : "r01" } } } ';
 const error=' { "error" : "resposta sintetica indisponivel" } ';
 const context={AbortSignal,performance,JSON,Object,Number,Set,Error,Math,LiveConfig:{redactSecrets:v=>String(v)},FalaDiagnostics:{event(){}},
  DiagnosticsTraceHooks:{active:()=>true,emit:(_job,type,data,opts)=>events.push({type,data:structuredClone(data),refs:structuredClone(opts.refs)})},
  fetch:async(_url,options)=>{requests.push(options.body);return mode==='success'?new Response(success,{status:200}):new Response(error,{status:503})}};
 context.globalThis=context;vm.runInNewContext(code+'\nglobalThis.runDecision=decideSttBlock;',context);
 const d={controller:new AbortController(),payload:{jobId:'synthetic',apiKeys:['dummy']}};
 const result=await context.runDecision(d,{sequence:1,positionMs:1,candidates:['texto'],context:'contexto'},1);
 assert.equal(result.reason,'R01');await new Promise(r=>setTimeout(r,30));
 assert.ok(events.some(e=>e.data.kind==='decision-request-wire'&&e.data.text===requests[0]));
 assert.ok(events.some(e=>e.data.kind==='decision-response-wire'&&e.data.text===success&&e.data.code===200));
 events.length=0;mode='error';const fallback=await context.runDecision(d,{sequence:1,positionMs:1,candidates:['texto'],context:''},1);
 assert.equal(fallback.arbiter,'local');await new Promise(r=>setTimeout(r,30));
 assert.ok(events.some(e=>e.data.kind==='decision-response-wire'&&e.data.text===error&&e.data.code===503));
});
test('rejeição e retranscrição sintéticas mantêm rodadas, candidato e seleção',async()=>{
 const source=fs.readFileSync(require.resolve('../offscreen.js'),'utf8');const code=source.slice(source.indexOf('const DECISION_MODELS='),source.indexOf('function distributedTransport('));
 const events=[];let calls=0;const context={AbortSignal,performance,JSON,Object,Number,Set,Error,Math,
  LiveConfig:{redactSecrets:v=>String(v)},FalaDiagnostics:{event(){}},DiagnosticsTraceHooks:{active:()=>true,emit:(_job,type,data,opts)=>events.push({type,data:structuredClone(data),refs:structuredClone(opts.refs)})},
  fetch:async()=>new Response(JSON.stringify({answers:{selection:{type:'choice',choice:++calls===1?'r01':'a'}}}),{status:200}),
  runBlockReplay:async()=>({text:'candidato novo',incomplete:false})};
 context.globalThis=context;vm.runInNewContext(code+'\nglobalThis.review=reviewSttBlock;',context);
 const d={controller:new AbortController(),payload:{jobId:'synthetic',apiKeys:['dummy']},recovery:{packets:async()=>[{jobId:'synthetic',sequence:2,pcm:new Uint8Array(2),packetSequence:1}]}};
 const result=await context.review(d,{sequence:2,positionMs:10,bytes:2,candidates:['original'],context:'contexto'});
 assert.equal(result.text,'candidato novo');await new Promise(r=>setTimeout(r,30));
 const trigger=events.find(e=>e.data.kind==='retranscription-trigger'),candidate=events.find(e=>e.data.kind==='retranscription-candidate');
 assert.equal(trigger.data.reason,'R01');assert.equal(candidate.data.text,'candidato novo');
 assert.ok(events.some(e=>e.data.kind==='decision-outcome'&&e.data.status==='reject'&&e.refs.attempt===1001));
 assert.ok(events.some(e=>e.data.kind==='decision-outcome'&&e.data.status==='accept'&&e.refs.attempt===2001));
});
