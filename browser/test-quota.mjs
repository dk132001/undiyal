import test from 'node:test';
import assert from 'node:assert/strict';
import reserve from './api/_quota.js';
Object.assign(process.env,{VERCEL:'1',QUOTA_SECRET:'q'.repeat(36),UPSTASH_REDIS_REST_URL:'https://test.upstash.io',UPSTASH_REDIS_REST_TOKEN:'unit'});
const call=(ip='192.0.2.1',route='/v2/chat/completions',bytes=7)=>reserve({headers:{'x-vercel-forwarded-for':ip}},route,Buffer.alloc(bytes,65));
const db=new Map();
global.fetch=async (_,init)=>{
 assert(!init.body.includes('192.0.2.')&&!init.body.includes('AAAAAAA'));
 const [,script,n,...args]=JSON.parse(init.body);
 assert(script.includes('INCRBY'));
 const next=new Map();
 for(let i=0;i<n;i++){
  const value=(db.get(args[i])||0)+args[n+i*3];
  if(value>args[n+i*3+1])return Response.json({result:0});
  next.set(args[i],value);
 }
 for(const [k,v] of next)db.set(k,v);
 return Response.json({result:1});
};
test('limits survive independent requests and fail closed',async()=>{
 await assert.rejects(call('invalid'));
 for(let i=0;i<6;i++)await call();
 await assert.rejects(call(),{status:429});
 for(const key of db.keys())if(key.includes('minute:'))db.delete(key);
 for(let i=0;i<4;i++)await call();
 await assert.rejects(call(),{status:429});
 for(let i=0;i<5;i++)await call('192.0.2.2','/speech-to-text',32000*60);
 await assert.rejects(call('192.0.2.2','/v2/dictate',100),{status:429});
 const key=[...db.keys()].find(k=>k.includes('month:'));
 db.set(key,19999);
 await assert.rejects(call('192.0.2.3'),{status:429});
 global.fetch=async()=>Response.json({error:'offline'});
 await assert.rejects(call(),/Limits unavailable/);
});
