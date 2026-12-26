"use client"
import {useRef,useState,useEffect} from 'react'
import {connect} from './browser'
export default function SessionBar(){
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null)
 const [on,set]=useState(false)
 useEffect(()=>{const disable=()=>document.querySelectorAll('input:not([autocomplete]),textarea:not([autocomplete]),form:not([autocomplete])').forEach(e=>e.setAttribute('autocomplete','off'));disable();const obs=new MutationObserver(disable);obs.observe(document.body,{childList:true,subtree:true});return ()=>obs.disconnect()},[])
 return <div style={{background:'#103734',color:'white',display:'flex',justifyContent:'center',gap:12,alignItems:'center',padding:'7px 10px',fontSize:13,flexWrap:'wrap'}}>
 <span>Private session · Reload clears data</span>
 <button style={{background:'#c6f6df',color:'#103734',borderRadius:16,padding:'4px 12px'}} onClick={()=>dialog.current?.showModal()}>{on?'Sarvam key set':'Optional AI key'}</button>
 <button style={{color:'white',background:'transparent',border:0}} onClick={()=>{if(confirm('Clear this tab’s data and key?'))location.replace('/undiyal/')}}>End session</button>
 <dialog ref={dialog} style={{margin:'auto',width:'min(420px,92vw)',padding:24,borderRadius:18,border:0,fontSize:16,lineHeight:1.5}} onClose={()=>{if(input.current)input.current.value=''}}>
 <h2>Sarvam AI · optional</h2><p>Your ledger stays in this tab. AI features send relevant input directly to Sarvam, including audio, questions, merchant hints, category labels or financial summaries. Sarvam’s data policies apply. Avoid personal details.</p>
 <p>Use a temporary key you control. Don’t let your browser save it. Downloaded backups remain on your device.</p>
 <input ref={input} style={{width:'100%',margin:'14px 0'}} type="password" placeholder="Sarvam API key" autoComplete="off"/>
 <button onClick={()=>{const key=input.current!.value.trim();if(!key)return;connect(key);set(true);dialog.current?.close()}}>Use for this tab</button>
 {on&&<button onClick={()=>{connect('');set(false);dialog.current?.close()}}>Disconnect</button>}
 <button onClick={()=>dialog.current?.close()}>Cancel</button></dialog></div>
}