// BSS CUSTOMER SERVICE: moving source footage and a separately audio-clocked mouth.
// The source video is the user's original HeyGen capture, not a new avatar.
// Only the mouth patch is redrawn; the eyes, head, torso and hands are real video.
import {analyzeSpeech,audibleElapsed} from "./bss-lipsync-v8.mjs?v=8";
import {customerTimeline} from "./bss-customer-visemes.mjs?v=8";
import {rasterize} from "./bss-customer-mesh-v9.mjs?v=9";
import {makeMotion,sampleMotion} from "./bss-customer-motion-v9.mjs?v=9";
import {createCustomerMouthGL} from "./bss-customer-mouth-gl-v10.mjs?v=10";
const here=new URL(".",import.meta.url),asset=name=>new URL(name,here).href;
const closed=new Float32Array([1,0,0,0,0,0,0,0,0]);
let cached;
const loadImage=src=>new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(Error("Customer texture unavailable"));im.src=src});
async function assets(){
 if(!cached)cached=(async()=>{
  const [r,t]=await Promise.all([fetch(asset("cs-mesh-v9.json")),fetch(asset("cs-gesture-v10.json"))]);
  if(!r.ok||!t.ok)throw Error("Customer motion unavailable");
  const [cfg,track]=await Promise.all([r.json(),t.json()]);
  const im=await loadImage(asset(cfg.texture));
  const [x,y,w,h]=cfg.bounds;
  if(im.width!==cfg.frameWidth||im.height!==cfg.frameHeight+2*h||cfg.points.length!==9||cfg.points.some(p=>p.length!==80)||cfg.triangles.length%3)throw Error("Invalid customer geometry");
  if(track.width!==cfg.frameWidth||track.height!==cfg.frameHeight||track.fps!==24||track.poses.length!==track.frames||
    track.poses.some(p=>p.length!==4||p.some(v=>!Number.isFinite(v))||p[2]<.45||p[2]>1.2))throw Error("Invalid source motion");
  const c=document.createElement("canvas");c.width=w;c.height=h;
  const ctx=c.getContext("2d",{willReadFrequently:true});
  if(!ctx)throw Error("Canvas unavailable");
  const textures=[];
  for(let i=0;i<9;i++){ctx.drawImage(im,(i%6)*w,cfg.frameHeight+Math.floor(i/6)*h,w,h,0,0,w,h);textures.push(ctx.getImageData(0,0,w,h).data)}
  ctx.drawImage(im,x,y,w,h,0,0,w,h);
  const base=ctx.getImageData(0,0,w,h).data;
  const geo=cfg.points.map(row=>new Float32Array(row.flat()));
  const mask=document.createElement("canvas");mask.width=w;mask.height=h;
  const mc=mask.getContext("2d"),m=mc.createImageData(w,h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const d=Math.hypot((i-70)/59,(j-55)/43),q=Math.max(0,Math.min(1,(1-d)/.30));
    m.data[(j*w+i)*4+3]=Math.round(255*q*q*(3-2*q));
  }
  mc.putImageData(m,0,0);
  return {cfg,track,im,textures,base,geo,mask};
 })().catch(e=>{cached=null;throw e});
 return cached;
}
async function bodyVideo(signal){
 const body=document.createElement("video");
 body.preload="auto";body.muted=true;body.defaultMuted=true;body.loop=true;body.playsInline=true;
 body.setAttribute("muted","");body.setAttribute("playsinline","");body.setAttribute("aria-hidden","true");
 try{
  await new Promise((ok,no)=>{
   let timer;
   const finish=err=>{
    clearTimeout(timer);body.removeEventListener("loadeddata",ready);body.removeEventListener("error",bad);
    signal?.removeEventListener("abort",abort);err?no(err):ok();
   };
   const ready=()=>finish(),bad=()=>finish(Error("Original motion clip unavailable")),abort=()=>finish(Error("Aborted"));
   body.addEventListener("loadeddata",ready,{once:true});body.addEventListener("error",bad,{once:true});signal?.addEventListener("abort",abort,{once:true});
   timer=setTimeout(()=>finish(Error("Original motion clip loading timeout")),6500);
   body.src=asset("cs-gesture-v10.mp4");body.load();
   if(signal?.aborted)abort();else if(body.readyState>=2)ready();
  });
  return body;
 }catch(e){body.removeAttribute("src");body.load();throw e}
}
export async function prepareLipSync(video,buffer,signal,{alignment=null,language="ht"}={}){
 const src=video.currentSrc||video.getAttribute("src")||video.querySelector("source")?.getAttribute("src")||"";
 if(!src.includes("Customer-Service-Lipsync"))throw Error("Wrong avatar");
 const build=async()=>{
  if(language==="ht"){const v=customerTimeline(alignment,buffer,language);if(v)return v}
  const v=await analyzeSpeech(buffer,signal);return customerTimeline(alignment,buffer,language,v)||v;
 };
 // Wait for visual and speech assets first, then create the decoder. No
 // unattached decoder remains if analysis or cancellation fails.
 const [a,voice]=await Promise.all([assets(),build()]);
 if(signal?.aborted)throw Error("Aborted");
 const motion=makeMotion(voice),{cfg,track,mask}=a,[x,y,w,h]=cfg.bounds;
 const body=await bodyVideo(signal);
 if(body.videoWidth!==cfg.frameWidth||body.videoHeight!==cfg.frameHeight||Math.abs(body.duration-track.frames/track.fps)>.10){
  body.removeAttribute("src");body.load();throw Error("Source motion mismatch");
 }
 const weights=new Float32Array(9),patch=document.createElement("canvas");
 patch.width=w;patch.height=h;const pc=patch.getContext("2d");
 if(!pc){body.removeAttribute("src");body.load();throw Error("Patch canvas unavailable")}
 const pixels=pc.createImageData(w,h);
 const glCanvas=document.createElement("canvas");glCanvas.width=w;glCanvas.height=h;
 let gpu;
 try{gpu=createCustomerMouthGL(glCanvas,a)}catch{gpu=null}
 let canvas,ctx,parent,previousPosition,positionChanged=false,resizeObserver,raf=0,watchdog=0,frameCB=0;
 let clock=null,startedAt=0,lastTime=0,lastPaint=-1,lastFrame=-1,lastRAF=0,active=false,disposed=false,shownFrame=-1;
 const layout=()=>{
  if(!canvas||!parent)return;
  const p=parent.getBoundingClientRect(),v=video.getBoundingClientRect(),style=getComputedStyle(video);
  const left=(v.left-p.left+parent.scrollLeft-parent.clientLeft+video.clientLeft)+"px",top=(v.top-p.top+parent.scrollTop-parent.clientTop+video.clientTop)+"px";
  for(const el of [body,canvas])Object.assign(el.style,{left,top,width:video.clientWidth+"px",height:video.clientHeight+"px",borderRadius:style.borderRadius,objectFit:style.objectFit,objectPosition:style.objectPosition});
 };
 function currentFrame(){
  if(shownFrame>=0)return shownFrame;
  return Math.min(track.frames-1,Math.max(0,Math.floor(body.currentTime*track.fps+0.0001)));
 }
 function frameTick(_,meta){
  if(disposed)return;
  shownFrame=Math.min(track.frames-1,Math.max(0,Math.round(meta.mediaTime*track.fps)));
  if(active&&clock)render(true);
  frameCB=body.requestVideoFrameCallback(frameTick);
 }
 function paint(weight,frame){
  if(disposed||!canvas)return;
  let gap;
  pc.globalCompositeOperation="source-over";pc.clearRect(0,0,w,h);
  if(gpu){
   try{gap=gpu.paint(weight);pc.drawImage(glCanvas,0,0)}
   catch{gpu.destroy();gpu=null}
  }
  if(!gpu){gap=rasterize(a,weight,pixels.data);pc.putImageData(pixels,0,0)}
  pc.globalCompositeOperation="destination-in";pc.drawImage(mask,0,0);pc.globalCompositeOperation="source-over";
  const [cx,cy,s,angle]=track.poses[frame],co=s*Math.cos(angle),si=s*Math.sin(angle);
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.setTransform(co,si,-si,co,cx,cy);
  ctx.drawImage(patch,x-track.reference[0],y-track.reference[1]);
  ctx.setTransform(1,0,0,1,0,0);
  canvas.dataset.jaw=gap.toFixed(3);canvas.dataset.frame=String(frame);
  canvas.dataset.renderer=gpu?"webgl":"software";
  canvas.dataset.weights=Array.from(weight,v=>v.toFixed(3)).join(",");
 }
 function render(force=false){
  if(!active||disposed||signal?.aborted||!clock)return;
  const t=lastTime=Math.max(lastTime,audibleElapsed(clock,startedAt)),frame=currentFrame();
  if(!force&&lastPaint>=0&&t-lastPaint<1/60&&frame===lastFrame)return;
  lastPaint=t;lastFrame=frame;sampleMotion(motion,t,weights);paint(weights,frame);
 }
 function tick(){
  if(!active||disposed||signal?.aborted)return;
  lastRAF=performance.now();render();raf=requestAnimationFrame(tick);
 }
 function pause(){
  active=false;cancelAnimationFrame(raf);clearInterval(watchdog);watchdog=0;
  body.pause();if(canvas)paint(closed,currentFrame());
 }
 function destroy(){
  if(disposed)return;pause();disposed=true;resizeObserver?.disconnect();window.removeEventListener("resize",layout);
  if(frameCB&&body.cancelVideoFrameCallback)body.cancelVideoFrameCallback(frameCB);
  gpu?.destroy();gpu=null;canvas?.remove();canvas=null;ctx=null;
  body.remove();body.removeAttribute("src");body.load();
  if(positionChanged&&parent?.style.position==="relative")parent.style.position=previousPosition;
 }
 async function mount(){
  if(signal?.aborted)throw Error("Aborted");
  video.pause();parent=video.parentElement;if(!parent)throw Error("Avatar detached");
  previousPosition=parent.style.position;
  if(getComputedStyle(parent).position==="static"){parent.style.position="relative";positionChanged=true}
  canvas=document.createElement("canvas");canvas.className="bss-lipsync-render";
  canvas.width=cfg.frameWidth;canvas.height=cfg.frameHeight;canvas.setAttribute("aria-hidden","true");
  canvas.dataset.syncMode=motion.mode;canvas.dataset.renderMode="cs-original-body-v10";
  body.className="bss-customer-body";
  Object.assign(body.style,{position:"absolute",pointerEvents:"none",zIndex:"1",background:"#000",display:"block",maxWidth:"none",margin:"0",padding:"0",border:"0"});
  Object.assign(canvas.style,{position:"absolute",pointerEvents:"none",zIndex:"2",background:"transparent",margin:"0",padding:"0",border:"0"});
  parent.append(body,canvas);ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
  paint(closed,0);layout();
  if(window.ResizeObserver){resizeObserver=new ResizeObserver(layout);resizeObserver.observe(video)}
  window.addEventListener("resize",layout);
  if(body.requestVideoFrameCallback)frameCB=body.requestVideoFrameCallback(frameTick);
  // Muted playback is the source of real body/eye motion. The separate
  // ElevenLabs buffer is still the only audible track.
  let timer;
  try{await Promise.race([body.play(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error("Original motion playback timeout")),3500)})])}
  finally{clearTimeout(timer)}
  if(signal?.aborted)throw Error("Aborted");
  active=true;tick();
  watchdog=setInterval(()=>{if(active&&!disposed&&clock?.state==="running"&&document.visibilityState==="visible"&&performance.now()-lastRAF>75)render()},33);
 }
 function setClock(audioContext,at){clock=audioContext;startedAt=at;lastTime=0;lastPaint=-1}
 return {mount,setClock,pause,destroy,eventCount:motion.events,voice,motion};
}
