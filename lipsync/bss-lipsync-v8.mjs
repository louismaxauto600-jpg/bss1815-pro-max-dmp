// BSS1815: audio-driven mouth retargeting on the ORIGINAL avatar footage.
// No external API, new avatar or extra voice request. HeadAudio (MIT) supplies
// approximate viseme classes; atlas images are extracted from the user's clips.
// HeadAudio source: https://github.com/met4citizen/HeadAudio at fda35c9b21197001787ddebdc877e0cd05ffc52e.
// The English-trained model is approximate for Haitian Creole/French.
import {HeadAudio} from "./headaudio.min.mjs";
import {stableSchedule,timelineFromText,sustainedSilence} from "./bss-visemes.mjs?v=7";
import {customerTimeline} from "./bss-customer-visemes.mjs?v=8";
const root = new URL(".",import.meta.url);
const url = name=>new URL(name,root).href;
// 15 model visemes mapped to nine observed mouth poses from each original clip.
const shapeFor = ["open","mid","wide","openRound","pucker","closed","teeth","teeth","narrow","teeth","mid","narrow","narrow","round","closed"];
let atlasPromise;
async function loadAtlas(){
  if(!atlasPromise) atlasPromise=fetch(url("avatars-v8.json"),{credentials:"same-origin"})
    .then(r=>{if(!r.ok)throw Error("Avatar atlas missing");return r.json()})
    .catch(e=>{atlasPromise=null;throw e});
  return atlasPromise;
}
const image=src=>new Promise((resolve,reject)=>{
  const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=src;
});
export async function analyzeSpeech(buffer,signal){
  if(signal?.aborted)throw Error("Aborted");
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Offline)throw Error("Offline audio unsupported");
  const ctx=new Offline(1,buffer.length,buffer.sampleRate);
  if(!ctx.audioWorklet)throw Error("AudioWorklet unavailable");
  await ctx.audioWorklet.addModule(url("headworklet.min.mjs"));
  const node=new HeadAudio(ctx,{visemeMinMs:0,processorOptions:{visemeEventsEnabled:true}});
  const events=[];
  node.onviseme=e=>{
    if(Number.isFinite(e.t)&&Number.isInteger(e.viseme)&&shapeFor[e.viseme])
      events.push([Math.max(0,e.t),e.viseme]);
  };
  await node.loadModel(url("model-en-mixed.bin"));
  await new Promise(r=>setTimeout(r,100));
  if(signal?.aborted)throw Error("Aborted");
  const src=ctx.createBufferSource();src.buffer=buffer;
  src.connect(node);src.connect(ctx.destination);src.start();
  await ctx.startRendering();
  // AudioWorklet events are posted to the main thread; allow pending events to arrive.
  await new Promise(r=>setTimeout(r,80));
  node.port.close();node.disconnect();
  if(signal?.aborted)throw Error("Aborted");
  events.sort((a,b)=>a[0]-b[0]);
  const samples=buffer.getChannelData(0),rate=buffer.sampleRate,step=1/60;
  // The worklet timestamps the center of the analysis window. Smooth in that
  // timeline instead of imposing a second delayed, stateful crossfade.
  const rmsAt=t=>{
    const start=Math.max(0,Math.floor((t-.012)*rate)),end=Math.min(samples.length,Math.max(start+1,Math.floor((t+.012)*rate)));
    let sq=0;for(let i=start;i<end;i++)sq+=samples[i]*samples[i];
    return Math.sqrt(sq/Math.max(1,end-start));
  };
  const energies=[];
  for(let t=0;t<buffer.duration;t+=step)energies.push(rmsAt(t));
  const sorted=energies.slice().sort((a,b)=>a-b);
  const peak=sorted[Math.floor((sorted.length-1)*.95)]||0;
  const floor=Math.max(.0015,Math.min(.008,peak*.035));
  const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
  const frames=[],poses=[];
  const paused=sustainedSilence(energies,floor,6);
  let left=0;
  for(let n=0;n<energies.length;n++){
    const t=n*step;
    while(left<events.length&&events[left][0]<t-.055)left++;
    const score=new Map();
    let total=0;
    for(let j=left;j<events.length&&events[j][0]<=t+.055;j++){
      const [time,viseme]=events[j],dist=Math.abs(time-t);
      const weight=Math.exp(-0.5*(dist/.021)**2);
      const shape=shapeFor[viseme];
      score.set(shape,(score.get(shape)||0)+weight);
      total+=weight;
    }
    // Quiet consonants can still move; a true pause must close the lips.
    const gate=paused[n]?0:Math.max(.88,smooth((energies[n]-floor)/(floor*1.8)));
    if(!total||gate<=.001){
      const hold=paused[n]?"closed":frames[n-1]||"closed";
      frames.push(hold);poses.push([hold,hold,0]);continue;
    }
    for(const [shape,value] of score)score.set(shape,value/total*gate);
    score.set("closed",(score.get("closed")||0)+1-gate);
    const ranks=[...score.entries()].sort((a,b)=>b[1]-a[1]);
    const [primary,p]=ranks[0], [secondary,q]=ranks[1]||[primary,0];
    // Top two source-mouth images, sampled once on the audio time axis.
    frames.push(primary);poses.push([primary,secondary,q/(p+q||1)]);
  }
  if(!events.length && samples.some(x=>Math.abs(x)>.025))throw Error("Speech viseme analysis empty");
  const stabilized=stableSchedule(frames,paused,4);
  return {...stabilized,events:events.length,mode:"audio-stabilized"};
}
// Align mouth frames with the actual audio output clock where supported,
// compensating device-specific speaker/Bluetooth latency when available.
export function audibleElapsed(context,at,now=performance.now()){
  if(!context)return 0;
  const rendered=context.currentTime;
  let heard=rendered;
  try{
    const stamp=context.getOutputTimestamp?.();
    if(stamp&&stamp.performanceTime>0&&Number.isFinite(stamp.contextTime)){
      const estimate=stamp.contextTime+(now-stamp.performanceTime)/1000;
      if(Number.isFinite(estimate)&&estimate<=rendered+.035&&estimate>=rendered-1)heard=estimate;
      else heard=rendered-Math.min(.25,Math.max(0,context.outputLatency||context.baseLatency||0));
    }else heard=rendered-Math.min(.25,Math.max(0,context.outputLatency||context.baseLatency||0));
  }catch{heard=rendered}
  return Math.max(0,heard-at);
}
let assetKey,assetPromise;
async function loadAvatar(key){
  if(assetKey!==key||!assetPromise){
    assetKey=key;
    const pending=(async()=>{
      const all=await loadAtlas(),data=all[key];
      if(!data?.frames?.length)throw Error("Missing avatar landmarks");
      const [morph,sheet]=await Promise.all([image(url(data.morph.path)),image(url(data.sheet.path))]);
      return {data,morph,sheet};
    })();
    assetPromise=pending;
    pending.catch(()=>{if(assetPromise===pending){assetPromise=null;assetKey=null}});
  }
  return assetPromise;
}
export async function prepareLipSync(video,buffer,signal,{alignment=null,language="ht"}={}){
  const src=video.currentSrc||video.getAttribute("src")||video.querySelector("source")?.getAttribute("src")||"";
  const key=src.includes("Customer-Service-Lipsync")?"Customer-Service":src.includes("Prof-Avatar-Lipsync")?"Prof-Avatar":null;
  if(!key)throw Error("Original avatar not recognized");
  const buildVoice=async()=>{
    // Use the existing fast provider-timed plan for PROF. Customer Service
    // uses coarticulation; fall back to the pre-existing acoustic model for
    // sequences where spelling cannot provide reliable articulation.
    if(key==="Customer-Service"){
      if(language==="ht"&&alignment?.characters?.length){
        const timed=customerTimeline(alignment,buffer,language);
        if(timed)return timed;
      }
      const acoustic=await analyzeSpeech(buffer,signal);
      return customerTimeline(alignment,buffer,language,acoustic)||acoustic;
    }
    if(language==="ht"){
      const timed=timelineFromText(alignment,buffer,language);
      if(timed)return timed;
    }
    const acoustic=await analyzeSpeech(buffer,signal);
    return timelineFromText(alignment,buffer,language,acoustic)||acoustic;
  };
  const [{data,morph,sheet},voice]=await Promise.all([loadAvatar(key),buildVoice()]);
  if(signal?.aborted)throw Error("Aborted");
  const {width,height,columns,count,fps}=data.sheet;
  if(data.frames.length!==(data.motion?count:1)||!Number.isInteger(data.neutral)||data.neutral<0||data.neutral>=count||sheet.width!==columns*width||sheet.height<Math.ceil(count/columns)*height)throw Error("Invalid original footage sheet");
  let canvas,parent,previousPosition,positionChanged=false,resizeObserver,raf=0,watchdog=0,clock=null,startedAt=0,active=false,disposed=false;
  const atlas=data.morph;
  if(morph.width!==atlas.columns*atlas.width||morph.height!==Math.ceil(atlas.count/atlas.columns)*atlas.height)throw Error("Invalid morph atlas");
  const shapeIndex=new Map(atlas.shapes.map((s,i)=>[s,i]));
  function morphIndex(first,second,blend){
    const i=shapeIndex.get(first)??0,j=shapeIndex.get(second)??i;
    if(i===j)return i;
    const lo=Math.min(i,j),hi=Math.max(i,j);
    const phase=Math.round(Math.max(0,Math.min(1,i<j?blend:1-blend))*atlas.steps);
    if(phase===0)return lo;
    if(phase===atlas.steps)return hi;
    return atlas.pairs[lo+":"+hi]+phase-1;
  }
  let ctx,lastRaf=0,lastDrawKey="",lastAudioTime=0;
  function layout(){
    if(!canvas||!parent)return;
    const p=parent.getBoundingClientRect(),v=video.getBoundingClientRect();
    canvas.style.left=(v.left-p.left+parent.scrollLeft-parent.clientLeft+video.clientLeft)+"px";
    canvas.style.top=(v.top-p.top+parent.scrollTop-parent.clientTop+video.clientTop)+"px";
    canvas.style.width=video.clientWidth+"px";canvas.style.height=video.clientHeight+"px";
    canvas.style.borderRadius=getComputedStyle(video).borderRadius;
  }
  function draw(pose,time){
    if(!canvas||disposed)return;
    // PROF's original recorded hand / upper body motion is retained on a
    // pre-neutralized sheet, independent of the new speech. Tracking uses
    // upper facial landmarks, not the previous speaking lips.
    const end=count-1;
    const phase=Math.acos(Math.max(-1,Math.min(1,1-2*data.neutral/end)));
    // Ease at motion reversals, rather than looping with a visible cut.
    const n=data.motion?Math.max(0,Math.min(end,Math.round(end*(1-Math.cos(phase+time*2.1))/2))):data.neutral;
    const frame=data.frames[data.motion?n:0];if(!frame)return;
    const [shape,secondary,rawBlend]=pose;
    const blend=shape===secondary?0:rawBlend;
    const cell=morphIndex(shape,secondary,blend);
    const key=n+"|"+cell;
    if(key===lastDrawKey)return;
    lastDrawKey=key;
    const [x,y,s,a]=frame,[bx,by,bw,bh]=data.bounds;
    const cosa=Math.cos(a),sina=Math.sin(a);
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(sheet,(n%columns)*width,Math.floor(n/columns)*height,width,height,0,0,width,height);
    // Exactly one geometrically registered mouth texture per output frame.
    // Never crossfade separate lips or add transparency between them.
    ctx.setTransform(s*cosa,s*sina,-s*sina,s*cosa,x,y);
    ctx.drawImage(morph,(cell%atlas.columns)*atlas.width,Math.floor(cell/atlas.columns)*atlas.height,atlas.width,atlas.height,bx,by,bw,bh);
    ctx.setTransform(1,0,0,1,0,0);
    canvas.dataset.viseme=blend>=.5?secondary:shape;
    canvas.dataset.morph=String(cell);
    canvas.dataset.frame=String(n);
  }
  function renderAtAudioClock(){
    if(disposed||!active||signal?.aborted)return;
    // Device clock estimates can jitter backwards. Never replay already-heard mouth frames.
    const t=lastAudioTime=Math.max(lastAudioTime,audibleElapsed(clock,startedAt));
    const pose=voice.poses[Math.floor(t/voice.step)]||["closed","closed",0];
    draw(pose,t);
  }
  function tick(){
    if(disposed||!active||signal?.aborted)return;
    lastRaf=performance.now();
    renderAtAudioClock();
    raf=requestAnimationFrame(tick);
  }
  function pause(){
    active=false;cancelAnimationFrame(raf);clearInterval(watchdog);watchdog=0;
    if(canvas)draw(["closed","closed",0],lastAudioTime);
  }
  function destroy(){
    if(disposed)return;pause();disposed=true;
    resizeObserver?.disconnect();window.removeEventListener("resize",layout);
    canvas?.remove();canvas=null;
    if(positionChanged&&parent?.style.position==="relative")parent.style.position=previousPosition;
  }
  async function mount(){
    if(signal?.aborted)throw Error("Aborted");
    video.pause();
    parent=video.parentElement;if(!parent)throw Error("Avatar is detached");
    previousPosition=parent.style.position;
    if(getComputedStyle(parent).position==="static"){parent.style.position="relative";positionChanged=true}
    canvas=document.createElement("canvas");canvas.className="bss-lipsync-render";
    canvas.width=width;canvas.height=height;
    if(!canvas.width||!canvas.height)throw Error("Avatar dimensions unavailable");
    canvas.setAttribute("aria-hidden","true");
    canvas.dataset.syncMode=voice.mode;
    canvas.dataset.renderMode=data.motion?"body-motion-v8":"cs-stable-jaw-v8";
    Object.assign(canvas.style,{position:"absolute",pointerEvents:"none",zIndex:"1",objectFit:getComputedStyle(video).objectFit,background:"#000"});
    parent.appendChild(canvas);ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
    layout();if(window.ResizeObserver){resizeObserver=new ResizeObserver(layout);resizeObserver.observe(video)}
    window.addEventListener("resize",layout);
    draw(["closed","closed",0],0);
    if(signal?.aborted)throw Error("Aborted");
    active=true;tick();
    // A visible browser can throttle requestAnimationFrame when its compositor
    // is busy. While speech is playing, keep the mouth on the audio clock
    // with a bounded 30 Hz backup. Do not animate hidden documents or run
    // additional rendering when the normal animation loop is healthy.
    watchdog=setInterval(()=>{
      if(disposed||!active||signal?.aborted||!clock||clock.state!=="running"||document.visibilityState!=="visible")return;
      if(performance.now()-lastRaf>75)renderAtAudioClock();
    },33);
  }
  function setClock(audioContext,at){clock=audioContext;startedAt=at;lastAudioTime=0}
  return {mount,setClock,pause,destroy,eventCount:voice.events,voice};
}
