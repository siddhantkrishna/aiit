import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, universities, universityRemittances } from "@/db/schema";
import { adminIdentity, feeResponse, sameOrigin } from "@/lib/fees/auth";
import { FeeError, indiaDate, paise, validDate } from "@/lib/fees/rules";
export async function GET(req:NextRequest){
 try{
  adminIdentity(req);
  const [universityRows,courseRows,remittanceRows,scopeResult]=await Promise.all([
   db.select({id:universities.id,name:universities.name}).from(universities).where(eq(universities.enabled,true)).orderBy(universities.name),
   db.select({id:courses.id,name:courses.name,universityId:courses.universityId}).from(courses).where(eq(courses.enabled,true)).orderBy(courses.name),
   db.select().from(universityRemittances).orderBy(desc(universityRemittances.remittedAt),desc(universityRemittances.id)),
   db.execute(sql`
    with gateway as (
      select o.obligation_id,sum(t.amount-t.refunded)::bigint collected
      from public.fee_orders o join public.fee_transactions t on t.order_id=o.id
      where t.captured_at is not null group by o.obligation_id
    ), offline as (
      select obligation_id,sum(amount)::bigint collected from public.fee_offline_credits group by obligation_id
    ), scopes as (
      select coalesce(a.university_id,s.university_id)::int as "universityId",p.course_id as "courseId",f.academic_year as "academicYear",
        sum(f.amount)::bigint as billed,
        sum(coalesce(g.collected,0)+coalesce(x.collected,0))::bigint as collected
      from public.fee_obligations f join public.fee_plans p on p.id=f.plan_id
      left join public.applications a on a.id=p.application_id
      left join public.students s on s.id=p.student_id
      left join gateway g on g.obligation_id=f.id
      left join offline x on x.obligation_id=f.id
      where p.kind='annual' and f.academic_year is not null and coalesce(a.university_id,s.university_id) is not null
      group by coalesce(a.university_id,s.university_id),p.course_id,f.academic_year
    ), remitted as (
      select university_id,course_id,academic_year,sum(amount_paise)::bigint amount
      from public.university_remittances group by university_id,course_id,academic_year
    )
    select sc."universityId",sc."courseId",sc."academicYear",sc.billed,sc.collected,
      coalesce(r.amount,0)::bigint remitted,
      greatest(0,sc.collected-coalesce(r.amount,0))::bigint remittable
    from scopes sc left join remitted r on r.university_id=sc."universityId" and r.course_id=sc."courseId" and r.academic_year=sc."academicYear"
    order by sc."academicYear",sc."universityId",sc."courseId"
   `)
  ]);
  return NextResponse.json({universities:universityRows,courses:courseRows,remittances:remittanceRows,balances:scopeResult.rows},{headers:{"cache-control":"no-store"}});
 }catch(error){return feeResponse(error);}
}
export async function POST(req:NextRequest){
 try{
  sameOrigin(req);const adminId=adminIdentity(req);const body=await req.json();
  const universityId=Number(body.universityId),courseId=Number(body.courseId),academicYear=Number(body.academicYear),amountPaise=paise(body.amount);
  if(!Number.isSafeInteger(universityId)||universityId<1||!Number.isSafeInteger(courseId)||courseId<1||!Number.isInteger(academicYear)||academicYear<1||academicYear>24)throw new FeeError("Select a valid university, course and academic year.");
  const reference=String(body.reference||"").trim();const notes=String(body.notes||"").trim();const remittedAt=String(body.remittedAt||"");
  if(reference.length<5||reference.length>255)throw new FeeError("Enter the bank transaction or university receipt reference.");
  if(notes.length<10)throw new FeeError("Add a short note describing the university remittance.");
  if(!validDate(remittedAt)||remittedAt>indiaDate())throw new FeeError("Enter a valid remittance date that is not in the future.");
  const [course]=await db.select({id:courses.id,universityId:courses.universityId}).from(courses).where(eq(courses.id,courseId));
  const [university]=await db.select({id:universities.id}).from(universities).where(eq(universities.id,universityId));
  if(!course||!university||(course.universityId&&course.universityId!==universityId))throw new FeeError("The selected course and university combination is not valid.");
  const result=await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`university-remittance:${universityId}:${courseId}:${academicYear}`}))`);
    const capacity=await tx.execute(sql`
      select
       coalesce((select sum(t.amount-t.refunded) from public.fee_transactions t join public.fee_orders o on o.id=t.order_id join public.fee_obligations f on f.id=o.obligation_id join public.fee_plans p on p.id=f.plan_id left join public.applications a on a.id=p.application_id left join public.students s on s.id=p.student_id where t.captured_at is not null and p.kind='annual' and f.academic_year=${academicYear} and p.course_id=${courseId} and coalesce(a.university_id,s.university_id)=${universityId}),0)
       + coalesce((select sum(x.amount) from public.fee_offline_credits x join public.fee_obligations f on f.id=x.obligation_id join public.fee_plans p on p.id=f.plan_id left join public.applications a on a.id=p.application_id left join public.students s on s.id=p.student_id where p.kind='annual' and f.academic_year=${academicYear} and p.course_id=${courseId} and coalesce(a.university_id,s.university_id)=${universityId}),0)
       - coalesce((select sum(amount_paise) from public.university_remittances where university_id=${universityId} and course_id=${courseId} and academic_year=${academicYear}),0)
       as available
    `);
    const available=Number((capacity.rows[0] as {available?:number|string}|undefined)?.available||0);
    if(amountPaise>available)throw new FeeError("Remittance cannot exceed the net student fees collected and not yet remitted for this academic year.",409);
    const [saved]=await tx.insert(universityRemittances).values({universityId,courseId,academicYear,amountPaise,reference,remittedAt,recordedByAdminId:adminId,notes}).returning();
    return saved;
  });
  return NextResponse.json({success:true,remittance:result},{status:201});
 }catch(error){return feeResponse(error);}
}
export const dynamic="force-dynamic";