import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { applications, documents, applicationStatusHistory } from "@/db/schema";
import { eq } from "drizzle-orm";
import { signedDocumentUrl } from "@/lib/document-access";
import { requireAdmin } from "@/lib/admin-auth";

const VALID_STATUSES = [
  "RECEIVED",
  "UNDER REVIEW",
  "DOCUMENTS PENDING",
  "VERIFIED",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "COMPLETED",
] as const;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!requireAdmin(_req)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const byNumericId = Number(id);

    const app = Number.isNaN(byNumericId)
      ? await db
          .select()
          .from(applications)
          .where(eq(applications.applicationId, id))
      : await db
          .select()
          .from(applications)
          .where(eq(applications.id, byNumericId));

    if (app.length === 0) {
      return NextResponse.json(
        { error: "Application not found" },
        { status: 404 },
      );
    }

    const application = app[0];

    const docs = await db
      .select()
      .from(documents)
      .where(eq(documents.applicationId, application.applicationId));

    return NextResponse.json({
      application: {...application,paymentScreenshotPath:await signedDocumentUrl(application.paymentScreenshotPath)},
      documents: await Promise.all(docs.map(async doc => ({...doc,filePath:await signedDocumentUrl(doc.filePath)}))),
    }, {headers:{"cache-control":"private, no-store"}});
  } catch (error) {
    console.error("Error fetching application:", error);

    return NextResponse.json(
      { error: "Failed to fetch application" },
      { status: 500 },
    );
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = requireAdmin(req);
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await params;
    const body = await req.json();
    const newStatus = String(body.applicationStatus || body.status || "").trim().toUpperCase();
    if (!VALID_STATUSES.includes(newStatus as (typeof VALID_STATUSES)[number])) return NextResponse.json({ error: "Invalid application status" }, { status: 400 });
    const numericId = Number(id);
    const updated = await db.transaction(async tx => {
      const [current] = Number.isNaN(numericId) ? await tx.select().from(applications).where(eq(applications.applicationId, id)).for("update") : await tx.select().from(applications).where(eq(applications.id, numericId)).for("update");
      if (!current) return null;
      const legacyStatus = newStatus === "APPROVED" || newStatus === "ADMITTED" ? "approved" : newStatus === "REJECTED" || newStatus === "CANCELLED" ? "rejected" : "pending";
      const [row] = await tx.update(applications).set({ status: legacyStatus, applicationStatus: newStatus, verificationStatus: newStatus === "APPROVED" ? "VERIFIED" : current.verificationStatus, nextAction: newStatus === "APPROVED" ? "Pay the full fee for the current academic year." : current.nextAction, updatedAt: new Date() }).where(eq(applications.id, current.id)).returning();
      await tx.insert(applicationStatusHistory).values({ applicationId: current.id, oldStatus: current.applicationStatus || current.status || "RECEIVED", newStatus, changedBy: Number(admin.id), notes: String(body.notes || "Admissions status updated").trim().slice(0, 1000) });
      return row;
    });
    if (!updated) return NextResponse.json({ error: "Application not found" }, { status: 404 });
    return NextResponse.json({ success: true, application: updated });
  } catch (error) {
    console.error("Error updating application status:", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json({ error: "Failed to update application status" }, { status: 500 });
  }
}
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    if (!requireAdmin(_req)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const byNumericId = Number(id);

    const target = Number.isNaN(byNumericId)
      ? await db
          .select({
            id: applications.id,
            applicationId: applications.applicationId,
          })
          .from(applications)
          .where(eq(applications.applicationId, id))
      : await db
          .select({
            id: applications.id,
            applicationId: applications.applicationId,
          })
          .from(applications)
          .where(eq(applications.id, byNumericId));

    if (target.length === 0) {
      return NextResponse.json(
        { error: "Application not found" },
        { status: 404 },
      );
    }

    const application = target[0];

    await db
      .delete(documents)
      .where(eq(documents.applicationId, application.applicationId));

    await db
      .delete(applications)
      .where(eq(applications.id, application.id));

    return NextResponse.json({
      success: true,
    });
  } catch (error) {
    console.error("Error deleting application:", error);

    return NextResponse.json(
      { error: "Failed to delete application" },
      { status: 500 },
    );
  }
}

export const dynamic = "force-dynamic";