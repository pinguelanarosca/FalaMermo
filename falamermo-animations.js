/* FalaMermo Glass — animated backgrounds, no external dependencies.
 * mount(canvas,{type,active,level,variant,orientation}); setState({...}); destroy().
 * level is a normalized [0,1] amplitude provided by the EXISTING audio pipeline. */
(function (global) {
  'use strict';
  const TAU = Math.PI*2, clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,Number.isFinite(+v)?+v:0));
  const mix=(a,b,t)=>a+(b-a)*t, smooth=x=>{x=clamp(x);return x*x*(3-2*x)}, fract=x=>x-Math.floor(x);
  const rgb={stt:[32,223,133],tts:[38,140,230],lens:[245,140,38],interpret:[173,80,230],translate:[25,212,229]};
  const aliases={ditado:'stt',narracao:'tts','narração':'tts',interprete:'interpret','intérprete':'interpret',tradutor:'translate'};
  const kind=x=>x==='ambient'||Object.hasOwn(rgb,x)?x:(aliases[x]||'stt');
  const rgba=(c,a)=>`rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;
  const cyan=[89,255,222], blue=[51,153,255], teal=[39,243,199], violet=[218,151,255], orange=[255,187,88];
  const entries=new Set();
  let raf=0, timer=0, timerDue=Infinity;
  const mq=global.matchMedia?.('(prefers-reduced-motion: reduce)');
  const noise=n=>fract(Math.sin(n*127.1+311.7)*43758.5453);
  const envelope=u=>Math.pow(Math.max(0,Math.sin(Math.PI*clamp(u))),0.68);
  function fadeGradient(c,w,color,alpha=1,bright=color){const g=c.createLinearGradient(0,0,w,0);g.addColorStop(0,rgba(color,0));g.addColorStop(.12,rgba(color,alpha*.65));g.addColorStop(.48,rgba(bright,alpha));g.addColorStop(.86,rgba(color,alpha*.72));g.addColorStop(1,rgba(color,0));return g;}
  function path(c,w,fn,n=100){c.beginPath();for(let i=0;i<=n;i++){let u=i/n;const y=fn(u),x=u*w;i?c.lineTo(x,y):c.moveTo(x,y);}}
  function stroke(c,w,fn,color,alpha,width=1,glow=0,bright=color){path(c,w,fn);c.strokeStyle=fadeGradient(c,w,color,alpha,bright);c.lineWidth=width;c.shadowColor=rgba(bright,.7);c.shadowBlur=glow;c.stroke();c.shadowBlur=0;}
  function dot(c,x,y,r,color,alpha,halo=0){if(alpha<=.005||r<=0)return;c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=rgba(color,alpha);c.shadowColor=rgba(color,alpha);c.shadowBlur=halo;c.fill();c.shadowBlur=0;}
  function ribbon(c,w,h,fn,thick,color,alpha,highlight){const n=90;c.beginPath();for(let i=0;i<=n;i++){let u=i/n;let y=fn(u)-thick(u);i?c.lineTo(u*w,y):c.moveTo(u*w,y)}for(let i=n;i>=0;i--){let u=i/n;c.lineTo(u*w,fn(u)+thick(u))}c.closePath();const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,rgba(color,.03*alpha));g.addColorStop(.30,rgba(color,.35*alpha));g.addColorStop(.52,rgba(highlight,.72*alpha));g.addColorStop(.80,rgba(color,.17*alpha));g.addColorStop(1,rgba(color,0));c.fillStyle=g;c.fill();stroke(c,w,u=>fn(u)-thick(u),color,.49*alpha,.75,0,highlight);stroke(c,w,u=>fn(u)+thick(u),color,.36*alpha,.65,0,highlight);}
  function drawTravelingSTT(c,w,h,t,a,level,trace){
    const mid=h*.5, color=rgb.stt;
    const waveform=(u,lane)=>{
      const v=trace[Math.round(u*100)]??level;
      const phase=TAU*(4.2*u-t*.72);
      return mid+envelope(u)*h*(Math.sin(phase+lane*.10)*(.13+.23*v)
        +Math.sin(phase*.5+.55)*(.058+.045*v)+lane*.014);
    };
    // O sinal atravessa a superfície ao longo do eixo. A seção de cada filamento é fixa.
    ribbon(c,w,h,u=>waveform(u,0),u=>h*.082*envelope(u),color,a*.56,teal);
    for(let lane=-6;lane<=6;lane++){
      stroke(c,w,u=>waveform(u,lane),color,a*(.25-.014*Math.abs(lane)),.56,0,cyan);
    }
    stroke(c,w,u=>waveform(u,0),teal,a*.68,.95,2,cyan);
  }
  function travelTrace(e,now,value){
    const horizon=780;
    e.trace.push({at:now,value});
    while(e.trace.length>1&&e.trace[1].at<now-horizon)e.trace.shift();
    const result=[];
    let i=e.trace.length-1;
    for(let n=0;n<=100;n++){
      const at=now-n*horizon/100;
      while(i>0&&e.trace[i-1].at>at)i--;
      const next=e.trace[i],prev=e.trace[i-1];
      result.push(prev?mix(prev.value,next.value,clamp((at-prev.at)/(next.at-prev.at))):next.value);
    }
    return result;
  }
  function drawSTT(c,w,h,t,a,level,history,_vertical,compact){
    const m=h*.5, col=rgb.stt;
    const amp=h*(compact?.16+.26*level-.075*Math.expm1(-9*level):.16+.24*level);
    const wave=(u,k)=>{const i=Math.min(139,Math.round(u*139)),v=history[i]??level;const e=envelope(u);return m+e*(Math.sin(u*TAU*2.9-t*1.7+k*.16)*amp*(.84+.13*v)+Math.sin(u*TAU*5.2+t*.64+k*.13)*h*(.015+.035*v)+k*h*(compact?.018:.009)*Math.sin(u*TAU*1.4-t*.5));};
    if(compact)ribbon(c,w,h,u=>mix(m,wave(u,0),.58),u=>h*(.128+.23*level)*envelope(u),col,a*.48,cyan);
    for(let j=-10;j<=10;j++)stroke(c,w,u=>wave(u,j),col,a*(.16+.24*(1-Math.abs(j)/11)),.55,0,cyan);
    stroke(c,w,u=>wave(u,0),col,a*(compact?.66:.94),compact?.95:1.4,compact?2:5,cyan);
    stroke(c,w,u=>m+envelope(u)*Math.sin(u*TAU*3.3+t*.94)*amp*.72,teal,a*.48,.8,2,cyan);
    for(let i=0;i<19;i++){const u=.10+fract(noise(i+5)+t*.013*(i%3+1))*.80;const e=envelope(u);dot(c,u*w,wave(u,(i%9)-4)+Math.sin(i*3.4+t)*h*.09,.6+noise(i+7)*.9,cyan,a*e*(.14+.42*noise(i+3)),2);}
  }
  function drawTTS(c,w,h,t,a,level,_history,_vertical,compact){
    const col=rgb.tts, amp=h*((compact?.115:.103)+.225*level), mid=h*.5;
    for(let k=0;k<4;k++){
      const f=u=>mid+envelope(u)*(Math.sin(u*TAU*(1.38+k*.14)-t*(.86+k*.13)+k*1.62)*amp*(.86+k*.09)+Math.sin(u*TAU*2.25+t*.4+k)*amp*.20+(compact?(k-1.5)*h*(.054+.16*level):0));
      const thick=u=>h*((compact?.056:.029)+.067*level+.012*k)*envelope(u)*(.70+.30*Math.sin(u*TAU+t*.5+k));
      ribbon(c,w,h,f,thick,col,a*((compact?.81:.68)+k*.075),[66,207,255]);
      for(let j=1;j<=6;j++)stroke(c,w,u=>f(u)+thick(u)*(j/3-1),blue,a*.11,.48,0,[99,224,255]);
      if(k===2)stroke(c,w,f,blue,a*(compact?.50:.70),compact?.9:1.2,compact?2:4,[125,233,255]);
    }
  }
  function drawLens(c,w,h,t,a,level,_history,vertical,compact){
    const col=rgb.lens, m=h*.5, n=Math.max(26,Math.min(75,Math.floor(w/5.5))), rows=compact?7:h<35?5:8;
    const focus=.66+.75*level;
    if(compact){
      const glow=c.createLinearGradient(0,0,0,h);
      glow.addColorStop(0,rgba(col,0));
      glow.addColorStop(.25,rgba(orange,a*(.20+.22*level)));
      glow.addColorStop(.5,rgba(col,a*.09));
      glow.addColorStop(.75,rgba(orange,a*(.20+.22*level)));
      glow.addColorStop(1,rgba(col,0));
      // A projeção óptica ocupa uma área, com bordas suaves e pontos legíveis.
      c.fillStyle=glow;c.beginPath();
      c.ellipse(w*.5,m,w*.46,h*(.32+.14*level),0,0,TAU);c.fill();
    }
    // Optical point lattice, not a voice waveform: curved depth projection and a scanning beam.
    for(let i=0;i<=n;i++){const u=i/n,e=envelope(u),x=u*w;const spread=h*focus*((compact?.24:.20)+.13*(.5+.5*Math.cos((u-.5)*TAU*2)));for(let j=-rows;j<=rows;j++){const v=j/rows;const y=m+v*spread+Math.sin(u*TAU*2.2+t*.7)*h*.015;const p=.5+.5*Math.cos(u*TAU*3.2-t*2+v*2);dot(c,x,y,Math.min(1.05,.42+w/1300),orange,a*e*(.19+.58*p)*(1-Math.abs(v)*.58));}}
    const bx=w*(.20+.60*(.5+.5*Math.sin(t*.9))), beam=c.createLinearGradient(bx-w*.12,0,bx+w*.12,0);beam.addColorStop(0,rgba(col,0));beam.addColorStop(.50,rgba(col,a*(.13+.17*level)));beam.addColorStop(1,rgba(col,0));c.fillStyle=beam;c.fillRect(bx-w*.12,h*.19,w*.24,h*.62);
    // Four focus brackets with free space at each corner.
    const rw=Math.min(w*.36,h*(vertical?1.6:1.04))*focus,rh=h*.62*focus,x0=w*.5-rw/2,x1=w*.5+rw/2,y0=m-rh/2,y1=m+rh/2,l=Math.min(rw*.20,rh*.22);
    c.strokeStyle=rgba(orange,a*(.55+.18*Math.sin(t*1.5)));c.lineWidth=Math.min(1.7,h*.045);c.lineCap='round';c.lineJoin='round';c.shadowColor=rgba(col,.8);c.shadowBlur=4;c.beginPath();for(const [x,y,sx,sy] of [[x0,y0,1,1],[x1,y0,-1,1],[x0,y1,1,-1],[x1,y1,-1,-1]]){c.moveTo(x+sx*l,y);c.lineTo(x,y);c.lineTo(x,y+sy*l)}c.stroke();c.shadowBlur=0;
  }
  function drawInterpret(c,w,h,t,a,level,_history,_vertical,compact){
    const col=rgb.interpret,m=h*.5,amp=h*((compact?.13:.14)+.24*level),fs=[];
    for(let k=0;k<4;k++){const f=u=>m+envelope(u)*(Math.sin(u*TAU*(1.55+k*.13)+(k%2?1:-1)*t*.78+k*1.58)*amp*(.8+k*.11)+(compact?Math.cos(u*TAU+t*.35+k*1.4)*h*.095:0));fs.push(f);ribbon(c,w,h,f,u=>h*((compact?.081:.036)+.036*level)*envelope(u),col,a*(compact?.66:.48),violet);for(let j=-3;j<=3;j++)stroke(c,w,u=>f(u)+j*h*(compact?.022:.012)*envelope(u),col,a*.16,.5,0,violet);stroke(c,w,f,col,a*(compact?.50:.65),1,compact?2:3,violet);}
    // Luminous nodes at actual intersections, not random equalizer dots.
    for(let k=0;k<3;k++){let last=fs[k](.08)-fs[k+1](.08);for(let i=9;i<=92;i++){const u=i/100,d=fs[k](u)-fs[k+1](u);if(d*last<0){const p=u-.01*Math.abs(d)/(Math.abs(d)+Math.abs(last));dot(c,p*w,fs[k](p),Math.min(2.5,h*.023),violet,a*.9,7)}last=d;}}
  }
  const eastern=Array.from('語文字日光月風音夢星空心水海山言詩文道');
  const latin=Array.from('ABCDEFGHIJKLMNPRSTUVXYZ');
  function drawTranslate(c,w,h,t,a,level,_history,vertical,compact){
    const m=h*.5,amp=h*((compact?.13:.14)+.24*level);
    for(let side=0;side<2;side++){const start=side?.50:0,span=.50,col=side?rgb.translate:blue;c.save();c.translate(start*w,0);const ww=w*span;
      for(let k=0;k<3;k++){const f=u=>m+envelope(u)*(Math.sin(u*TAU*(1.1+k*.18)+(side?1:-1)*t*.85+k*1.9)*amp*(.8+k*.16)+(compact?(k-1)*h*.088:0));ribbon(c,ww,h,f,u=>h*((compact?.066:.028)+.014*k+.033*level)*envelope(u),col,a*.68,side?cyan:[94,215,255]);for(let j=-4;j<=4;j++)stroke(c,ww,u=>f(u)+j*h*(compact?.017:.008)*envelope(u),col,a*.16,.5,0,cyan);stroke(c,ww,f,col,a*(compact?.50:.61),1,compact?2:3,cyan);}
      c.restore();
    }
    // Scattered ideographs arrive from the left. They shrink and vanish at the midpoint.
    // Matching Latin glyphs emerge after a short invisible conversion interval, then drift out.
    const num=Math.round(clamp(w/19,9,19));
    c.textAlign='center';c.textBaseline='middle';
    for(let i=0;i<num;i++){
      const p=fract(t*.066*(.72+noise(i+43)*.72)+i/num+noise(i+17)*.21);
      const lane=(noise(i+12)-.5)*h*((compact?.57:.50)+.24*level), wave=Math.sin(t*.8+i*2.9)*h*.055;
      let u,y,size,opacity,ch,color;
      if(p<.48){const q=p/.48;u=mix(.055,.495,q);size=mix(1,.05,smooth(q));opacity=smooth(q/.14)*Math.pow(1-q,.65);y=m+(lane+wave)*(1-smooth(q)*.85);ch=eastern[(i*3+Math.floor(t*.066*(.72+noise(i+43)*.72)+i/num+noise(i+17)*.21))%eastern.length];color=[119,215,255];}
      else if(p>.54){const q=(p-.54)/.46;u=mix(.505,.945,q);size=mix(.05,.95,smooth(q));opacity=smooth(q/.25)*smooth((1-q)/.26);y=m+(lane+wave)*(.12+.88*smooth(q));ch=latin[(i*7+Math.floor(t*.066*(.72+noise(i+43)*.72)+i/num+noise(i+17)*.21))%latin.length];color=[145,255,224];}
      else continue;
      const px=Math.min(21,h*(compact?.38:.32))*(0.72+noise(i+8)*.4)*size;if(px<2||opacity<.015)continue;c.font=`400 ${px}px system-ui, "Noto Sans CJK JP", sans-serif`;c.fillStyle=rgba(color,a*opacity*.65);c.shadowColor=rgba(color,.45);c.shadowBlur=2;if(vertical){c.save();c.translate(u*w,y);c.rotate(-Math.PI/2);c.fillText(ch,0,0);c.restore();}
      else c.fillText(ch,u*w,y);
      c.shadowBlur=0;
    }
  }
  function drawAmbient(c,w,h,t,a,_level,_history,vertical){
    const palette=[rgb.stt,rgb.tts,rgb.lens,rgb.interpret,rgb.translate];
    const gradient=c.createLinearGradient(0,0,w,0);
    gradient.addColorStop(0,rgba(palette[0],0));
    palette.forEach((color,index)=>gradient.addColorStop(.09+index*.205,rgba(color,a*.72)));
    gradient.addColorStop(1,rgba(palette.at(-1),0));
    // Filamentos e fitas cruzadas, com a malha focal e caracteres entre as camadas.
    const wave=(u,k)=>h*(.5+envelope(u)*(.17*Math.sin(TAU*(3*u-k*.068)-t)
      +.10*Math.sin(TAU*(5*u+k*.054)+t*.84)+k*.019));
    ribbon(c,w,h,u=>wave(u,0),u=>h*.08*envelope(u),rgb.tts,a*.38,teal);
    for(let k=-5;k<=5;k++){
      path(c,w,u=>wave(u,k));c.strokeStyle=gradient;c.lineWidth=k===0?.95:.55;c.stroke();
    }
    for(let index=1;index<27;index++){
      const u=index/27,v=Math.sin(u*TAU*3-t);
      dot(c,u*w,h*(.5+v*.23),.72,orange,a*envelope(u)*.68);
      if(index%4===0)dot(c,u*w,wave(u,1),.95,violet,a*.64);
    }
    c.textAlign='center';c.textBaseline='middle';c.font=Math.min(10,h*.25)+'px system-ui';
    for(let i=0;i<4;i++){
      const u=.16+i*.22+.04*Math.sin(t*.6+i);
      c.save();c.translate(u*w,wave(u,i-2));if(vertical)c.rotate(-Math.PI/2);
      c.fillStyle=rgba(cyan,a*.37);c.fillText(i<2?eastern[i]:latin[i],0,0);c.restore();
    }
  }
  const renderers={ambient:drawAmbient,stt:drawSTT,tts:drawTTS,lens:drawLens,interpret:drawInterpret,translate:drawTranslate};
  function draw(e,now){
    const canvas=e.canvas, W=canvas.clientWidth,H=canvas.clientHeight;
    if(W<2||H<2){e.last=undefined;return;}
    const dpr=Math.min(global.devicePixelRatio||1,2);
    const pw=Math.round(W*dpr),ph=Math.round(H*dpr);
    if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
    const c=e.ctx,dt=mq?.matches||e.last===undefined?0:clamp((now-e.last)/1000,0,.15);
    const active=e.active, voice=e.type==='stt'||e.type==='tts';
    e.last=now;
    // Ganho só para desenho. Preserva contraste nas sílabas baixas e reserva espaço para os picos.
    const gain=e.type==='stt'?67:160;
    const target=Math.asinh(gain*Math.max(0,e.level-.0015))/Math.asinh(gain);
    const response=target>e.energy?.026:.098;
    e.energy=mq?.matches?target:mix(e.energy,target,1-Math.exp(-dt/response));
    const traveling=e.type==='stt'&&(e.variant==='collapsed'||e.orientation==='vertical');
    const speed=e.type==='ambient'?.22:active?(traveling?.68:voice?.27+.90*e.energy:1.28+.36*e.energy):.13;
    e.speed=mq?.matches?speed:mix(e.speed,speed,1-Math.exp(-dt/.20));
    e.time+=dt*e.speed;
    const trace=mq?.matches||(!e.layers.stt&&!traveling)?[]:travelTrace(e,now,e.type==='stt'?e.energy:0);
    if(e.type==='stt'&&dt>0){e.history.shift();e.history.push(e.energy);}
    c.setTransform(pw/W,0,0,ph/H,0,0);c.clearRect(0,0,W,H);c.save();
    const vertical=e.orientation==='vertical';
    if(vertical){c.translate(W,0);c.rotate(Math.PI/2);}
    const outerW=vertical?H:W,outerH=vertical?W:H;
    const mx=Math.min(outerW*.12,Math.max(5,outerW*.035)),my=Math.min(outerH*.14,Math.max(2,outerH*.065));
    const w=outerW-2*mx,h=outerH-2*my;
    if(w>3&&h>3){
      c.translate(mx,my);c.beginPath();c.rect(0,0,w,h);c.clip();
      const compact=e.variant==='collapsed'||vertical;
      const opacity=e.variant==='collapsed'?.56:vertical?.67:.72;
      for(const type of Object.keys(e.layers)){
        const target=type===e.type?1:0;
        const weight=mq?.matches?target:mix(e.layers[type],target,1-Math.exp(-dt/.155));
        if(weight<.004&&target===0){delete e.layers[type];continue;}
        e.layers[type]=weight;
        const alpha=(type==='ambient'?.61:type===e.type&&!active?.47:.74+.24*e.energy)*opacity*e.opacity*weight;
        const travel=type==='stt'&&compact;
        const split=!travel&&(type==='stt'||type==='tts'||type==='interpret');
        const sections=split?Math.ceil(clamp(w/(4.5*h),1,vertical?4:3)):1;
        for(let i=0;i<sections;i++){
          c.save();c.translate(w*i/sections,0);
          const render=travel?drawTravelingSTT:renderers[type];
          render(c,w/sections,h,e.time+i*1.4,alpha,e.energy,travel?trace:e.history,vertical,compact);
          c.restore();
        }
      }
    }
    c.restore();
  }
  const interval=e=>1000/(e.active?30:e.type==='ambient'?22:15);
  function clearTimer(){
    if(timer){global.clearTimeout(timer);timer=0;}
    timerDue=Infinity;
  }
  function tick(now){
    raf=0;
    if(document.hidden)return;
    for(const e of entries)if(e.visible&&(e.dirty||(!mq?.matches&&(e.last===undefined||now-e.last+.5>=interval(e))))){
      e.dirty=false;
      draw(e,now);
    }
    schedule();
  }
  function schedule(){
    const now=performance.now();
    let due=Infinity;
    if(!document.hidden)for(const e of entries)if(e.visible){
      if(e.dirty){due=now;break;}
      if(!mq?.matches)due=Math.min(due,e.last===undefined?now:e.last+interval(e));
    }
    if(!Number.isFinite(due)){
      clearTimer();
      if(raf){global.cancelAnimationFrame(raf);raf=0;}
      return;
    }
    if(raf)return;
    if(due<=now+4){
      clearTimer();
      raf=global.requestAnimationFrame(tick);
    }else if(due<timerDue-1){
      clearTimer();
      timerDue=due;
      timer=global.setTimeout(()=>{timer=0;timerDue=Infinity;raf=global.requestAnimationFrame(tick);},due-now);
    }
  }
  function invalidate(e){e.dirty=true;schedule();}
  function mount(canvas,opts={}){
    if(!canvas||typeof canvas.getContext!=='function')throw new TypeError('Expected a canvas');
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas 2D unavailable');
    const e={canvas,ctx,type:kind(opts.type),active:!!opts.active,level:clamp(opts.level??0),variant:opts.variant||'expanded',
      orientation:opts.orientation||'horizontal',opacity:clamp(opts.opacity??1),time:1.25,speed:.13,energy:0,trace:[],layers:{[kind(opts.type)]:1},history:Array(140).fill(0),visible:true,dirty:true};
    entries.add(e);canvas.setAttribute('aria-hidden','true');canvas.style.pointerEvents='none';
    const ro=typeof ResizeObserver==='function'?new ResizeObserver(()=>invalidate(e)):null;ro?.observe(canvas);
    const io=typeof IntersectionObserver==='function'?new IntersectionObserver(([v])=>{
      e.visible=v.isIntersecting;e.last=undefined;invalidate(e);
    }):null;io?.observe(canvas);
    let destroyed=false;
    schedule();
    return {
      setState(next={}){
        if(destroyed)return;
        if('level'in next){
          const level=clamp(next.level);
          if(e.level!==level && mq?.matches)invalidate(e);
          e.level=level;
        }
        const visual={type:'type'in next?kind(next.type):e.type,active:'active'in next?!!next.active:e.active,
          variant:next.variant??e.variant,orientation:next.orientation??e.orientation,opacity:'opacity'in next?clamp(next.opacity):e.opacity};
        if(Object.keys(visual).some(key=>e[key]!==visual[key])){
          if(e.type!==visual.type){
            if(e.variant!=='hud'){e.layers={};e.history.fill(0);e.trace=[];e.energy=0;}
            e.layers[visual.type]??=e.variant==='hud'?0:1;
          }
          Object.assign(e,visual);
          invalidate(e);
        }
      },
      destroy(){
        if(destroyed)return;
        destroyed=true;ro?.disconnect();io?.disconnect();entries.delete(e);
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
        schedule();
      },
      draw(){if(!destroyed)invalidate(e);}
    };
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)for(const e of entries){e.last=undefined;e.dirty=true;}
    schedule();
  });
  mq?.addEventListener?.('change',()=>{for(const e of entries){e.last=undefined;e.dirty=true;}schedule();});
  global.FalaMermoAnimations=Object.freeze({mount,colors:Object.freeze({...rgb})});
})(window);
