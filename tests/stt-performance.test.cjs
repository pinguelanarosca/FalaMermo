'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Pcm16Resampler}=require('../dictation-runtime.js');
const {CaptureVad}=require('../stt-vad-client.js');
function render(input,rate,step){
 const r=new Pcm16Resampler(rate),out=[];
 for(let i=0;i<input.length;i+=step)out.push(Buffer.from(r.convert(input.subarray(i,i+step))));
 out.push(Buffer.from(r.finish()));assert.equal(r.finish().length,0);
 return Buffer.concat(out);
}
for(const rate of [44100,48000,96000])test('FIR: fase, amostras e rejeição de aliases a '+rate,()=>{
 const tone=frequency=>Float32Array.from({length:rate/2},(_,i)=>.5*Math.sin(i*2*Math.PI*frequency/rate));
 const pcm=render(tone(1000),rate,137);
 assert.deepEqual(pcm,render(tone(1000),rate,rate));
 assert.equal(pcm.length,16000);
 const spectral=(buffer,hz)=>{
  let re=0,im=0;
  for(let i=160;i<7840;i++){
   const sample=buffer.readInt16LE(i*2)/32768,phase=2*Math.PI*hz*i/16000;
   re+=sample*Math.cos(phase);im+=sample*Math.sin(phase);
  }
  return Math.hypot(re,im)*2/7680;
 };
 assert.ok(spectral(pcm,1000)>.49);
 assert.ok(spectral(render(tone(6500),rate,137),6500)>.49);
 for(const frequency of [9000,12000,15000,17000,21000]){
  const alias=Math.abs(frequency-Math.round(frequency/16000)*16000);
  const amplitude=spectral(render(tone(frequency),rate,137),alias);
  assert.ok(amplitude<.0005,frequency+' Hz: '+amplitude);
 }
});
test('drenagem sem PCM é idempotente e não envia padding ao consumidor',async()=>{
 const analyzed=[],consumed=[];
 const vad=new CaptureVad({analyze:async item=>{analyzed.push([item.pcm.length,item.final]);return {ok:true,seq:item.seq,base:false,weak:false};},consume:pcm=>consumed.push(pcm.length)});
 await vad.prepare({ok:true});
 vad.push(new Uint8Array(1600));
 const done=vad.finalize();
 assert.equal(vad.finalize(),done);
 await done;
 assert.deepEqual(analyzed,[[1600,false],[0,true]]);
 assert.deepEqual(consumed,[1600]);
 await vad.cancel();
});
test('candidatos unilaterais recebem retenção volátil limitada sem mudar a decisão',async()=>{
 const decisions=[];
 const vad=new CaptureVad({analyze:async item=>({ok:true,seq:item.seq,base:false,weak:false,evidence:{tenMaxProbability:.84}}),
 consume:(pcm,decision)=>decisions.push(decision.base)});
 await vad.prepare({ok:true});
 for(let i=0;i<15;i++){vad.push(new Uint8Array(3200));await vad.barrier(()=>{});}
 assert.ok(decisions.every(decision=>!decision));
 assert.equal(vad.metrics.candidateBytes,25600);
 assert.equal(vad.metrics.discardedCandidateBytes,22400);
 await vad.cancel();
 assert.equal(vad.metrics.candidateBytes,0);
 assert.equal(vad.metrics.discardedCandidateBytes,48000);
});
test('duas chaves do mesmo grupo compartilham reservas estimadas',async()=>{
 const schedulerModule=require('../stt-scheduler.js'),scheduler=schedulerModule.create();
 const [one,two]=['fixture-alpha','fixture-beta'].map(key=>'acct-'+require('node:crypto').createHash('sha256').update(key).digest('hex'));
 const config={capacityGroups:{[one]:'grupo-a',[two]:'grupo-a'},groupLimits:{'grupo-a':500}};
 const models=[require('../live-config.js').DEFAULTS.sttModelId],open=async()=>({});
 const first=await scheduler.admit({jobId:'group-1',keys:['fixture-alpha'],models,config,open});
 await assert.rejects(scheduler.admit({jobId:'group-2',keys:['fixture-beta'],models,config,open}));
 scheduler.release(first);
 const next=await scheduler.admit({jobId:'group-3',keys:['fixture-beta'],models,config,open});
 scheduler.release(next);
});
test('supervisão admite suspensão breve e encerra falta prolongada sem contar áudio ausente',async()=>{
 const {watchCapture}=require('../dictation-runtime.js');
 let time=0,check;
 const previous=globalThis.setInterval,clear=globalThis.clearInterval;
 globalThis.setInterval=fn=>{check=fn;return 1;};globalThis.clearInterval=()=>{};
 const track=new EventTarget();track.muted=false;
 const context=new EventTarget();context.state='running';
 const capture={context,stream:{getTracks:()=>[track]},physicalFrames:2400,lastPhysicalAt:0};
 const errors=[];
 let stop;
 try{stop=watchCapture(capture,{now:()=>time,onFailure:error=>errors.push(error)});}
 finally{globalThis.setInterval=previous;globalThis.clearInterval=clear;}
 for(const elapsed of [100,1000]){
  track.muted=true;track.dispatchEvent(new Event('mute'));
  time+=elapsed;context.state='running';track.muted=false;
  capture.lastPhysicalAt=time;track.dispatchEvent(new Event('unmute'));await Promise.resolve();
  assert.equal(capture.captureGapMs,elapsed);
  assert.equal(errors.length,0);
 }
 context.state='suspended';time+=10000;check();await Promise.resolve();
 assert.equal(errors[0].stopReason,'capture-stalled');
 assert.equal(capture.physicalFrames,2400);stop();
});
