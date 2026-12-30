import { NextRequest, NextResponse } from "next/server";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { students } from "@/db/schema";
import {
  createStudentSession,
  mobileLoginBlocked,
  mobileLoginScope,
  registerStudentLoginFailure,
  resetStudentLoginFailures,
  setStudentCookie,
  studentOtpSendScope,
} from "@/lib/student-auth";
import { normalizeIndianMobile } from "@/lib/student-login";

const headers = { "cache-control": "no-store" };

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || origin === req.nextUrl.origin;
}

async function findStudent(mobile: string) {
  const matches = await db
    .select({ id: students.id, studentId: students.studentId })
    .from(students)
    .where(or(
      eq(students.studentId, mobile),
      eq(students.mobile, mobile),
      eq(students.mobile, "91" + mobile),
      eq(students.mobile, "+91" + mobile),
    ))
    .limit(2);

  return matches.length === 1 ? matches[0] : null;
}

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) {
      return NextResponse.json({ error: "Request rejected." }, { status: 403, headers });
    }
    if (!process.env.MSG91_AUTH_KEY || !process.env.MSG91_STUDENT_OTP_TEMPLATE_ID) {
      return NextResponse.json({ error: "OTP sign-in is not configured yet." }, { status: 503, headers });
    }

    const body = await req.json();
    const mobile = normalizeIndianMobile(body?.studentId ?? body?.mobile);
    const otp = typeof body?.otp === "string" ? body.otp.trim() : "";
    if (!mobile || !/^\d{4,9}$/.test(otp)) {
      return NextResponse.json({ error: "Enter a valid Student ID and OTP." }, { status: 400, headers });
    }

    const scope = mobileLoginScope(mobile);
    if (await mobileLoginBlocked(scope)) {
      return NextResponse.json(
        { error: "Too many verification attempts. Please try again after 15 minutes." },
        { status: 429, headers: { ...headers, "retry-after": "900" } },
      );
    }

    const student = await findStudent(mobile);
    if (!student) {
      await registerStudentLoginFailure(scope);
      return NextResponse.json({ error: "Student ID or OTP is incorrect or expired." }, { status: 401, headers });
    }

    const query = new URLSearchParams({ otp, mobile: "91" + mobile });
    const response = await fetch("https://control.msg91.com/api/v5/otp/verify?" + query.toString(), {
      method: "GET",
      headers: { authkey: process.env.MSG91_AUTH_KEY! },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => null);

    // MSG91 can return HTTP 200 for an invalid or expired code; type must be success.
    if (!response.ok) {
      console.error("Student OTP verification provider error", response.status);
      return NextResponse.json({ error: "OTP verification is temporarily unavailable." }, { status: 503, headers });
    }
    if (result?.type !== "success") {
      await registerStudentLoginFailure(scope);
      return NextResponse.json({ error: "Student ID or OTP is incorrect or expired." }, { status: 401, headers });
    }

    await resetStudentLoginFailures(scope);
    await resetStudentLoginFailures(studentOtpSendScope(mobile));
    const responseWithSession = NextResponse.json(
      { success: true, studentId: student.studentId },
      { headers },
    );
    setStudentCookie(responseWithSession, createStudentSession(student.id));
    return responseWithSession;
  } catch (error) {
    console.error("Student OTP verification failed", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json({ error: "Unable to verify OTP right now." }, { status: 503, headers });
  }
}

export const dynamic = "force-dynamic";
