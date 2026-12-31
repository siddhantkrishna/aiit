"use client";
import { useEffect,useState } from "react";
import { feeMoney,feeRequest } from "./FeePanel";
type Option={id:number;name:string;universityId?:number|null};
type Balance={universityId:number;courseId:number;academicYear:number;billed:number|string;collected:number|string;remitted:number|string;remittable:number|string};
type Remittance={id:number;universityId:number;courseId:number;academicYear:number;amountPaise:number;reference:string;remittedAt:string;notes:string};
type Data={universities:Option[];courses:Option[];balances:Balance[];remittances:Remittance[]};
const input="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
export default function UniversityRemittances(){
 const [data,setData]=useState<Data|null>(null);const [error,setError]=useState("");const [saved,setSaved]=useState("");const [busy,setBusy]=useState(false);
 const [form,setForm]=useState({universityId:"",courseId:"",academicYear:"1",amount:"",reference:"",remittedAt:new Date().toLocaleDateString("en-CA"),notes:""});
 async function load(){const next=await feeRequest("/api/admin/university-remittances");setData(next);}
 useEffect(()=>{load().catch(e=>setError(e instanceof Error?e.message:"Unable to load remittance ledger."));},[]);
 const filteredCourses=data?.courses.filter(c=>!c.universityId||String(c.universityId)===form.universityId)||[];
 const selected=data?.balances.find(b=>b.universityId===Number(form.universityId)&&b.courseId===Number(form.courseId)&&b.academicYear===Number(form.academicYear));
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");setSaved("");try{await feeRequest("/api/admin/university-remittances",form);setSaved("University remittance recorded and linked to its academic year.");setForm(v=>({...v,amount:"",reference:"",notes:""}));await load();}catch(x){setError(x instanceof Error?x.message:"Unable to save remittance.");}finally{setBusy(false);}}
 return <details className="rounded-xl border bg-white p-5"><summary className="cursor-pointer text-lg font-bold">University Remittances</summary>
 <p className="mt-2 text-sm text-slate-600">Track what AIIT has collected from students separately from what has actually been transferred to each university. Recording a remittance never changes a student payment receipt or balance.</p>
 {error&&<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{saved&&<p role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">{saved}</p>}
 {data&&<div className="mt-5 space-y-5">
  <form onSubmit={submit} className="grid gap-4 md:grid-cols-3">
   <label className="text-sm font-semibold">University<select className={input} required value={form.universityId} onChange={e=>setForm(v=>({...v,universityId:e.target.value,courseId:""}))}><option value="">Choose university</option>{data.universities.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <label className="text-sm font-semibold">Course<select className={input} required value={form.courseId} onChange={e=>setForm(v=>({...v,courseId:e.target.value}))}><option value="">Choose course</option>{filteredCourses.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <label className="text-sm font-semibold">Academic year<select className={input} value={form.academicYear} onChange={e=>setForm(v=>({...v,academicYear:e.target.value}))}>{Array.from({length:24},(_,i)=><option key={i+1} value={i+1}>Year {i+1}</option>)}</select></label>
   <div className="md:col-span-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{selected?<>Student fees collected: <strong>{feeMoney(Number(selected.collected))}</strong> · Already remitted: <strong>{feeMoney(Number(selected.remitted))}</strong> · Available to remit: <strong>{feeMoney(Number(selected.remittable))}</strong></>: "No annual fee collections are available for this selection yet."}</div>
   <label className="text-sm font-semibold">Remittance amount (INR)<input className={input} type="number" min="0.01" step="0.01" required value={form.amount} onChange={e=>setForm(v=>({...v,amount:e.target.value}))}/></label>
   <label className="text-sm font-semibold">Bank / university receipt reference<input className={input} required minLength={5} value={form.reference} onChange={e=>setForm(v=>({...v,reference:e.target.value}))}/></label>
   <label className="text-sm font-semibold">Date remitted<input className={input} type="date" required value={form.remittedAt} onChange={e=>setForm(v=>({...v,remittedAt:e.target.value}))}/></label>
   <label className="text-sm font-semibold md:col-span-3">Notes / supporting reference<textarea className={input} required minLength={10} value={form.notes} onChange={e=>setForm(v=>({...v,notes:e.target.value}))}/></label>
   <div className="md:col-span-3"><button disabled={busy||!selected||Number(selected.remittable)<=0} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy?"Saving...":"Record university remittance"}</button></div>
  </form>
  <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="py-3 text-left font-bold">Academic-year collection and remittance balances</caption><thead><tr>{["University","Course","Year","Student collections","Remitted","Available"].map(x=><th className="border-b p-2" key={x}>{x}</th>)}</tr></thead><tbody>{data.balances.map(b=><tr className="border-b" key={`${b.universityId}-${b.courseId}-${b.academicYear}`}><td className="p-2">{data.universities.find(x=>x.id===b.universityId)?.name||b.universityId}</td><td className="p-2">{data.courses.find(x=>x.id===b.courseId)?.name||b.courseId}</td><td className="p-2">{b.academicYear}</td><td className="p-2">{feeMoney(Number(b.collected))}</td><td className="p-2">{feeMoney(Number(b.remitted))}</td><td className="p-2 font-semibold">{feeMoney(Number(b.remittable))}</td></tr>)}</tbody></table></div>
  <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="py-3 text-left font-bold">Recorded university transfers</caption><thead><tr>{["Date","University","Course","Year","Amount","Reference"].map(x=><th className="border-b p-2" key={x}>{x}</th>)}</tr></thead><tbody>{data.remittances.map(r=><tr key={r.id} className="border-b"><td className="p-2">{r.remittedAt}</td><td className="p-2">{data.universities.find(x=>x.id===r.universityId)?.name||r.universityId}</td><td className="p-2">{data.courses.find(x=>x.id===r.courseId)?.name||r.courseId}</td><td className="p-2">{r.academicYear}</td><td className="p-2">{feeMoney(r.amountPaise)}</td><td className="p-2">{r.reference}</td></tr>)}</tbody></table></div>
 </div>}</details>;
}