importScripts('./assist.js');
importScripts('./wasm_exec.js');
self.sessionKey="";
self.finish=(id,status,body)=>postMessage({id,status,body});
const go=new Go();
const ready=fetch("./engine.wasm").then(r=>r.arrayBuffer()).then(bytes=>WebAssembly.instantiate(bytes,go.importObject)).then(({instance})=>{go.run(instance)});
onmessage=async({data:d})=>{
 if(d.key!==undefined){self.sessionKey=d.key;return}
 if(["prism","mayura","dictate"].includes(d.path)){
  try{self.finish(d.id,200,JSON.stringify(await assist(d.path,d.bytes,self.sessionKey)))}
  catch(e){self.finish(d.id,422,e.message||"Sarvam is unavailable. Try again.")}
  return
 }
 try{await ready;self.dispatch(d.id,d.path,d.bytes,d.method)}
 catch{self.finish(d.id,422,"Could not start the private engine. Please reload.")}
};