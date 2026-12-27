// BSS1815 — stable mouth poses guided by the actual TTS character timeline.
// This is a conservative grapheme-to-mouth approximation, not a phoneme model.
export const FRAME_STEP=1/60;
// Low energy for a few audio frames is common inside speech. Treat only
// sustained gaps and actual signal edges as silence; closures for /m,b,p/
// are scheduled separately by the original character alignment.
export function sustainedSilence(energy,floor,minimum=6){
  const silent=energy.map(e=>e<=floor),paused=new Array(energy.length).fill(false);
  for(let i=0;i<silent.length;){
    if(!silent[i]){i++;continue}
    let j=i+1;while(j<silent.length&&silent[j])j++;
    if(j-i>=minimum||i===0||j===silent.length)paused.fill(true,i,j);
    i=j;
  }
  return paused;
}
const vowels=new Set(["open","wide","mid","openRound","pucker","round"]);
const single={
  a:"open","à":"open","â":"open",e:"mid","é":"mid","è":"wide","ê":"mid","ë":"mid",
  i:"wide","î":"wide","ï":"wide",y:"wide",o:"openRound","ò":"openRound","ô":"openRound",
  u:"pucker","ù":"pucker","û":"pucker","ü":"pucker",w:"pucker",
  p:"closed",b:"closed",m:"closed",f:"teeth",v:"teeth",s:"teeth",z:"teeth",
  t:"narrow",d:"narrow",n:"narrow",l:"narrow",r:"narrow",k:"mid",g:"mid",
  c:"mid",q:"mid",j:"round",x:"teeth",h:"mid","ç":"teeth"
};
const patterns={
  ht:[["ch","round"],["ou","pucker"],["an","open"],["en","wide"],["on","openRound"],["ng","narrow"]],
  fr:[["eau","openRound"],["oeu","pucker"],["œu","pucker"],["ain","wide"],["ein","wide"],["oin","openRound"],["ou","pucker"],["oi","openRound"],["au","openRound"],["eu","pucker"],["ai","mid"],["ei","mid"],["an","open"],["en","open"],["on","openRound"],["in","wide"],["un","mid"],["ch","round"],["ph","teeth"],["gn","narrow"],["qu","mid"]],
  en:[["sh","round"],["ch","round"],["ph","teeth"],["oo","pucker"],["ee","wide"],["th","narrow"],["ck","mid"],["ng","narrow"]]
};
const shapeSafe=x=>["closed","open","wide","mid","round","narrow","pucker","openRound","teeth"].includes(x);
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
function runs(labels){
  const out=[];
  for(let i=0;i<labels.length;i++){
    if(i&&labels[i]===labels[i-1])out[out.length-1].end=i+1;
    else out.push({start:i,end:i+1,shape:labels[i]});
  }
  return out;
}
// Remove single-frame reversals. Keep explicit bilabial closures and real
// silences. Never change time scale or start a second audio playback.
export function stableSchedule(labels,locked=[],minimum=3){
  const frames=labels.map(x=>shapeSafe(x)?x:"closed");
  for(let pass=0;pass<3;pass++){
    const rr=runs(frames);
    for(let i=0;i<rr.length;i++){
      const r=rr[i],count=r.end-r.start;
      if(count>=minimum||locked.slice(r.start,r.end).some(Boolean))continue;
      const before=rr[i-1],after=rr[i+1];
      const target=before&&after?(before.shape===after.shape?before.shape:
        (before.end-before.start>=after.end-after.start?before.shape:after.shape)):before?.shape||after?.shape;
      if(target)frames.fill(target,r.start,r.end);
    }
  }
  const poses=frames.map(s=>[s,s,0]);
  const rr=runs(frames);
  // Short, bounded geometric morphs only on a real pose boundary.
  // Limit each transition to half of either neighboring hold.
  for(let i=1;i<rr.length;i++){
    const a=rr[i-1],b=rr[i],n=b.start;
    const aSealed=a.shape==="closed"&&locked.slice(a.start,a.end).some(Boolean);
    const bSealed=b.shape==="closed"&&locked.slice(b.start,b.end).some(Boolean);
    const from=aSealed?n:n-Math.min(4,Math.max(1,Math.floor((a.end-a.start)/2)));
    const to=bSealed?n-1:n+Math.min(3,Math.max(0,Math.floor((b.end-b.start-1)/2)));
    if(to<from)continue;
    for(let j=from;j<=to;j++){
      if(locked[j]&&frames[j]==="closed"){poses[j]=["closed","closed",0];continue}
      const mix=smooth((j-from+1)/(to-from+2));
      poses[j]=[a.shape,b.shape,mix];
    }
  }
  return {step:FRAME_STEP,frames,poses};
}
export function validateAlignment(alignment,duration){
  const c=alignment?.characters,s=alignment?.character_start_times_seconds,e=alignment?.character_end_times_seconds;
  if(!Array.isArray(c)||!Array.isArray(s)||!Array.isArray(e)||!c.length||c.length>3000||c.length!==s.length||s.length!==e.length)return null;
  let prev=-.001;
  for(let i=0;i<c.length;i++){
    if(typeof c[i]!=="string"||c[i].length>8||!Number.isFinite(s[i])||!Number.isFinite(e[i])||
      s[i]<-.001||s[i]<prev-.015||e[i]<s[i]-.001||e[i]>duration+.25)return null;
    prev=s[i];
  }
  return {c,s,e};
}
export function textUnits(alignment,duration,language="ht"){
  const data=validateAlignment(alignment,duration);if(!data)return [];
  const {c,s,e}=data,parts=patterns[language]||patterns.en,units=[];
  const letter=x=>/^[\p{L}\p{M}]+$/u.test(x);
  for(let i=0;i<c.length;){
    const raw=c[i],x=raw.toLowerCase().normalize("NFC");
    if(!letter(x)){i++;continue}
    let matched=null,span=1;
    for(const [letters,shape] of parts){
      // A digraph is never joined across a space or punctuation mark.
      let word="",n=0;
      while(i+n<c.length&&word.length<letters.length&&letter(c[i+n])){
        word+=c[i+n].toLowerCase().normalize("NFC");n++;
      }
      if(word===letters){matched=shape;span=n;break}
    }
    let shape=matched||single[x]||null;
    const isBilabial=shape==="closed"&&/^[bmp]$/.test(x);
    const endIndex=i+span-1;
    const end=Math.min(duration,Math.max(0,...e.slice(i,i+span)));
    const start=Math.max(0,s[i]);
    // French and English spelling is less phonetic; use audio estimates for
    // uncertain sounds. Only unambiguous visible articulations are forced.
    const strong=language==="ht"||isBilabial||/^[fv]$/.test(x)||
      (span>1&&["pucker","round","teeth"].includes(shape));
    if(shape&&end-start>=.010)units.push({start,end,shape,strong,bilabial:isBilabial});
    i=endIndex+1;
  }
  return units;
}
export function timelineFromText(alignment,buffer,language="ht",acoustic=null){
  const units=textUnits(alignment,buffer.duration,language);
  if(!units.length)return null;
  const samples=buffer.getChannelData(0),rate=buffer.sampleRate;
  const windowRms=t=>{
    const a=Math.max(0,Math.floor((t-.022)*rate)),b=Math.min(samples.length,Math.max(a+1,Math.floor((t+.022)*rate)));
    let sum=0;for(let i=a;i<b;i++)sum+=samples[i]*samples[i];
    return Math.sqrt(sum/Math.max(1,b-a));
  };
  const count=Math.ceil(buffer.duration/FRAME_STEP),labels=[],locked=[];
  const energy=[];for(let n=0;n<count;n++)energy.push(windowRms(n*FRAME_STEP));
  const sorted=[...energy].sort((a,b)=>a-b);
  const floor=Math.max(.0012,Math.min(.0045,(sorted[Math.floor((count-1)*.95)]||0)*.02));
  const paused=sustainedSilence(energy,floor,6);
  let idx=0;
  for(let n=0;n<count;n++){
    const t=n*FRAME_STEP;
    while(idx<units.length-1&&units[idx].end<t-.001)idx++;
    let u=units[idx];
    // Prepare a bilabial seal just before /p/, /b/, or /m/ is heard.
    const next=units[idx+1];
    if(next?.bilabial&&t>=next.start-.018&&t<next.end)u=next;
    if(u.start-t>.025||t-u.end>.028)u=null;
    const heard=!paused[n];
    let shape="closed",lock=false;
    if(u?.bilabial){shape="closed";lock=true}
    else if(!heard){shape="closed";lock=true}
    else if(u){
      shape=(u.strong||!acoustic)?u.shape:(acoustic.frames[n]||u.shape);
    }else if(acoustic){shape=acoustic.frames[n]||labels[n-1]||"closed"}
    else if(n&&heard){shape=labels[n-1]}
    labels.push(shapeSafe(shape)?shape:"closed");locked.push(lock);
  }
  const result=stableSchedule(labels,locked,4);
  return {...result,events:units.length,mode:"text-timed"};
}
