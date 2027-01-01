"use client";
import { useState } from "react";
import { feeRequest } from "./FeePanel";
type Preview={source:string;version:string;summary:{totalCourses:number;universities:number;annualFeeSchedules:number;referenceOnly:number;reviewRequired:number;emptySheets:string[]};universities:Array<{key:string;name:string}>;annualFeeWarning:string;oneTimeWarning:string};
type Result={universitiesCreated:number;coursesCreated:number;coursesMatched:number;coursesUpdated:number;feeConfigurationsCreated:number;existingAnnualConfigurations:number;referenceOnly:number;reviewRequired:number;conflictingConfigurations:number;skippedCourses:number;courseConflicts:string[];universityConflicts:string[]};
export default function WorkbookCourseFeeImport(){
 const [preview,setPreview]=useState<Preview|null>(null);const [result,setResult]=useState<Result|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 async function loadPreview(){setBusy(true);setError("");setResult(null);try{setPreview(await feeRequest("/api/admin/payments/import-course-workbook"));}catch(e){setError(e instanceof Error?e.message:"Unable to preview workbook.");}finally{setBusy(false);}}
 async function importWorkbook(){if(!preview||!window.confirm("Import the 248 course entries and validated annual fee schedules? Existing annual fee versions will not be overwritten. No fee will be payable until Accounts sets due dates."))return;setBusy(true);setError("");setResult(null);try{const data=await feeRequest("/api/admin/payments/import-course-workbook",{confirm:true});setResult(data.result);setPreview(null);}catch(e){setError(e instanceof Error?e.message:"Workbook import failed.");}finally{setBusy(false);}}
 return <section className="space-y-4 rounded-xl border bg-white p-5">
  <div><p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Bulk course catalogue</p><h2 className="mt-1 text-lg font-bold text-slate-900">Import all courses and university fee schedules</h2><p className="mt-2 text-sm text-slate-600">Source: ALL COURSE LIST WITH FEES STRUCTURE.xlsx. Import matches existing records, creates missing courses and preserves existing annual fee versions.</p></div>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {preview&&<div className="space-y-4 rounded-lg border bg-slate-50 p-4">
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div><p className="text-xs text-slate-500">Course entries</p><p className="text-2xl font-bold">{preview.summary.totalCourses}</p></div>
    <div><p className="text-xs text-slate-500">Universities</p><p className="text-2xl font-bold">{preview.summary.universities}</p></div>
    <div><p className="text-xs text-slate-500">Annual fee schedules</p><p className="text-2xl font-bold">{preview.summary.annualFeeSchedules}</p></div>
    <div><p className="text-xs text-slate-500">Reference only</p><p className="text-2xl font-bold">{preview.summary.referenceOnly}</p></div>
   </div>
   <p className="text-sm text-slate-700">{preview.summary.reviewRequired} fee entries require manual review. Empty sheets skipped: {preview.summary.emptySheets.join(", ")}.</p>
   <p className="text-sm text-amber-900">{preview.annualFeeWarning}</p><p className="text-sm text-amber-900">{preview.oneTimeWarning}</p>
   <ul className="list-disc pl-5 text-sm text-slate-700">{preview.universities.map(x=><li key={x.key}>{x.name}</li>)}</ul>
   <button type="button" disabled={busy} onClick={()=>void importWorkbook()} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy?"Importing...":"Confirm and import workbook"}</button>
  </div>}
  {result&&<div role="status" className="space-y-2 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">
   <p className="font-semibold">Workbook import completed.</p><p>{result.universitiesCreated} universities created · {result.coursesCreated} courses created · {result.coursesMatched} matched · {result.coursesUpdated} enriched.</p>
   <p>{result.feeConfigurationsCreated} annual schedules created · {result.existingAnnualConfigurations} already present · {result.referenceOnly} reference-only · {result.reviewRequired} review-required.</p>
   {result.conflictingConfigurations>0&&<p>{result.conflictingConfigurations} differing annual fee versions were preserved.</p>}{result.skippedCourses>0&&<p>{result.skippedCourses} courses skipped due to mapping conflicts.</p>}
   {result.courseConflicts.length>0&&<details><summary className="cursor-pointer font-semibold">Course / fee conflicts ({result.courseConflicts.length})</summary><ul className="mt-2 list-disc pl-5">{result.courseConflicts.map((x,i)=><li key={i}>{x}</li>)}</ul></details>}
   {result.universityConflicts.length>0&&<details><summary className="cursor-pointer font-semibold">University conflicts ({result.universityConflicts.length})</summary><ul className="mt-2 list-disc pl-5">{result.universityConflicts.map((x,i)=><li key={i}>{x}</li>)}</ul></details>}
  </div>}
  {!preview&&!result&&<button type="button" disabled={busy} onClick={()=>void loadPreview()} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800 disabled:opacity-50">{busy?"Loading...":"Preview workbook import"}</button>}
  <p className="text-xs text-slate-500">The workbook has no annual due dates. Imported annual amounts remain blocked from checkout until Accounts verifies them and saves an approved annual fee version with due dates. Six discounted one-time CVRU fees and conflicting fee rows are not activated as annual fees.</p>
 </section>;
}