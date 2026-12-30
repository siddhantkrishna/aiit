import { NextRequest, NextResponse } from "next/server";
import { identity, feeResponse, sameOrigin } from "@/lib/fees/auth";
import { orderDetails, reconcileOrder } from "@/lib/fees/service";
import { createStudentSession, setStudentCookie } from "@/lib/student-auth";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    sameOrigin(req);
    const who = identity(req);
    const { id } = await params;

    await orderDetails(who, id);
    await reconcileOrder(id);
    const details = await orderDetails(who, id);
    const response = NextResponse.json({
      success: true,
      studentId: details.person.studentRef || null,
    });

    if (details.person.studentId) {
      setStudentCookie(response, createStudentSession(details.person.studentId));
    }

    return response;
  } catch (error) {
    return feeResponse(error);
  }
}
