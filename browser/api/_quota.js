import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

// One atomic reservation across instances. No refunds on upstream failure.
const script = `
for i,key in ipairs(KEYS) do
 local used = tonumber(redis.call('GET',key) or '0')
 if used + tonumber(ARGV[3*i-2]) > tonumber(ARGV[3*i-1]) then return 0 end
end
for i,key in ipairs(KEYS) do
 redis.call('INCRBY',key,ARGV[3*i-2])
 redis.call('EXPIRE',key,ARGV[3*i])
end
return 1`;

export default async function reserve(req,path,body) {
 const env=process.env;
 const url=env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
 const token=env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
 const ip=req.headers['x-vercel-forwarded-for'];
 if(env.VERCEL !== '1' || !isIP(ip) || !/^https:\/\/[a-z0-9.-]+\.upstash\.io\/?$/i.test(url) || !token || !env.QUOTA_SECRET || env.QUOTA_SECRET.length<32) throw Error('Limits unavailable');
 const now=Date.now(), day=new Date(now+19800000).toISOString().slice(0,10);
 const id=createHmac('sha256',env.QUOTA_SECRET).update(day+'|'+ip).digest('hex').slice(0,32);
 const audio=path==='/speech-to-text'||path==='/v2/dictate';
 const seconds=audio?Math.ceil(body.length/32000):0;
 // Estimated paise, not a provider billing guarantee. Reserve at least 1 rupee.
 let cost=100;
 if(path==='/text-to-speech'||path==='/translate'){
   const d=JSON.parse(body);
   cost=Math.max(cost,Math.ceil((d.input||d.text).length*0.4));
 }
 if(path==='/v2/systemone')cost=500;
 const rules=[
 ['minute:'+id+':'+Math.floor(now/60000),1,6,120],
 ['requests:'+id,1,40,86400],
 ['voice:'+id,seconds,300,86400],
 ['questions:'+id,path==='/v2/chat/completions'||path==='/v2/systemone'?1:0,10,86400],
 ['month:'+day.slice(0,7),cost,20000,2764800]
 ].filter(r=>r[1]>0);
 const reply=await fetch(url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000),
 headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
 body:JSON.stringify(['EVAL',script,rules.length,...rules.map(r=>'{undiyal}:'+r[0]),...rules.flatMap(r=>r.slice(1))])});
 if(!reply.ok)throw Error('Limits unavailable');
 const {result}=await reply.json();
 if(result===0)throw Object.assign(Error('Limit reached'),{status:429});
 if(result!==1)throw Error('Limits unavailable');
}
