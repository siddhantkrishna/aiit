import { NextRequest, NextResponse } from "next/server";
import { identity, feeResponse, sameOrigin } from "@/lib/fees/auth";
import { verifyCheckout } from "@/lib/fees/service";
import { createStudentSession, setStudentCookie } from "@/lib/student-auth";

export async function POST(req: NextRequest) {
  try {
    sameOrigin(req);
    const result = await verifyCheckout(identity(req), await req.json());
    const { studentRecordId, ...payload } = result;
    const response = NextResponse.json(payload);
    if (studentRecordId) {
      setStudentCookie(response, createStudentSession(studentRecordId));
    }
    return response;
  } catch (error) {
    return feeResponse(error);
  }
}
