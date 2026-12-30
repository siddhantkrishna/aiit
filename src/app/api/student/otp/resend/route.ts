import { NextRequest, NextResponse } from "next/server";
import { eq, or } from "drizzle-orm";
import { db } from "@/db";
import { students } from "@/db/schema";
import {
  mobileLoginBlocked,
  registerStudentLoginFailure,
  studentOtpSendScope,
} from "@/lib/student-auth";
import { normalizeIndianMobile } from "@/lib/student-login";

const headers = { "cache-control": "no-store" };

function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  return !origin || origin === req.nextUrl.origin;
}

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) {
      return NextResponse.json({ error: "Request rejected." }, { status: 403, headers });
    }

    const authKey = process.env.MSG91_AUTH_KEY;
    const templateId = process.env.MSG91_STUDENT_OTP_TEMPLATE_ID;
    if (!authKey || !templateId) {
      return NextResponse.json({ error: "OTP sign-in is not configured yet." }, { status: 503, headers });
    }

    const body = await req.json();
    const mobile = normalizeIndianMobile(body?.studentId ?? body?.mobile);
    if (!mobile) {
      return NextResponse.json({ error: "Enter your 10-digit Student ID." }, { status: 400, headers });
    }

    const scope = studentOtpSendScope(mobile);
    if (await mobileLoginBlocked(scope)) {
      return NextResponse.json(
        { error: "Too many OTP requests. Please try again after 15 minutes." },
        { status: 429, headers: { ...headers, "retry-after": "900" } },
      );
    }

    const matches = await db
      .select({ id: students.id })
      .from(students)
      .where(or(
        eq(students.studentId, mobile),
        eq(students.mobile, mobile),
        eq(students.mobile, "91" + mobile),
        eq(students.mobile, "+91" + mobile),
      ))
      .limit(2);

    if (matches.length !== 1) {
      await registerStudentLoginFailure(scope);
      return NextResponse.json(
        { success: true, message: "If this Student ID belongs to an active account, an OTP retry has been requested." },
        { headers },
      );
    }

    await registerStudentLoginFailure(scope);
    const query = new URLSearchParams({
      authkey: authKey,
      retrytype: "text",
      mobile: "91" + mobile,
    });
    const response = await fetch("https://control.msg91.com/api/v5/otp/retry?" + query.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => null);

    if (!response.ok || result?.type !== "success") {
      console.error("Student OTP retry failed", response.status);
      return NextResponse.json(
        { error: "Unable to resend the OTP. Request a new code or try again later." },
        { status: 503, headers },
      );
    }

    return NextResponse.json(
      { success: true, message: "A fresh delivery attempt was requested for your login OTP." },
      { headers },
    );
  } catch (error) {
    console.error("Student OTP retry request failed", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json({ error: "Unable to resend OTP right now." }, { status: 503, headers });
  }
}

export const dynamic = "force-dynamic";
