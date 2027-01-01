import { NextRequest, NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, feeAudit, feeConfigurations, universities } from "@/db/schema";
import { adminIdentity, feeResponse, sameOrigin } from "@/lib/fees/auth";
import { FeeError, indiaDate } from "@/lib/fees/rules";
import {
  courseFeeWorkbookRecords,
  courseFeeWorkbookSummary,
  courseFeeWorkbookUniversities,
  courseFeeWorkbookVersion,
} from "@/data/course-fee-workbook";

const normalize = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const blank = (value: unknown) => value === null || value === undefined || String(value).trim() === "";
const toPaise = (rupees: number) => Math.round(rupees * 100);

function durationValues(row: (typeof courseFeeWorkbookRecords)[number]) {
  let years = row.durationYears;
  let months = row.durationMonths;
  if (!months && row.duration) {
    const match = row.duration.match(/(\d+(?:\.\d+)?)\s*(months?|mounths?|mounth)/i);
    if (match) months = Number(match[1]);
  }
  if (!years && months) years = months / 12;
  if (!years && row.duration) {
    const match = row.duration.match(/(\d+(?:\.\d+)?)\s*(years?|yrs?)/i);
    if (match) years = Number(match[1]);
  }
  if (!months && years) months = Math.round(years * 12);
  return { years: years ? String(years) : null, months: months ? String(months) : null };
}

function matchesUniversity(
  row: typeof universities.$inferSelect,
  definition: { name: string; shortName: string; aliases: readonly string[] },
) {
  const keys = new Set([definition.name, definition.shortName, ...definition.aliases].map(normalize));
  return keys.has(normalize(row.name)) || keys.has(normalize(row.shortName));
}

