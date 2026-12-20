import {createHash} from 'node:crypto';
import {getStore} from '@netlify/blobs';
import {plan,run} from '../lib/lips.mjs';
import central from './central-ai.js';
export default async function test(req){
 const deny=()=>new Response(null,{status:404});
 if(req.method!=='POST'||Date.now()>Number('1797761100707')||
  createHash('sha256').update(req.headers.get('authorization')||'').digest('hex')!=='986dd0ec61c0feb305e587c7e5baa38dce2b072d78d13fa2b004483116f2cde6')return deny();
 const avatar=await req.text(); if(avatar==='check')return Response.json({ready:true});
 if(!['prof','service'].includes(avatar))return deny();
 const out=data=>Response.json(data,{headers:{'Cache-Control':'private,no-store'}});
 if(process.env.ELEVENLABS_VOICE_ID!=='wiyskUVLAs33lrFT4z4v')return out({error:'voice'});
 const store=getStore({name:'private-check-dd6dba5eddcf',consistency:'strong'});
 process.env.ELEVENLABS_LIPSYNC_ENABLED='true';
 process.env.LIPSYNC_MAX_CLIPS_PER_DAY='2';
 let step='storage';
 try{
   const previous=await store.get(avatar,{type:'json'});
   if(previous?.signature)return out(await run('private',previous,store));
   if(!(await store.setJSON(avatar,{started:true},{onlyIfNew:true})).modified)return out({pending:true});
   step='voice';
   const text=avatar==='prof'?'De plis de egal kat.':'Bonjou, kijan mwen ka ede w?';
   const result=await central.renderReply({text},{});
   const parts=plan('private',avatar,JSON.parse(result.body).audio);
   if(parts.length!==1)return out({error:step});
   step='lipsync';
   const status=await run('private',{...parts[0],data:JSON.parse(result.body).audio.data},store);
   await store.setJSON(avatar,parts[0]);
   return out(status);
 }catch(e){return out({error:step,code:e.status||0,reason:e.reason})}
}
