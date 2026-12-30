import {verify} from "node:crypto";
import central from "../lib/central-ai-core.js";
const project="briyant-soley-signo-1815";
const url="https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let keys, until=0;
async function member(header){
  if(!header || header.length>8192 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(header)) return false;
  const [h,b,s]=header.slice(7).split(".");
  const parse=x=>JSON.parse(Buffer.from(x,"base64url").toString());
  let meta,c;
  try{meta=parse(h);c=parse(b)}catch{return false}
  const now=Date.now()/1000;
  if(meta?.alg!=="RS256" || typeof meta.kid!=="string" ||
     c?.aud!==project || c.iss!=="https://securetoken.google.com/"+project ||
     typeof c.sub!=="string" || !c.sub || c.sub.length>128 || c.email_verified!==true ||
     !Number.isInteger(c.exp) || c.exp<=now || !Number.isInteger(c.iat) || c.iat>now ||
     !Number.isInteger(c.auth_time) || c.auth_time>now) return false;
  if(now>=until){
    const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!r.ok) throw Error();
    keys=await r.json();
    until=now+Math.min(3600,Number(r.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1]||60));
  }
  return Object.hasOwn(keys,meta.kid) && verify("RSA-SHA256",Buffer.from(h+"."+b),keys[meta.kid],Buffer.from(s,"base64url"));
}
export const config={path:"/api/reply-voice",rateLimit:{windowLimit:8,windowSize:60,aggregateBy:["ip","domain"]}};
export default async function handle(request){
  const headers={"Content-Type":"application/json","Cache-Control":"private, no-store"};
  const error=status=>new Response('{"success":false}',{status,headers});
  if(request.method!=="POST") return error(405);
  if(request.headers.get("origin") && request.headers.get("origin")!==new URL(request.url).origin) return error(403);
  try{
    if(!await member(request.headers.get("authorization"))) return error(401);
    const data=await request.json().catch(()=>null);
    if(typeof data?.text!=="string" || data.text.length>700 || !central.validReply(data))return error(400);
    const result=await central.renderReply({text:data.text,timing:data.timing===true},headers);
    return new Response(result.body,{status:result.statusCode,headers});
  }catch{return error(503)}
}
