import { NextRequest, NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { applications, documents } from "@/db/schema";
import { supabase } from "@/lib/supabase";
import { feeResponse, identity, sameOrigin } from "@/lib/fees/auth";
import { FeeError } from "@/lib/fees/rules";
import { verifiedDocumentExtension } from "@/lib/document-validation";

const MAX_DOCUMENT_FILE_SIZE = 4 * 1024 * 1024;
const ALLOWED_DOCUMENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const DOCUMENT_TYPES = {
  photo: { label: "Passport Photo", photo: true },
  aadhaar: { label: "Aadhaar Card", photo: false },
  tenthMarksheet: { label: "10th Marksheet", photo: false },
  twelfthMarksheet: { label: "12th Marksheet", photo: false },
  gradMarksheet: { label: "Graduation Marksheet", photo: false },
  otherDoc: { label: "Other Document", photo: false },
} as const;

type DocumentType = keyof typeof DOCUMENT_TYPES;

export async function POST(req: NextRequest) {
  try {
    sameOrigin(req);
    const applicant = identity(req);
    if (!applicant.applicationId) {
      throw new FeeError("An applicant session is required to upload documents.", 401);
    }

    if (!req.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
      throw new FeeError("A multipart document upload is required.", 415);
    }

    const form = await req.formData();
    const rawType = form.get("docType");
    if (typeof rawType !== "string" || !Object.prototype.hasOwnProperty.call(DOCUMENT_TYPES, rawType)) {
      throw new FeeError("Select a valid document type.");
    }
    const docType = rawType as DocumentType;
    const definition = DOCUMENT_TYPES[docType];
    const file = form.get("file");

    if (!(file instanceof File) || file.size === 0) {
      throw new FeeError("Choose a document to upload.");
    }
    if (file.size > MAX_DOCUMENT_FILE_SIZE) {
      throw new FeeError(definition.label + " must be 4MB or less.", 413);
    }
    if (!ALLOWED_DOCUMENT_TYPES.has(file.type)) {
      throw new FeeError(definition.label + " must be JPG, PNG, WebP, or PDF.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extension = verifiedDocumentExtension(file.type, buffer);
    if (!extension || (definition.photo && extension === "pdf")) {
      throw new FeeError(definition.label + " must be a genuine supported file. Photos must be JPG, PNG, or WebP.");
    }

    const [application] = await db
      .select({ applicationId: applications.applicationId })
      .from(applications)
      .where(eq(applications.id, applicant.applicationId))
      .limit(1);
    if (!application) throw new FeeError("Application not found for this session.", 404);

    const objectPath = "applications/" + application.applicationId + "/" + docType + "." + extension;
    const { error: storageError } = await supabase.storage.from("documents").upload(objectPath, buffer, {
      contentType: file.type,
      upsert: true,
    });
    if (storageError) {
      throw new FeeError("Unable to upload this document. Your application is saved; retry the document later.", 503);
    }

    const { data } = supabase.storage.from("documents").getPublicUrl(objectPath);
    const fileName = file.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 500)
      || definition.label + "." + extension;
    const row = {
      applicationId: application.applicationId,
      docType,
      fileName,
      filePath: data.publicUrl,
      fileSize: file.size,
    };

    await db.transaction(async (tx) => {
      const match = and(
        eq(documents.applicationId, application.applicationId),
        eq(documents.docType, docType),
      );
      const [existing] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(match)
        .limit(1);

      if (existing) {
        await tx.update(documents).set(row).where(eq(documents.id, existing.id));
        await tx.delete(documents).where(and(match, ne(documents.id, existing.id)));
      } else {
        await tx.insert(documents).values(row);
      }
    });

    return NextResponse.json({ success: true, documentType: docType });
  } catch (error) {
    return feeResponse(error);
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
