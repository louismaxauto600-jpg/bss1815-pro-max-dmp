// Continuous, audio-clocked blend weights. Each row is a convex combination
// of the original avatar's measured mouth geometries. No texture-cell jumps.
export const SHAPES=["closed","wide","open","round","mid","teeth","narrow","pucker","openRound"];
const shapeIndex=new Map(SHAPES.map((s,i)=>[s,i]));
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
const ease=x=>{x=clamp(x);return x*x*(3-2*x)};
export function makeMotion(voice){
  const {frames,step}=voice;
  if(!frames?.length||!(step>0))throw Error("Invalid articulation timeline");
  const length=frames.length,rows=new Float32Array(length*9);
  // A centered, compact 250 ms filter is precomputed. It has no playback lag
  // and suppresses tiny reversals without replaying older visual frames.
  const radius=Math.max(2,Math.round(.125/step)),kernel=[];
  for(let j=-radius;j<=radius;j++)kernel.push((1-Math.abs(j)/(radius+1))**2);
  for(let i=0;i<length;i++){
    let total=0;
    for(let j=-radius;j<=radius;j++){
      const n=i+j,w=kernel[j+radius],shape=n<0||n>=length?0:shapeIndex.get(frames[n])??0;
      rows[i*9+shape]+=w;total+=w;
    }
    for(let k=0;k<9;k++)rows[i*9+k]/=total;
  }
  // A soft closure envelope keeps actual bilabial and silence closures
  // readable. No forced one-frame snap: attack/release use the same clock.
  for(let start=0;start<length;){
    if(frames[start]!=="closed"){start++;continue}
    let end=start+1;while(end<length&&frames[end]==="closed")end++;
    const mid=(start+end-1)/2,half=Math.max(.5,(end-start-1)/2),ramp=Math.max(2,.120/step);
    for(let i=Math.max(0,Math.floor(start-ramp));i<Math.min(length,Math.ceil(end+ramp));i++){
      const amount=ease(1-Math.max(0,Math.abs(i-mid)-Math.max(0,half-.5))/ramp);
      if(amount<=0)continue;
      for(let k=1;k<9;k++)rows[i*9+k]*=1-amount;
      rows[i*9]=1-rows.subarray(i*9+1,i*9+9).reduce((a,b)=>a+b,0);
    }
    start=end;
  }
  return {step,length,rows,events:voice.events,mode:"continuous-"+voice.mode};
}
export function sampleMotion(motion,time,out=new Float32Array(9)){
  if(!Number.isFinite(time)||time<0||time>=motion.length*motion.step){out.fill(0);out[0]=1;return out}
  const x=time/motion.step,i=Math.floor(x),a=x-i;
  const j=Math.min(i+1,motion.length-1);
  for(let k=0;k<9;k++)out[k]=motion.rows[9*i+k]*(1-a)+motion.rows[9*j+k]*a;
  return out;
}
