class GeminiMicCapture extends AudioWorkletProcessor{
 constructor(){super();this.packetSamples=Math.max(1024,Math.round(sampleRate/10));this.startupSamples=Math.ceil(this.packetSamples/2);this.buffer=new Float32Array(this.startupSamples);this.used=0;this.gapStart=null;this.port.onmessage=event=>{if(event.data?.type==='trace-clock'){this.traceClock=event.data.enabled!==false;return;}if(event.data?.type==='capture-pause'){
 this.paused=event.data.paused===true;
 this.reportGap();
 this.port.postMessage({type:'capture-paused',paused:this.paused,id:event.data.id});
 return;
}if(event.data?.type!=='flush')return;this.reportGap();if(this.used){const tail=this.buffer.slice(0,this.used);this.traceFrame(tail.length,true);this.port.postMessage(event.data.vadFinal?{type:'vad-final-pcm',pcm:tail.buffer}:tail.buffer,[tail.buffer]);this.used=0;}this.port.postMessage({type:'flushed',flushId:event.data.flushId});};}
 traceFrame(samples,final){
  if(!this.traceClock)return;
  try{this.port.postMessage({type:'trace-frame',sequence:this.traceSequence=(this.traceSequence||0)+1,samples,frame:typeof currentFrame==='number'?currentFrame:undefined,final});}
  catch{/* The observation must never interrupt PCM. */}
 }
 reportGap(){if(this.gapStart===null||typeof currentFrame!=='number')return;const missingInputFrames=currentFrame-this.gapStart;this.gapStart=null;if(missingInputFrames>0)this.port.postMessage({type:'capture-gap',missingInputFrames});}
 process(inputs){if(this.paused)return true;const channels=inputs[0];if(!channels?.[0]?.length){if(this.gapStart===null&&typeof currentFrame==='number')this.gapStart=currentFrame;return true;}this.reportGap();let input=channels[0];if(channels.length>1){input=new Float32Array(Math.max(...channels.map(channel=>channel.length)));for(let i=0;i<input.length;i++){let sum=0,count=0;for(const channel of channels)if(i<channel.length){sum+=channel[i];count++;}input[i]=count?sum/count:0;}}if(!input?.length)return true;let offset=0;while(offset<input.length){const size=Math.min(input.length-offset,this.buffer.length-this.used);this.buffer.set(input.subarray(offset,offset+size),this.used);this.used+=size;offset+=size;if(this.used===this.buffer.length){const chunk=this.buffer;this.traceFrame(chunk.length,false);this.port.postMessage(chunk.buffer,[chunk.buffer]);this.buffer=new Float32Array(this.startupSamples?this.packetSamples-this.startupSamples:this.packetSamples);this.startupSamples=0;this.used=0;}}return true;}
}
registerProcessor('gemini-mic-capture',GeminiMicCapture);
