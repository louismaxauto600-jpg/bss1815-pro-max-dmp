// Customer Service: use actual character timing for visible articulations,
// not every written consonant as a separate exaggerated mouth pose.
import {FRAME_STEP,stableSchedule,sustainedSilence,textUnits,validateAlignment} from "./bss-visemes.mjs?v=7";
const vowel=/^[aeiouyàâäéèêëîïôöòùûüœæw]/iu;
const articulates=/^[bfmpv]/iu;
export function customerTimeline(alignment,buffer,language="ht",acoustic=null){
  const valid=validateAlignment(alignment,buffer.duration), units=textUnits(alignment,buffer.duration,language);
  if(!valid||!units.length)return null;
  const {c,s,e}=valid, events=[];
  // Capture digits and symbols via audio; the other units retain provider times.
  let index=0;
  for(const u of units){
    while(index<s.length-1&&s[index]<u.start-.001)index++;
    const char=(c[index]||"").toLowerCase();
    const next=(c[index+1]||"").toLowerCase();
    const isVisible=u.bilabial||articulates.test(char)||vowel.test(char)||
      (char==="c"&&next==="h")||(char==="s"&&next==="h");
    if(isVisible&&(language==="ht"||u.strong||u.bilabial))
      events.push({...u,visible:true});
  }
  const samples=buffer.getChannelData(0),rate=buffer.sampleRate;
  const count=Math.ceil(buffer.duration/FRAME_STEP),energy=[];
  for(let n=0;n<count;n++){
    const t=n*FRAME_STEP,a=Math.max(0,Math.floor((t-.025)*rate)),b=Math.min(samples.length,Math.ceil((t+.025)*rate));
    let sq=0;for(let i=a;i<b;i++)sq+=samples[i]*samples[i];energy.push(Math.sqrt(sq/Math.max(1,b-a)));
  }
  const quant=[...energy].sort((a,b)=>a-b),p=quant[Math.floor((count-1)*.95)]||.01,floor=Math.max(.0012,Math.min(.0045,p*.02));
  const paused=sustainedSilence(energy,floor,6),labels=[],locked=[];
  let i=0;
  for(let n=0;n<count;n++){
    const t=n*FRAME_STEP;
    while(i<events.length&&events[i].end<t-.001)i++;
    const event=events[i],prev=events[i-1],current=event&&event.start<=t+.001?event:null;
    const upcomingSeal=event?.bilabial&&event.start-t<=.018&&event.end>t;
    if(paused[n]||upcomingSeal||current?.bilabial){
      labels.push("closed");locked.push(true);continue;
    }
    locked.push(false);
    if(current){labels.push(current.shape);continue;}
    // Tongue consonants are co-articulated with adjacent vowels. This avoids
    // changing to a smile/teeth flash for every N, L, R, D, T or K.
    const before=prev&&!prev.bilabial&&t-prev.end<=.085?prev:null;
    const after=event&&!event.bilabial&&event.start-t<=.085?event:null;
    if(before||after){
      labels.push(before&&after?(t-before.end<=event.start-t?before.shape:after.shape):(before||after).shape);
      continue;
    }
    // For numbers, abbreviations and ambiguous/unmapped sounds, prefer the
    // observed acoustic class. Never close an otherwise voiced syllable.
    const guess=acoustic?.frames[n];
    if(guess&&guess!=="closed"){labels.push(guess);continue;}
    // A small opening during unclassified speech, not rapid open/closed toggles.
    const level=(energy[n-1]||energy[n])+energy[n]+(energy[n+1]||energy[n]);
    labels.push(level/3>p*.45?"open":"mid");
  }
  return {...stableSchedule(labels,locked,4),events:events.length,mode:"cs-coarticulated-v8"};
}
