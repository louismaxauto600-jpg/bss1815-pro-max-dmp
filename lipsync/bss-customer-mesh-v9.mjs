// Customer Service only. An original-face texture is deformed continuously
// by the measured lip geometry; there is no sprite/bitmap selection loop.
// All audio is prepared by the existing central voice service.
import {analyzeSpeech,audibleElapsed} from "./bss-lipsync-v8.mjs?v=8";
import {customerTimeline} from "./bss-customer-visemes.mjs?v=8";
import {createCustomerGL} from "./bss-customer-gl-v9.mjs?v=9";
import {makeMotion,sampleMotion} from "./bss-customer-motion-v9.mjs?v=9";
const here=new URL(".",import.meta.url),asset=name=>new URL(name,here).href;
const closed=new Float32Array([1,0,0,0,0,0,0,0,0]);
let cached;
const loadImage=src=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error("Customer Service texture unavailable"));i.src=src});
async function assets(){
 if(!cached)cached=(async()=>{
   const r=await fetch(asset("cs-mesh-v9.json"),{credentials:"same-origin"});if(!r.ok)throw Error("Customer mesh missing");
   const cfg=await r.json(),im=await loadImage(asset(cfg.texture));
   const [x,y,w,h]=cfg.bounds;
   if(im.width!==cfg.frameWidth||im.height!==cfg.frameHeight+2*h||cfg.points.length!==9||cfg.points.some(p=>p.length!==80)||cfg.triangles.length%3)throw Error("Invalid customer mesh");
   const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d",{willReadFrequently:true});
   const textures=[];
   for(let k=0;k<9;k++){ctx.drawImage(im,(k%6)*w,cfg.frameHeight+Math.floor(k/6)*h,w,h,0,0,w,h);textures.push(ctx.getImageData(0,0,w,h).data)}
   ctx.drawImage(im,x,y,w,h,0,0,w,h);const base=ctx.getImageData(0,0,w,h).data;
   const geo=cfg.points.map(row=>new Float32Array(row.flat()));
   return {cfg,im,textures,base,geo};
 })().catch(e=>{cached=null;throw e});
 return cached;
}
// Continuous piecewise-affine software rasterizer. The 141x111 patch is
// small; geometry, texture blending and alpha feathering are done in the
// same pass. It works without WebGL and doesn't redraw the full frame.
export function rasterize(a,weights,out){
 const {cfg,geo,textures,base}=a,[,,w,h]=cfg.bounds,tri=cfg.triangles;
 const dst=new Float32Array(160);
 for(let k=0;k<9;k++){const f=weights[k];if(f<1e-6)continue;for(let j=0;j<160;j++)dst[j]+=geo[k][j]*f}
 const al=cfg.alpha,art=cfg.art;
 const gap=Math.max(0,dst[75*2+1]-dst[65*2+1]);
 // Blend *registered* textures from the very same original avatar.
 // Closed-cavity samples are suppressed when the physical opening grows;
 // this avoids stretched gray mouth interiors. Skin and beard outside the
 // lip ring still use the constant neutral source texture.
 const g=Math.max(0,Math.min(1,(gap-.35)/2.6)),reveal=g*g*(3-2*g);
 const texW=new Float32Array(9);let sum=0;
 for(let k=1;k<9;k++){
   const sourceGap=Math.max(.35,geo[k][151]-geo[k][131]);
   const ratio=Math.min(1,sourceGap/Math.max(1,gap*.65));
   const value=Math.max(0,weights[k]-.008)*ratio*ratio;
   texW[k]=value;sum+=value;
 }
 if(sum<1e-7){texW[2]=1;sum=1}
 const contributors=[];
 for(let k=1;k<9;k++){const v=texW[k]/sum*reveal;if(v>1e-5)contributors.push([k,v])}
 const openAmount=contributors.reduce((t,v)=>t+v[1],0);
 out.set(base);
 // Each sample is bilinear in the source texture. Clamp to the verified patch.
 const color=new Float32Array(3),rgb=new Float32Array(3);
 const read=(tex,x,y,rgb)=>{
   x=Math.max(0,Math.min(w-1.001,x-.5));y=Math.max(0,Math.min(h-1.001,y-.5));
   const ix=x|0,iy=y|0,fx=x-ix,fy=y-iy,o=(iy*w+ix)*4,p=o+w*4;
   for(let c=0;c<3;c++)rgb[c]=(tex[o+c]*(1-fx)+tex[o+4+c]*fx)*(1-fy)+(tex[p+c]*(1-fx)+tex[p+4+c]*fx)*fy;
 };
 for(let k=0;k<tri.length;k+=3){
   const i=tri[k],j=tri[k+1],l=tri[k+2],i2=i*2,j2=j*2,l2=l*2;
   const x0=dst[i2],y0=dst[i2+1],x1=dst[j2],y1=dst[j2+1],x2=dst[l2],y2=dst[l2+1];
   const den=(x1-x0)*(y2-y0)-(y1-y0)*(x2-x0);
   if(den<=.0001)continue;
   const minX=Math.max(0,Math.floor(Math.min(x0,x1,x2))),maxX=Math.min(w-1,Math.ceil(Math.max(x0,x1,x2)));
   const minY=Math.max(0,Math.floor(Math.min(y0,y1,y2))),maxY=Math.min(h-1,Math.ceil(Math.max(y0,y1,y2)));
   const uv=(q,d,e,f)=>q[i2+d]*e+q[j2+d]*f+q[l2+d]*(1-e-f);
   for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
     const px=x+.5,py=y+.5;
     const b=((px-x0)*(y2-y0)-(py-y0)*(x2-x0))/den;
     const c=((x1-x0)*(py-y0)-(y1-y0)*(px-x0))/den;
     const t=1-b-c;if(t<-.0001||b<-.0001||c<-.0001)continue;
     const alpha=al[i]*t+al[j]*b+al[l]*c;
     const zone=art[i]*t+art[j]*b+art[l]*c;
     const neutralAmount=1-zone*openAmount;
     read(textures[0],uv(geo[0],0,t,b),uv(geo[0],1,t,b),rgb);
     for(let n=0;n<3;n++)color[n]=neutralAmount*rgb[n];
     if(zone>.00001)for(const [k,v] of contributors){
       const weight=v*zone;if(weight<1e-5)continue;
       read(textures[k],uv(geo[k],0,t,b),uv(geo[k],1,t,b),rgb);
       for(let n=0;n<3;n++)color[n]+=weight*rgb[n];
     }
     const off=(y*w+x)*4;
     for(let n=0;n<3;n++)out[off+n]=alpha*color[n]+(1-alpha)*base[off+n];
   }
 }
 // The measured inner opening at its center is a continuous quantity,
 // useful for testing actual vertex motion rather than a selected sprite.
 return gap;
}
export async function prepareLipSync(video,buffer,signal,{alignment=null,language="ht"}={}){
 const src=video.currentSrc||video.getAttribute("src")||video.querySelector("source")?.getAttribute("src")||"";
 if(!src.includes("Customer-Service-Lipsync"))throw Error("Wrong avatar for Customer Service mesh");
 const build=async()=>{
   if(language==="ht"){
     const v=customerTimeline(alignment,buffer,language);if(v)return v;
   }
   const audio=await analyzeSpeech(buffer,signal);
   return customerTimeline(alignment,buffer,language,audio)||audio;
 };
 const [a,voice]=await Promise.all([assets(),build()]);if(signal?.aborted)throw Error("Aborted");
 const motion=makeMotion(voice),{cfg,im}=a,[x,y,w,h]=cfg.bounds;
 const weights=new Float32Array(9),patch=new ImageData(w,h);
 let canvas,ctx,gpu,parent,previousPosition,positionChanged=false,resizeObserver,raf=0,watchdog=0;
 let clock=null,startedAt=0,lastTime=0,lastPaint=-1,lastRAF=0,active=false,disposed=false;
 const layout=()=>{
   if(!canvas||!parent)return;
   const p=parent.getBoundingClientRect(),v=video.getBoundingClientRect();
   canvas.style.left=(v.left-p.left+parent.scrollLeft-parent.clientLeft+video.clientLeft)+"px";
   canvas.style.top=(v.top-p.top+parent.scrollTop-parent.clientTop+video.clientTop)+"px";
   canvas.style.width=video.clientWidth+"px";canvas.style.height=video.clientHeight+"px";
   canvas.style.borderRadius=getComputedStyle(video).borderRadius;
 };
 function softCanvas(){
   const prev=canvas;
   if(prev){
     const next=document.createElement("canvas");next.width=prev.width;next.height=prev.height;next.className=prev.className;
     next.setAttribute("aria-hidden","true");next.style.cssText=prev.style.cssText;
     for(const [key,value] of Object.entries(prev.dataset))next.dataset[key]=value;
     prev.replaceWith(next);canvas=next;
   }
   ctx=canvas.getContext("2d");if(!ctx)throw Error("Canvas unavailable");
   ctx.drawImage(im,0,0,cfg.frameWidth,cfg.frameHeight,0,0,cfg.frameWidth,cfg.frameHeight);
   canvas.dataset.renderer="software";
 }
 function paint(weight){
   if(disposed||!canvas)return;
   let gap;
   if(gpu){
     try{gap=gpu.paint(weight)}
     catch{gpu.destroy();gpu=null;softCanvas();layout()}
   }
   if(!gpu&&ctx){gap=rasterize(a,weight,patch.data);ctx.putImageData(patch,x,y)}
   canvas.dataset.jaw=gap.toFixed(3);
   canvas.dataset.weights=Array.from(weight,v=>v.toFixed(3)).join(",");
 }
 function render(){
   if(!active||disposed||signal?.aborted||!clock)return;
   const time=lastTime=Math.max(lastTime,audibleElapsed(clock,startedAt));
   if(lastPaint>=0&&time-lastPaint<1/72)return;
   lastPaint=time;sampleMotion(motion,time,weights);paint(weights);
 }
 function tick(){if(!active||disposed||signal?.aborted)return;lastRAF=performance.now();render();raf=requestAnimationFrame(tick)}
 function pause(){active=false;cancelAnimationFrame(raf);clearInterval(watchdog);watchdog=0;if(canvas)paint(closed)}
 function destroy(){
   if(disposed)return;pause();disposed=true;
   resizeObserver?.disconnect();window.removeEventListener("resize",layout);
   gpu?.destroy();gpu=null;canvas?.remove();canvas=null;ctx=null;
   if(positionChanged&&parent?.style.position==="relative")parent.style.position=previousPosition;
 }
 async function mount(){
   if(signal?.aborted)throw Error("Aborted");
   video.pause();parent=video.parentElement;if(!parent)throw Error("Avatar detached");
   previousPosition=parent.style.position;
   if(getComputedStyle(parent).position==="static"){parent.style.position="relative";positionChanged=true}
   canvas=document.createElement("canvas");canvas.className="bss-lipsync-render";
   canvas.width=cfg.frameWidth;canvas.height=cfg.frameHeight;canvas.setAttribute("aria-hidden","true");
   canvas.dataset.syncMode=motion.mode;canvas.dataset.renderMode="cs-continuous-mesh-v9";
   Object.assign(canvas.style,{position:"absolute",pointerEvents:"none",zIndex:"1",objectFit:getComputedStyle(video).objectFit,background:"#000"});
   parent.appendChild(canvas);
   try{gpu=createCustomerGL(canvas,a);canvas.dataset.renderer="webgl"}
   catch{softCanvas()}
   paint(closed);layout();
   if(window.ResizeObserver){resizeObserver=new ResizeObserver(layout);resizeObserver.observe(video)}
   window.addEventListener("resize",layout);if(signal?.aborted)throw Error("Aborted");
   active=true;tick();
   watchdog=setInterval(()=>{if(active&&!disposed&&clock?.state==="running"&&document.visibilityState==="visible"&&performance.now()-lastRAF>75)render()},33);
 }
 function setClock(audioContext,at){clock=audioContext;startedAt=at;lastTime=0;lastPaint=-1}
 return {mount,setClock,pause,destroy,eventCount:motion.events,voice,motion};
}
