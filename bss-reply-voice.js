// Audio-driven mouth shapes from the two approved introduction clips. No external processing.
const loadedFaces=new Map();
async function faceFor(role){
 if(!loadedFaces.has(role)){
  const load=async()=>{
   const {default:{sheet,atlas,track}}=await import('/'+role+'.js');
   const decode=async src=>{const i=new Image();i.src=src;await i.decode();return i};
   return {base:await decode(sheet),lips:await decode(atlas),track};
  };
  loadedFaces.set(role,load().catch(err=>{console.warn(err.message);loadedFaces.delete(role);return null}));
 }
 return loadedFaces.get(role);
}
function shapeTrack(buffer){
 const x=buffer.getChannelData(0),step=buffer.sampleRate/40;
 const rows=[];
 for(let i=0;i<x.length;i+=step){
  let energy=0,edges=0,low=0,mid=0,s=0,m=0;
  for(let j=Math.max(1,i-240);j<Math.min(i+720,x.length);j++){
   const v=x[j];s+=.11*(v-s);m+=.36*(v-m);
   energy+=v*v;edges+=(v-x[j-1])**2;low+=s*s;mid+=(m-s)**2;
  }
  rows.push([Math.sqrt(energy/960),edges/(energy+1e-8),low/(mid+1e-8)]);
 }
 const ref=Math.max(.008,rows.map(r=>r[0]).sort((a,b)=>a-b)[Math.floor(rows.length*.92)]);
 let last=0;
 return rows.map(([v,e,l],i)=>{
  const a=Math.min(1,(v*.7+.3*(rows[i+1]?.[0]||0))/ref);
  last=a<.045?0:.58*a+.42*last;
  if(last<.04)return 0;
  if(e>.22)return 2;
  if(l>3.5&&last<.62)return last>.2?7:6;
  return last<.19?1:last<.38?2:last<.57?3:last<.8?4:5;
 });
}
function showSpeaker(face,video,buffer,ctx,signal,label){
 if(!face||!video||signal.aborted)return ()=>{};
 const {base,lips,track}=face, shapes=shapeTrack(buffer);
 const cv=document.createElement('canvas');cv.width=704;cv.height=396;
 cv.setAttribute('aria-label',label);cv.style.cssText='display:block;width:100%;max-width:640px;margin:auto;border-radius:14px;aspect-ratio:16/9';
 const g=cv.getContext('2d');if(!g)return ()=>{};
 const display=video.style.display;
 video.pause();video.style.display='none';video.after(cv);
 const start=ctx.currentTime;
 let raf,previous=-1;
 const stop=()=>{cancelAnimationFrame(raf);if(cv.isConnected){cv.remove();video.style.display=display}signal.removeEventListener('abort',stop)};
 signal.addEventListener('abort',stop,{once:true});
 function tick(){
  if(signal.aborted)return stop();
  const time=Math.max(0,ctx.currentTime-start),frame=Math.floor(time*24);
  if(previous!==frame){
   previous=frame;
   const n=track.length-1,k=n-Math.abs(frame%(2*n)-n);
   const [x,y,w,angle]=track[k];
   const shape=shapes[Math.floor(time*40)]||0;
   g.drawImage(base,k%5*704,Math.floor(k/5)*396,704,396,0,0,704,396);
   g.save();g.scale(704/848,396/478);g.translate(x,y);g.rotate(angle);g.scale(w/96,w/96);
   g.drawImage(lips,0,shape*80,128,80,-64,-40,128,80);g.restore();
  }
  raf=requestAnimationFrame(tick);
 }
 tick();
 const rect=cv.getBoundingClientRect();
 if(rect.top<90||rect.bottom>innerHeight)cv.scrollIntoView({block:'center',behavior:'instant'});
 return stop;
}
// One voice for the central AI and customer service. No API secrets in the browser.
let currentSpeaker;
window.bindBssVoice = function({language, reply, video, pass, prefix=""}) {
  const el = id => document.getElementById(prefix+id);
  const play = el("readReply"), stop = el("stopReply"), note = el("voiceNote");
  const labels = {
    ht:["KOUTE REPONS LAN","KANPE VWA","Konekte ak kont BSS ou epi verifye imel ou pou tande vwa a.","Vwa a pa disponib kounye a.","Tanpri tann yon minit anvan w eseye ankò.","M ap prepare vwa a…"],
    en:["LISTEN","STOP VOICE","Sign in with your verified BSS account to listen.","Voice currently unavailable.","Please wait one minute and retry.","Preparing audio…"],
    fr:["ÉCOUTER","ARRÊTER","Connectez-vous avec votre compte BSS vérifié pour écouter.","Voix indisponible.","Réessayez dans une minute.","Préparation audio…"]
  };
  const msg = n => (labels[language()] || labels.ht)[n];
  const name = "BSS1815PRO-MAXDMP";
  let active, cache = new Map(), lastText;
  function reset() {
    active?.abort();
    active = null;
    const text = reply().trim();
    if (lastText !== text) { cache.clear(); lastText = text; }
    play.disabled = !text;
    stop.disabled = true;
    play.textContent = msg(0);
    stop.textContent = msg(1);
    note.textContent = name;
  }
  let pending;
  function cancel(){
    if(pending?.ctx) pending.ctx.close().catch(()=>{});
    pending=null;
    reset();
  }
  reset.prepare=()=>{
    faceFor(prefix==="cs"||el("question")?"Customer-Service":"Prof-Avatar");
    currentSpeaker?.();
    currentSpeaker=cancel;
    video?.pause();
    const turn=pending={};
    try {
      const ctx=turn.ctx=new (window.AudioContext||window.webkitAudioContext)();
      ctx.resume().catch(()=>{});
    } catch {}
    stop.disabled=false;
    return (success=true)=>{
      if(turn!==pending)return;
      if(!success||document.hidden||!reply().trim()){cancel();return}
      pending=null;
      speak(turn.ctx);
    };
  };
  stop.onclick = cancel;
  video?.addEventListener("play",cancel);
  window.addEventListener("pagehide",cancel);
  play.onclick=()=>{currentSpeaker?.();currentSpeaker=cancel;speak()};
  async function speak(prepared) {
    reset();
    if(play.disabled) return;
    active = new AbortController();
    const {signal} = active;
    play.disabled = true;
    stop.disabled = false;
    note.textContent = msg(5);
    video?.pause();
    let ctx;
    try {
      ctx = prepared || new (window.AudioContext || window.webkitAudioContext)();
      signal.addEventListener("abort",()=>ctx.close().catch(()=>{}),{once:true});
      let timeout;
      try {
        await Promise.race([ctx.resume(),new Promise((_,fail)=>{timeout=setTimeout(()=>fail(6),2500)})]);
      }finally{clearTimeout(timeout)}
      if(signal.aborted)return;
      const ticket=pass();
      if(!ticket) throw 3;
      await import("/firebase-auth-handler.js");
      const {getApp,getApps,initializeApp}=await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js");
      const {getAuth}=await import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js");
      const loginName="bss-login-0";
      const login=getApps().find(app=>app.name===loginName) || initializeApp(getApp().options,loginName);
      const sessions=[getAuth(login),getAuth()];
      await Promise.all(sessions.map(session=>session.authStateReady()));
      const auth=sessions.find(session=>session.currentUser) || sessions[0];
      if(!auth.currentUser || !auth.currentUser.emailVerified) throw 2;
      const chunks = lastText.replace(/[*#_`]+/g,"").match(/[\s\S]{1,340}(?:\s|$)|[\s\S]{1,340}/gu) || [];
      if(!chunks.length) throw 3;
      const role=prefix==="cs"||el("question")?"Customer-Service":"Prof-Avatar";
      const facePromise=faceFor(role);
      for (const [index,chunk] of chunks.entries()) {
        if(signal.aborted) return;
        const text=chunk.trim();
        if(!text) continue;
        const id = auth.currentUser.uid+"|"+text;
        if(!cache.has(id)){
          const token = await auth.currentUser.getIdToken();
          const r = await fetch("/api/reply-voice",{
            method:"POST", signal, redirect:"error", cache:"no-store",
            headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
            body:JSON.stringify({text,expires:ticket.expires,signature:ticket.signatures[index]})
          });
          if(r.status===401 || r.status===403) throw 2;
          if(r.status===429) throw 4;
          if(!r.ok) throw 3;
          const {audio} = await r.json();
          if(signal.aborted) return;
          if(audio?.format!=="pcm_s16le" || audio.sampleRate!==24000 || audio.channels!==1) throw 3;
          const bytes=Uint8Array.from(atob(audio.data),x=>x.charCodeAt(0));
          if(!bytes.length || bytes.length%2) throw 3;
          const view=new DataView(bytes.buffer);
          const buffer=ctx.createBuffer(1,bytes.length/2,24000);
          const samples=buffer.getChannelData(0);
          for(let i=0;i<samples.length;i++) samples[i]=view.getInt16(i*2,true)/32768;
          cache.set(id,buffer);
        }
        const who=prefix==="cs"||el("question")?"CUSTOMER SERVICE":"PROF AVATAR";
        const face=await Promise.race([facePromise,new Promise(r=>setTimeout(()=>r(null),6000))]);
        if(signal.aborted)return;
        note.textContent=who+({ht:" AP PALE",fr:" PARLE",en:" IS SPEAKING"}[language()]||" AP PALE");
        const source=ctx.createBufferSource();
        source.buffer=cache.get(id);
        source.connect(ctx.destination);
        let finish=()=>{};
        try{finish=showSpeaker(face,video,source.buffer,ctx,signal,who)}catch(e){console.warn(e.message)}
        await new Promise(resolve=>{
          source.onended=()=>{finish();resolve()};
          signal.addEventListener("abort",resolve,{once:true});
          source.start();
        });
      }
      if(!signal.aborted) reset();
    } catch(e) {
      if(signal.aborted) return;
      reset();
      note.textContent=e===6?msg(0)+" ▶":msg(e===2||e===4?e:3);
      if(e===2){
        const link=document.createElement("a");
        link.href="/login.html?next="+encodeURIComponent(location.pathname+location.search);
        link.target="_blank";link.rel="noopener";link.style.color="#ffad55";
        link.textContent=({ht:" Konekte",fr:" Connexion",en:" Sign in"})[language()];
        note.appendChild(link);
      }
    }
  };
  reset();
  return reset;
};