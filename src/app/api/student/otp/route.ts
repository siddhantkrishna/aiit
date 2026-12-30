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

function otpConfigured() {
  return Boolean(
    process.env.MSG91_AUTH_KEY &&
    process.env.MSG91_STUDENT_OTP_TEMPLATE_ID
  );
}

async function findStudent(mobile: string) {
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

  return matches.length === 1 ? matches[0] : null;
}

export async function GET() {
  return NextResponse.json({ enabled: otpConfigured() }, { headers });
}

export async function POST(req: NextRequest) {
  try {
    if (!sameOrigin(req)) {
      return NextResponse.json({ error: "Request rejected." }, { status: 403, headers });
    }

    if (!otpConfigured()) {
      return NextResponse.json({ error: "OTP sign-in is not configured yet." }, { status: 503, headers });
    }

    const body = await req.json();
    const mobile = normalizeIndianMobile(body?.studentId ?? body?.mobile);
    if (!mobile) {
      return NextResponse.json({ error: "Enter your 10-digit Student ID (registered mobile number)." }, { status: 400, headers });
    }

    const scope = studentOtpSendScope(mobile);
    if (await mobileLoginBlocked(scope)) {
      return NextResponse.json(
        { error: "Too many OTP requests. Please try again after 15 minutes." },
        { status: 429, headers: { ...headers, "retry-after": "900" } },
      );
    }

    // Count every send attempt, including unknown IDs, to limit enumeration and SMS abuse.
    await registerStudentLoginFailure(scope);
    const student = await findStudent(mobile);

    // A generic response avoids disclosing whether a Student ID exists.
    if (!student) {
      return NextResponse.json(
        { success: true, message: "If this Student ID belongs to an active account, an OTP has been sent." },
        { headers },
      );
    }

    const query = new URLSearchParams({
      template_id: process.env.MSG91_STUDENT_OTP_TEMPLATE_ID!,
      mobile: "91" + mobile,
      otp_length: "6",
      otp_expiry: "5",
    });
    const response = await fetch("https://control.msg91.com/api/v5/otp?" + query.toString(), {
      method: "POST",
      headers: {
        authkey: process.env.MSG91_AUTH_KEY!,
        "content-type": "application/json",
      },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.type !== "success") {
      console.error("Student OTP delivery failed", response.status);
      return NextResponse.json({ error: "Unable to send an OTP right now. Please try again later." }, { status: 503, headers });
    }

    return NextResponse.json(
      { success: true, message: "If this Student ID belongs to an active account, an OTP has been sent." },
      { headers },
    );
  } catch (error) {
    console.error("Student OTP request failed", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json({ error: "Unable to send an OTP right now." }, { status: 503, headers });
  }
}

export const dynamic = "force-dynamic";