export async function GET(req: NextRequest) {
  try {
    adminIdentity(req);
    return NextResponse.json({
      source: "ALL COURSE LIST WITH FEES STRUCTURE.xlsx",
      version: courseFeeWorkbookVersion,
      summary: courseFeeWorkbookSummary,
      universities: Object.entries(courseFeeWorkbookUniversities).map(([key, value]) => ({ key, name: value.name })),
      annualFeeWarning: "The workbook does not provide annual due dates. Imported schedules remain unavailable for checkout until Accounts saves an approved annual fee version with due dates.",
      oneTimeWarning: "Six discounted CVRU one-time programme totals are retained as reference-only amounts and are not converted into annual fees.",
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return feeResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    sameOrigin(req);
    const adminId = adminIdentity(req);
    const body = await req.json().catch(() => ({}));
    if (body.confirm !== true) throw new FeeError("Confirm the workbook import to continue.", 400);

    const result = await db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('aiit-course-fee-workbook-v1'))`);

      try {
        await tx.select({ billingCycle: feeConfigurations.billingCycle }).from(feeConfigurations).limit(1);
      } catch {
        throw new FeeError("Apply database migration 0017_annual_fee_and_university_remittances.sql before importing the workbook.", 409);
      }

      const existingUniversities = await tx.select().from(universities);
      const universityIds = new Map<string, number>();
      const universityConflicts: string[] = [];
      let universitiesCreated = 0;

      for (const [key, definition] of Object.entries(courseFeeWorkbookUniversities)) {
        const matches = existingUniversities.filter(row => matchesUniversity(row, definition));
        if (matches.length > 1) {
          universityConflicts.push(`${key}: more than one existing university matches ${definition.name}`);
          continue;
        }
        if (matches.length === 1) {
          universityIds.set(key, matches[0].id);
          continue;
        }
        const [created] = await tx.insert(universities).values({
          name: definition.name,
          shortName: definition.shortName,
          city: definition.city,
          state: definition.state,
          country: "India",
          authorizationStatus: "PENDING",
          admissionStatus: "UNDER REVIEW",
          notes: `Imported from fee workbook ${courseFeeWorkbookVersion}; verify university affiliation before admissions.`,
          enabled: true,
        }).returning();
        existingUniversities.push(created);
        universityIds.set(key, created.id);
        universitiesCreated++;
      }

      const existingCourses = await tx.select().from(courses);
      const existingConfigs = await tx.select().from(feeConfigurations).orderBy(desc(feeConfigurations.id));
      const courseIds = new Map<number, number>();
      const newCourseRows: Array<typeof courses.$inferInsert> = [];
      const newCourseIndexes: number[] = [];
      const courseUpdates: Array<{ id: number; values: Partial<typeof courses.$inferInsert> }> = [];
      const courseConflicts: string[] = [];

      for (let index = 0; index < courseFeeWorkbookRecords.length; index++) {
        const row = courseFeeWorkbookRecords[index];
        const universityId = universityIds.get(row.universityKey);
        if (!universityId) {
          courseConflicts.push(`${row.name}: university mapping is ambiguous`);
          continue;
        }

        const names = new Set([row.name, row.fullName].filter(Boolean).map(normalize));
        const candidates = existingCourses.filter(course =>
          course.universityId === universityId &&
          [course.name, course.fullName].some(value => names.has(normalize(value))) &&
          (!course.studyMode || !row.studyMode || normalize(course.studyMode) === normalize(row.studyMode))
        );

        if (candidates.length > 1) {
          courseConflicts.push(`${row.name} (${row.studyMode}): multiple existing course records match`);
          continue;
        }

        const duration = durationValues(row);
        const sourceRupees = row.annualFees?.reduce((sum, amount) => sum + amount, 0) ?? row.referenceFee;
        const sourceNotes = `Workbook ${courseFeeWorkbookVersion}: ${row.sourceSheet} rows ${row.sourceRows.join(", ")}. ${row.feeNote}`;
        const baseValues: Partial<typeof courses.$inferInsert> = {
          fullName: row.fullName.slice(0, 500),
          courseCode: row.courseCode?.slice(0, 100) || null,
          duration: row.duration?.slice(0, 100) || null,
          durationYears: duration.years,
          durationMonths: duration.months,
          semesters: duration.years ? Math.max(1, Math.round(Number(duration.years) * 2)) : null,
          eligibility: row.eligibility,
          universityId,
          studyMode: row.studyMode?.slice(0, 100) || null,
          category: "University",
          providerName: courseFeeWorkbookUniversities[row.universityKey as keyof typeof courseFeeWorkbookUniversities].name,
          sourceFee: sourceRupees === null ? null : String(sourceRupees),
          notes: sourceNotes,
        };

        if (candidates.length === 1) {
          const current = candidates[0];
          const values: Partial<typeof courses.$inferInsert> = {};
          for (const [key, value] of Object.entries(baseValues)) {
            const currentValue = (current as Record<string, unknown>)[key];
            if (blank(currentValue) && !blank(value)) (values as Record<string, unknown>)[key] = value;
          }
          if (!String(current.notes || "").includes(`Workbook ${courseFeeWorkbookVersion}:`)) {
            (values as Record<string, unknown>).notes = [current.notes, sourceNotes].filter(Boolean).join("\n");
          }
          if (Object.keys(values).length) courseUpdates.push({ id: current.id, values });
          courseIds.set(index, current.id);
        } else {
          newCourseIndexes.push(index);
          newCourseRows.push({
            name: row.name.slice(0, 255),
            ...baseValues,
            verificationStatus: "PENDING",
            enabled: true,
          });
        }
      }

      for (const update of courseUpdates) {
        await tx.update(courses).set(update.values).where(eq(courses.id, update.id));
      }

      let coursesCreated = 0;
      if (newCourseRows.length) {
        const inserted = await tx.insert(courses).values(newCourseRows).returning({ id: courses.id });
        if (inserted.length !== newCourseIndexes.length) throw new FeeError("Course import returned an incomplete insert set.", 500);
        inserted.forEach((course, position) => courseIds.set(newCourseIndexes[position], course.id));
        coursesCreated = inserted.length;
      }

      const configurationsToCreate: Array<typeof feeConfigurations.$inferInsert> = [];
      let referenceOnly = 0;
      let reviewRequired = 0;
      let existingAnnualConfigurations = 0;
      let conflictingConfigurations = 0;
      let skippedCourses = 0;

      for (let index = 0; index < courseFeeWorkbookRecords.length; index++) {
        const row = courseFeeWorkbookRecords[index];
        const courseId = courseIds.get(index);
        if (!courseId) { skippedCourses++; continue; }
        if (!row.annualFees?.length) {
          referenceOnly++;
          if (row.reviewRequired) reviewRequired++;
          continue;
        }

        const amounts = row.annualFees.map(toPaise);
        const originalAmount = amounts.reduce((sum, amount) => sum + amount, 0);
        if (amounts.some(amount => !Number.isSafeInteger(amount) || amount < 100 || amount > 1_000_000_000) || originalAmount > 1_000_000_000) {
          courseConflicts.push(`${row.name}: annual amount is outside supported payment limits`);
          continue;
        }

        const universityId = universityIds.get(row.universityKey)!;
        const annualConfigs = existingConfigs.filter(config => config.courseId === courseId && config.universityId === universityId && config.billingCycle === "annual");
        if (annualConfigs.length) {
          const latest = annualConfigs[0];
          const previousAmounts = (latest.schedule as Array<{ amount: number }>).map(item => Number(item.amount));
          if (latest.originalAmount === originalAmount && previousAmounts.length === amounts.length && previousAmounts.every((amount, i) => amount === amounts[i])) {
            existingAnnualConfigurations++;
          } else {
            conflictingConfigurations++;
            courseConflicts.push(`${row.name}: existing annual fee configuration differs; existing version was preserved`);
          }
          continue;
        }

        configurationsToCreate.push({
          courseId,
          universityId,
          originalAmount,
          semesters: amounts.length,
          billingCycle: "annual",
          schedule: amounts.map((amount, i) => ({ semester: i + 1, academicYear: i + 1, amount, dueDate: null })),
          effectiveFrom: indiaDate(),
          createdBy: adminId,
          reason: `Workbook import ${courseFeeWorkbookVersion}; ${row.sourceSheet} rows ${row.sourceRows.join(", ")}. Annual amounts imported as provided; Accounts must approve due dates before checkout.`,
        });
      }

      let feeConfigurationsCreated = 0;
      if (configurationsToCreate.length) {
        const inserted = await tx.insert(feeConfigurations).values(configurationsToCreate).returning({ id: feeConfigurations.id });
        feeConfigurationsCreated = inserted.length;
      }

      await tx.insert(feeAudit).values({
        adminId,
        action: "import_course_fee_workbook",
        reason: `Imported course and annual fee workbook ${courseFeeWorkbookVersion}`,
        details: {
          universitiesCreated,
          coursesCreated,
          coursesMatched: courseIds.size - coursesCreated,
          coursesUpdated: courseUpdates.length,
          feeConfigurationsCreated,
          existingAnnualConfigurations,
          referenceOnly,
          reviewRequired,
          conflictingConfigurations,
          skippedCourses,
          courseConflicts: courseConflicts.slice(0, 100),
          universityConflicts,
        },
      });

      return {
        universitiesCreated,
        coursesCreated,
        coursesMatched: courseIds.size - coursesCreated,
        coursesUpdated: courseUpdates.length,
        feeConfigurationsCreated,
        existingAnnualConfigurations,
        referenceOnly,
        reviewRequired,
        conflictingConfigurations,
        skippedCourses,
        courseConflicts,
        universityConflicts,
      };
    });

    return NextResponse.json({ success: true, result }, { status: 201 });
  } catch (error) {
    return feeResponse(error);
  }
}

export const dynamic = "force-dynamic";
