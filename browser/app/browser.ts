let worker:Worker|undefined,seq=0
const pending=new Map<number,(r:Response)=>void>()
function engine(){
 if(!worker){
 worker=new Worker('/undiyal/session-worker.js?v=3')
 worker.onmessage=({data:d})=>pending.get(d.id)?.(new Response(d.body,{status:d.status}))
 worker.onerror=()=>{for(const f of pending.values())f(new Response('Private engine unavailable. Reload to retry.',{status:422}))}
 }
 return worker
}
let active=false
export const connected=()=>active
export function connect(key:string){active=!!key;engine().postMessage({key})}
const values=new Map<string,string>()
export const memory={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)}
if(typeof window!=='undefined'){
 window.addEventListener('pagehide',()=>{worker?.terminate();values.clear();document.body.replaceChildren()})
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
}
async function scan(body:BodyInit){
 const base=location.origin+'/undiyal/ocr/'
 const w=window as any
 if(!w.Tesseract)await new Promise<void>((ok,no)=>{const s=document.createElement('script');s.src=base+'tesseract.min.js';s.onload=()=>ok();s.onerror=no;document.head.append(s)})
 const t=await w.Tesseract.createWorker('eng',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.slice(0,-1),cacheMethod:'none',workerBlobURL:false})
 try{const img=Uint8Array.from(atob(JSON.parse(String(body)).dataBase64.split(',').pop()),c=>c.charCodeAt(0));const result=await t.recognize(new Blob([img]));return Response.json({ocrAvailable:true,text:result.data.text})}finally{await t.terminate()}
}
export async function sessionFetch(path:string,body?:BodyInit){
 if(path==='import/ocr'&&body)return scan(body)
 const bytes=new Uint8Array(await new Response(body).arrayBuffer()),id=++seq
 const w=engine()
 return new Promise<Response>(done=>{
 const timer=setTimeout(()=>pending.get(id)?.(new Response('Request timed out. Check your session before retrying.',{status:422})),90000)
 pending.set(id,r=>{clearTimeout(timer);pending.delete(id);done(r)})
 w.postMessage({id,path,bytes,method:body===undefined?'GET':'POST'},[bytes.buffer])
 })
}
export async function askService<T>(path:"prism"|"mayura"|"dictate",payload:object):Promise<T>{
 if(!active)throw Error("Open Optional AI key at the top of the page to connect Sarvam.")
 const res=await sessionFetch(path,payload instanceof Blob?payload:JSON.stringify(payload))
 if(!res.ok)throw Error(await res.text())
 return res.json()
}
