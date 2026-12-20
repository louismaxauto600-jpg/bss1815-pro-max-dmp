import {createHmac,hkdfSync} from 'node:crypto';
const clips={prof:'Prof-Avatar-Lipsync',service:'Customer-Service-Lipsync'};
const api='https://api.elevenlabs.io/v1/lipsync';
const limit=()=>process.env.ELEVENLABS_LIPSYNC_ENABLED==='true' && /^[1-9]\d{0,2}$/.test(process.env.LIPSYNC_MAX_CLIPS_PER_DAY||'') ? Number(process.env.LIPSYNC_MAX_CLIPS_PER_DAY):0;
function sign(...fields){
 const key=hkdfSync('sha256',process.env.ELEVENLABS_API_KEY,'BSS1815','lip-v1',32);
 return createHmac('sha256',key).update(JSON.stringify(fields)).digest('base64url');
}
export function plan(uid,avatar,audio){
 if(!limit()||!Object.hasOwn(clips,avatar)||audio?.format!=='pcm_s16le'||audio.sampleRate!==24000||audio.channels!==1)return [];
 const pcm=Buffer.from(audio.data,'base64'), parts=[],expires=Date.now()+900000;
 if(!pcm.length||pcm.length%2)return [];
 for(let start=0;start<pcm.length;){
   let end=pcm.length;
   if(end-start>475200){
     let best=Infinity;
     for(let i=start+379200;i<=start+475200;i+=960){
       let sum=0;
       for(let j=i-960;j<i;j+=2)sum+=Math.abs(pcm.readInt16LE(j));
       if(sum<=best){best=sum;end=i}
     }
   }
   const data=pcm.subarray(start,end).toString('base64');
   parts.push({start,end,avatar,expires,signature:sign(uid,avatar,expires,data)});
   start=end;
 }
 return parts;
}
function wav(pcm){
 const h=Buffer.alloc(44);
 h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);
 h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);
 h.writeUInt32LE(24000,24);h.writeUInt32LE(48000,28);h.writeUInt16LE(2,32);
 h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);
 return new Blob([h,pcm],{type:'audio/wav'});
}
export async function run(uid,{avatar,data,expires,signature},store){
 if(!limit()||!Number.isSafeInteger(expires)||expires<=Date.now()||!Object.hasOwn(clips,avatar)||
 typeof signature!=='string'||!/^[\w-]{43}$/.test(signature))throw Error();
 const key='job/'+signature;
 const owner=sign(uid,avatar,expires,signature);
 let record=await store.get(key,{type:'json'});
 const opts={headers:{'xi-api-key':process.env.ELEVENLABS_API_KEY},signal:AbortSignal.timeout(16000),redirect:'error'};
 let result;
 if(!record){
   if(typeof data!=='string'||data.length>640000||signature!==sign(uid,avatar,expires,data))throw Error();
   const day=new Date().toISOString().slice(0,10);
   if(!(await store.setJSON(key,{owner},{onlyIfNew:true})).modified)return {pending:true};
   let slot=false;
   for(let i=0;i<limit();i++){
     if((await store.set('budget/'+day+'/'+i,'1',{onlyIfNew:true})).modified){slot=true;break}
   }
   if(!slot){await store.setJSON(key,{owner,failed:true});throw Error()}
   const body=new FormData();
   body.set('video_url','https://bss1815pro-maxdmp.com/'+clips[avatar]+'.mp4');
   body.set('audio_file',wav(Buffer.from(data,'base64')),'reply.wav');
   body.set('model_id','eleven_lipsync_v1');
   const r=await fetch(api,{...opts,method:'POST',body});
   if(!r.ok){await store.setJSON(key,{owner,failed:true});const x=await r.json().catch(()=>({}));const why=x.detail?.status||x.detail?.code||x.code;throw Object.assign(Error(),{status:r.status,reason:/^[a-z_]{3,60}$/.test(why||'')?why:undefined})}
   result=await r.json();
   if(!/^[\w-]{1,200}$/.test(result.lipsync_id||''))throw Error();
   await store.setJSON(key,{owner,id:result.lipsync_id});
 }else{
   if(record.owner!==owner||record.failed)throw Error();
   if(!record.id)return {pending:true};
   const r=await fetch(api+'/'+record.id,opts);
   if(r.status===429)return {pending:true};
   if(!r.ok)throw Error();
   result=await r.json();
 }
 if(result.status==='completed' && new URL(result.outputs.synced_video).protocol==='https:')return {url:result.outputs.synced_video};
 if(['queued','preparing','processing'].includes(result.status))return {pending:true};
 throw Error();
}
