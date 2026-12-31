import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import FeePanel from "@/components/FeePanel";
export default function ApplicantCornerPage(){
 return <><Navbar/><main className="min-h-screen bg-slate-50"><div className="mx-auto max-w-5xl space-y-6 px-4 py-10">
 <header className="rounded-2xl bg-slate-950 px-6 py-8 text-white"><p className="text-sm font-semibold text-blue-200">AIIT Admissions</p><h1 className="mt-2 text-3xl font-bold">Applicant Corner</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">Track your application and pay the complete fee for the current academic year after admissions approval.</p></header>
 <FeePanel autoSelectAnnual/>
 </div></main><Footer/></>;
}