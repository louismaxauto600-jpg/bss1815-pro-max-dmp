// BSS1815: audio-driven mouth retargeting on the ORIGINAL avatar footage.
// No external API, new avatar or extra voice request. HeadAudio (MIT) supplies
// approximate viseme classes; atlas images are extracted from the user's clips.
// HeadAudio source: https://github.com/met4citizen/HeadAudio at fda35c9b21197001787ddebdc877e0cd05ffc52e.
// The English-trained model is approximate for Haitian Creole/French.
import {HeadAudio} from "./headaudio.min.mjs";
const root = new URL(".",import.meta.url);
const url = name=>new URL(name,root).href;
const shapeFor = ["open","wide","wide","round","round","closed","wide","mid","mid","mid","mid","closed","mid","round","closed"];
let atlasPromise;
async function loadAtlas(){
  if(!atlasPromise) atlasPromise=fetch(url("avatars.json"),{credentials:"same-origin"})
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
  const frames=[];let j=-1;
  for(let t=0;t<buffer.duration;t+=step){
    while(j+1<events.length&&events[j+1][0]<=t+.025)j++;
    const start=Math.max(0,Math.floor((t-.012)*rate)),end=Math.min(samples.length,Math.max(start+1,Math.floor((t+.028)*rate)));
    let sq=0;for(let i=start;i<end;i++)sq+=samples[i]*samples[i];
    const rms=Math.sqrt(sq/Math.max(1,end-start));
    let shape="closed";
    if(rms>.007&&j>=0&&t-events[j][0]<.13)shape=shapeFor[events[j][1]];
    frames.push(shape);
  }
  // Do not call amplitude-only movement lip sync if the classifier returned nothing.
  if(!events.length && samples.some(x=>Math.abs(x)>.025))throw Error("Speech viseme analysis empty");
  return {step,frames,events:events.length};
}
export async function prepareLipSync(video,buffer,signal){
  const src=video.currentSrc||video.getAttribute("src")||video.querySelector("source")?.getAttribute("src")||"";
  const key=src.includes("Customer-Service-Lipsync")?"Customer-Service":src.includes("Prof-Avatar-Lipsync")?"Prof-Avatar":null;
  if(!key)throw Error("Original avatar not recognized");
  const [all,voice]=await Promise.all([loadAtlas(),analyzeSpeech(buffer,signal)]);
  const data=all[key];if(!data?.frames?.length)throw Error("Missing avatar landmarks");
  const pics=Object.fromEntries(await Promise.all(Object.entries(data.patches).map(async ([k,v])=>[k,await image(v)])));
  if(signal?.aborted)throw Error("Aborted");
  const sheet=await image(url(data.sheet.path));
  if(signal?.aborted)throw Error("Aborted");
  const {width,height,columns,count,fps}=data.sheet;
  if(count!==data.frames.length||sheet.width!==columns*width||sheet.height<Math.ceil(count/columns)*height)throw Error("Invalid original footage sheet");
  let canvas,parent,previousPosition,positionChanged=false,resizeObserver,raf=0,clock=null,startedAt=0,active=false,disposed=false;
  let lastShape="closed",oldShape="closed",blendStart=0,lastShapeAt=-1;
  const patch=document.createElement("canvas");patch.width=pics.closed.width;patch.height=pics.closed.height;
  const patchCtx=patch.getContext("2d");
  let ctx;
  function layout(){
    if(!canvas||!parent)return;
    const p=parent.getBoundingClientRect(),v=video.getBoundingClientRect();
    canvas.style.left=(v.left-p.left+parent.scrollLeft-parent.clientLeft+video.clientLeft)+"px";
    canvas.style.top=(v.top-p.top+parent.scrollTop-parent.clientTop+video.clientTop)+"px";
    canvas.style.width=video.clientWidth+"px";canvas.style.height=video.clientHeight+"px";
    canvas.style.borderRadius=getComputedStyle(video).borderRadius;
  }
  function draw(shape,time){
    if(!canvas||disposed)return;
    const cycle=Math.max(1,2*(count-1));
    const offset=Math.floor(Math.max(0,time)*fps)%cycle;
    const n=offset<count?offset:cycle-offset;
    const frame=data.frames[n];if(!frame)return;
    if(shape!==lastShape){oldShape=lastShape;lastShape=shape;blendStart=time;lastShapeAt=time;}
    const blend=Math.max(0,Math.min(1,(time-blendStart)/.045));
    const [x,y,s,a]=frame,[bx,by,bw,bh]=data.bounds;
    const cosa=Math.cos(a),sina=Math.sin(a);
    ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(sheet,(n%columns)*width,Math.floor(n/columns)*height,width,height,0,0,width,height);
    patchCtx.clearRect(0,0,patch.width,patch.height);
    patchCtx.globalCompositeOperation="source-over";patchCtx.globalAlpha=1-blend;
    patchCtx.drawImage(pics[oldShape],0,0);
    patchCtx.globalCompositeOperation="lighter";patchCtx.globalAlpha=blend;
    patchCtx.drawImage(pics[lastShape],0,0);
    patchCtx.globalAlpha=1;patchCtx.globalCompositeOperation="source-over";
    ctx.setTransform(s*cosa,s*sina,-s*sina,s*cosa,x,y);
    ctx.drawImage(patch,bx,by,bw,bh);
    ctx.setTransform(1,0,0,1,0,0);
    canvas.dataset.viseme=shape;
  }
  function tick(){
    if(disposed||!active||signal?.aborted)return;
    const t=clock?Math.max(0,clock.currentTime-startedAt):0;
    const shape=voice.frames[Math.floor(t/voice.step)]||"closed";
    draw(shape,t);
    raf=requestAnimationFrame(tick);
  }
  function pause(){
    active=false;cancelAnimationFrame(raf);
    if(canvas){lastShape=oldShape="closed";draw("closed",clock?Math.max(0,clock.currentTime-startedAt):0);}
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
    Object.assign(canvas.style,{position:"absolute",pointerEvents:"none",zIndex:"1",objectFit:getComputedStyle(video).objectFit,background:"#000"});
    parent.appendChild(canvas);ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
    layout();if(window.ResizeObserver){resizeObserver=new ResizeObserver(layout);resizeObserver.observe(video)}
    window.addEventListener("resize",layout);
    draw("closed",0);
    if(signal?.aborted)throw Error("Aborted");
    active=true;tick();
  }
  function setClock(audioContext,at){clock=audioContext;startedAt=at}
  return {mount,setClock,pause,destroy,eventCount:voice.events,voice};
}
