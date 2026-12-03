'use client';
import {useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import type {MealLog} from '@/lib/log';
type GoalState=Awaited<ReturnType<MealLog['getGoals']>>;
const keys=['calories','protein_g','carbs_g','fat_g'] as const;
export default function GoalDialog({goals,onClose,onSaved}:{goals:GoalState;onClose:()=>void;onSaved:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),requestId=useRef(crypto.randomUUID());
 const [values,setValues]=useState(()=>Object.fromEntries(keys.map(k=>[k,goals.active?.[k]?.toString()??''])) as Record<typeof keys[number],string>);
 const [notes,setNotes]=useState(goals.active?.notes??''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{dialog.current?.showModal();},[]);
 async function save(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{
  const targets=Object.fromEntries(keys.map(k=>[k,values[k]===''?null:Number(values[k])]));
  const r=await fetch('/api/log',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'set_goals',arguments:{effective_date:goals.date,expected_version:goals.version_for_date,request_id:requestId.current,targets,notes}})});
  const result=await r.json() as {error?:string};if(!r.ok)throw new Error(result.error??'Could not save goals.');onSaved();
 }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault();else onClose();}}><div className="modal-top"><div><p className="eyebrow">MAKE IT YOURS</p><h2>Your daily goals</h2></div><button className="icon" aria-label="Close goals" disabled={busy} onClick={onClose}><X size={21}/></button></div><p className="form-help">Apply from <strong>{goals.date}</strong> onward, until your next goal change. Leave a target blank to keep it unset.</p><form onSubmit={save}><fieldset disabled={busy}><div className="goal-inputs">{keys.map(k=><label key={k}>{k==='calories'?'Calories (kcal)':k==='protein_g'?'Protein (g)':k==='carbs_g'?'Carbs (g)':'Fat (g)'}<input type="number" min={k==='calories'?1:0} max={k==='calories'?20000:5000} step={k==='calories'?1:0.1} value={values[k]} placeholder="Not set" onChange={e=>{requestId.current=crypto.randomUUID();setValues(v=>({...v,[k]:e.target.value}));}}/></label>)}</div><label>Preferences & goal notes<textarea maxLength={2000} value={notes} placeholder="e.g. Vegetarian, peanut allergy, quick weekday lunches" onChange={e=>{requestId.current=crypto.randomUUID();setNotes(e.target.value);}}/></label></fieldset><p className="form-help">Need help choosing? Ask Meal Log in ChatGPT to discuss your goals and save targets with you.</p>{error&&<p role="alert" className="form-error">{error}</p>}<button className="primary full" disabled={busy}>{busy?'Saving…':'Save daily goals'}</button></form></dialog>;
}
