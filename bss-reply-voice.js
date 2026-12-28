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
  // The existing presentation clip is visual only during a spoken AI answer.
  // Keep its soundtrack silent; the central ElevenLabs response is the only audio.
  let motion;
  async function startMotion(signal, lip) {
    if (!video || signal.aborted) {lip?.destroy();return false}
    if (!motion) {
      motion = {muted:video.muted,loop:video.loop,controls:video.controls};
      video.muted=true;
      video.loop=false;
      video.controls=false;
    }
    const owner=motion;
    owner.lip?.destroy();
    owner.lip=lip;
    video.pause();
    if(lip){
      try{
        await lip.mount();
        if(motion!==owner||signal.aborted){lip.destroy();return false}
        video.dataset.bssSpeechState="speaking";
        return true;
      }catch{lip.destroy();if(motion===owner)owner.lip=null}
    }
    if(motion===owner&&!signal.aborted)video.dataset.bssSpeechState="unavailable";
    return false;
  }
  function pauseMotion() {
    if (!motion) return;
    motion.lip?.pause();
    video.pause();
    video.dataset.bssSpeechState="waiting";
  }
  function endMotion() {
    if (!motion) return;
    const previous=motion;
    motion=null;
    previous.lip?.destroy();
    video.pause();
    video.loop=previous.loop;
    video.muted=previous.muted;
    video.controls=previous.controls;
    delete video.dataset.bssSpeechState;
  }
  function reset() {
    active?.abort();
    active = null;
    endMotion();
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
  reset.cancel=cancel;
  reset.isSpeaking=()=>Boolean(motion);
  reset.prepare=()=>{
    currentSpeaker?.();
    currentSpeaker=cancel;
    video?.pause();
    if(video) video.preload="auto";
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
  video?.addEventListener("play",()=>{if(!motion) cancel()});
  video?.addEventListener("volumechange",()=>{if(motion&&!video.muted)video.muted=true});
  window.addEventListener("pagehide",cancel);
  play.onclick=()=>{currentSpeaker?.();currentSpeaker=cancel;speak()};
  async function speak(prepared) {
    reset();
    if(play.disabled) {prepared?.close().catch(()=>{});return}
    active = new AbortController();
    const {signal} = active;
    play.disabled = true;
    stop.disabled = false;
    note.textContent = msg(5);
    video?.pause();
    if(video) video.preload="auto";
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
      if(signal.aborted)return;
      const auth=sessions.find(session=>session.currentUser?.emailVerified) || sessions[0];
      if(!auth.currentUser || !auth.currentUser.emailVerified) throw 2;
      const chunks = lastText.replace(/[*#_`]+/g,"").match(/[\s\S]{1,340}(?:\s|$)|[\s\S]{1,340}/gu) || [];
      if(!chunks.length) throw 3;
      for (const [index,chunk] of chunks.entries()) {
        if(signal.aborted) return;
        const text=chunk.trim();
        if(!text) continue;
        const id = auth.currentUser.uid+"|"+text;
        if(!cache.has(id)){
          const token = await auth.currentUser.getIdToken();
          if(signal.aborted)return;
          const r = await fetch("/api/reply-voice",{
            method:"POST", signal, redirect:"error", cache:"no-store",
            headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
            body:JSON.stringify({text,expires:ticket.expires,signature:ticket.signatures[index],timing:true})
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
          cache.set(id,{buffer,alignment:audio.alignment||null});
        }
        if(signal.aborted)return;
        const who=prefix==="cs"||el("question")?"CUSTOMER SERVICE":"PROF AVATAR";
        const {buffer,alignment}=cache.get(id);
        let lip=null, timer, abandoned=false;
        if(video){
          note.textContent=msg(5);
          try{
            lip=await Promise.race([
              import((video.currentSrc||video.getAttribute("src")||video.querySelector("source")?.getAttribute("src")||"").includes("Customer-Service-Lipsync")
                ? "/lipsync/bss-customer-live-v10.mjs?v=10" : "/lipsync/bss-lipsync-v8.mjs?v=8")
                .then(m=>m.prepareLipSync(video,buffer,signal,{alignment,language:language()}))
                .then(ready=>{if(abandoned||signal.aborted){ready.destroy();throw Error("Lip sync preparation abandoned")}return ready}),
              new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Lip sync preparation timeout")),8000)})
            ]);
          }catch{abandoned=true}finally{clearTimeout(timer)}
        }
        if(signal.aborted){lip?.destroy();return}
        const synced=await startMotion(signal,lip);
        if(signal.aborted){lip?.destroy();return}
        note.textContent=who+({ht:" AP PALE",fr:" PARLE",en:" IS SPEAKING"}[language()]||" AP PALE")+
          (video&&!synced?({ht:" — Senkronizasyon bouch pa disponib",fr:" — Synchronisation labiale indisponible",en:" — Lip sync unavailable"}[language()]||" — Senkronizasyon bouch pa disponib"):"");
        const source=ctx.createBufferSource();
        source.buffer=buffer;
        source.connect(ctx.destination);
        await new Promise(resolve=>{
          const finish=()=>{
            signal.removeEventListener("abort",finish);
            if(!signal.aborted) pauseMotion();
            resolve();
          };
          source.onended=finish;
          signal.addEventListener("abort",finish,{once:true});
          const at=ctx.currentTime+.045;
          if(synced)lip.setClock(ctx,at);
          source.start(at);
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
