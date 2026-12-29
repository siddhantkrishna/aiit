import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { leadFollowUps, leads, staff } from "@/db/schema";
import { requireAdmin } from "@/lib/admin-auth";

const FOLLOW_UP_METHODS = new Set([
  "CALL",
  "WHATSAPP",
  "SMS",
  "EMAIL",
  "IN_PERSON",
  "OTHER",
]);

function parseId(value: string) {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function unauthorized() {
  return NextResponse.json(
    { error: "Administrator login required." },
    { status: 401 },
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!requireAdmin(req)) return unauthorized();

    const leadId = parseId((await params).id);
    if (!leadId) {
      return NextResponse.json({ error: "Invalid inquiry ID." }, { status: 400 });
    }

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);

    if (!lead) {
      return NextResponse.json({ error: "Inquiry not found." }, { status: 404 });
    }

    const [history, activeStaff] = await Promise.all([
      db
        .select({
          id: leadFollowUps.id,
          followUpAt: leadFollowUps.followUpAt,
          result: leadFollowUps.result,
          notes: leadFollowUps.notes,
          createdBy: leadFollowUps.createdBy,
          createdAt: leadFollowUps.createdAt,
          doneBy: staff.name,
        })
        .from(leadFollowUps)
        .leftJoin(staff, eq(leadFollowUps.createdBy, staff.id))
        .where(eq(leadFollowUps.leadId, leadId))
        .orderBy(desc(leadFollowUps.createdAt)),
      db
        .select({
          id: staff.id,
          name: staff.name,
          employeeId: staff.employeeId,
        })
        .from(staff)
        .where(eq(staff.status, "ACTIVE"))
        .orderBy(asc(staff.name)),
    ]);

    return NextResponse.json(
      { followUps: history, staff: activeStaff },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Failed to load inquiry follow-ups:", error);
    return NextResponse.json(
      { error: "Unable to load inquiry follow-ups." },
      { status: 500 },
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!requireAdmin(req)) return unauthorized();

    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(req.url).origin) {
      return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
    }

    const leadId = parseId((await params).id);
    if (!leadId) {
      return NextResponse.json({ error: "Invalid inquiry ID." }, { status: 400 });
    }

    const body = await req.json();
    const method = String(body.method || "").trim().toUpperCase();
    const doneById = Number(body.doneById);
    const notes = String(body.notes || "").trim().slice(0, 2000) || null;

    if (!FOLLOW_UP_METHODS.has(method)) {
      return NextResponse.json({ error: "Select a valid contact method." }, { status: 400 });
    }

    if (!Number.isSafeInteger(doneById) || doneById <= 0) {
      return NextResponse.json({ error: "Select the staff member who completed this follow-up." }, { status: 400 });
    }

    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);

    if (!lead) {
      return NextResponse.json({ error: "Inquiry not found." }, { status: 404 });
    }

    const [member] = await db
      .select({ id: staff.id, name: staff.name })
      .from(staff)
      .where(and(eq(staff.id, doneById), eq(staff.status, "ACTIVE")))
      .limit(1);

    if (!member) {
      return NextResponse.json({ error: "Selected staff member was not found." }, { status: 400 });
    }

    const followUpAt = new Date();
    const [followUp] = await db
      .insert(leadFollowUps)
      .values({
        leadId,
        followUpAt,
        result: method,
        notes,
        createdBy: doneById,
      })
      .returning();

    await db
      .update(leads)
      .set({ lastContactedAt: followUpAt, updatedAt: new Date() })
      .where(eq(leads.id, leadId));

    return NextResponse.json(
      { success: true, followUp: { ...followUp, doneBy: member.name } },
      { status: 201, headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Failed to save inquiry follow-up:", error);
    return NextResponse.json(
      { error: "Unable to save this follow-up." },
      { status: 500 },
    );
  }
}

export const dynamic = "force-dynamic";
