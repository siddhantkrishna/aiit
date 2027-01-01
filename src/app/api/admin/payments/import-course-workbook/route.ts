import { NextRequest, NextResponse } from "next/server";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { courses, feeAudit, feeConfigurations, universities, universityFeeSources } from "@/db/schema";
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

function sourceCourseTitle(row: (typeof courseFeeWorkbookRecords)[number]) {
  const duplicateFullName = courseFeeWorkbookRecords.some(candidate =>
    candidate !== row &&
    candidate.universityKey === row.universityKey &&
    normalize(candidate.studyMode) === normalize(row.studyMode) &&
    normalize(candidate.fullName) === normalize(row.fullName) &&
    normalize(candidate.name) !== normalize(row.name)
  );
  return (duplicateFullName || /offer/i.test(row.name)
    ? `${row.fullName || row.name} — ${row.name}`
    : row.fullName || row.name).slice(0, 255);
}

function disputedFeeAmounts(row: (typeof courseFeeWorkbookRecords)[number]): number[] {
  return [...new Set([...row.feeNote.matchAll(/₹\\s*([\\d,]+)/g)]
    .map(match => Number(match[1].replace(/,/g, "")))
    .filter(value => Number.isSafeInteger(value) && value > 0))];
}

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

        const candidates = existingCourses.filter(course =>
          course.universityId === universityId &&
          normalize(course.name) === normalize(row.name) &&
          normalize(course.fullName) === normalize(row.fullName) &&
          (!course.studyMode || !row.studyMode || normalize(course.studyMode) === normalize(row.studyMode))
        );

        if (candidates.length > 1) {
          courseConflicts.push(`${row.name} (${row.studyMode}): multiple existing course records match`);
          continue;
        }

        const duration = durationValues(row);
        const disputedAmounts = disputedFeeAmounts(row);
        const sourceRupees = row.reviewRequired && disputedAmounts.length > 1
          ? null
          : row.annualFees?.reduce((sum, amount) => sum + amount, 0) ?? row.referenceFee;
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
            if (key === "sourceFee" || (blank(currentValue) && !blank(value))) {
              (values as Record<string, unknown>)[key] = value;
            }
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
        const oneTime = /one-time programme fee/i.test(row.feeNote);
        if (!row.annualFees?.length || row.reviewRequired || oneTime) {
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
        const workbookConfigs = existingConfigs.filter(config =>
          config.courseId === courseId &&
          config.universityId === universityId &&
          config.billingCycle === "annual" &&
          config.reason.startsWith(`Workbook import ${courseFeeWorkbookVersion};`)
        );
        const matchingWorkbookConfig = workbookConfigs.find(config => {
          const previousAmounts = (config.schedule as Array<{ amount: number }>).map(item => Number(item.amount));
          return config.originalAmount === originalAmount &&
            previousAmounts.length === amounts.length &&
            previousAmounts.every((amount, i) => amount === amounts[i]);
        });
        if (matchingWorkbookConfig) {
          existingAnnualConfigurations++;
          continue;
        }

        // Append a new authoritative version. Existing fee plans continue pointing
        // to their original configuration, preserving contracted student balances.
        if (existingConfigs.some(config => config.courseId === courseId && config.universityId === universityId && config.billingCycle === "annual")) {
          conflictingConfigurations++;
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

      const workbookSourceRows: Array<typeof universityFeeSources.$inferInsert> = [];
      const addSource = (index: number, amount: number, feeBasis: "PER_YEAR" | "LISTED_COURSE_TOTAL" | "UNSPECIFIED_TOTAL", sourceRow: number, reviewNote: string) => {
        const row = courseFeeWorkbookRecords[index];
        const universityId = universityIds.get(row.universityKey);
        if (!universityId || !Number.isSafeInteger(amount) || amount < 1) return;
        workbookSourceRows.push({
          universityId,
          sourceFile: "ALL COURSE LIST WITH FEES STRUCTURE.xlsx",
          sourceSheet: row.sourceSheet.slice(0, 100),
          sourceRow,
          courseName: sourceCourseTitle(row),
          studyMode: (row.studyMode || "Not stated").slice(0, 40),
          feeBasis,
          listedAmountPaise: amount,
          componentBreakdown: {
            admission: null, registration: null, exam: null, tuition: null,
            tuitionDiscount: null, semester1: null, semester2: null,
            courseCode: row.courseCode || null,
            annualFees: row.annualFees || [],
            referenceFee: row.referenceFee ?? null,
            sourceRows: row.sourceRows,
            workbookVersion: courseFeeWorkbookVersion,
            sourceNote: row.feeNote,
          },
          duration: row.duration?.slice(0, 100) || null,
          eligibility: row.eligibility?.slice(0, 100) || null,
          reviewStatus: "NEEDS_REVIEW",
          reviewNote: reviewNote.slice(0, 2000),
        });
      };

      for (let index = 0; index < courseFeeWorkbookRecords.length; index++) {
        const row = courseFeeWorkbookRecords[index];
        if (!courseIds.has(index)) continue;
        const oneTime = /one-time programme fee/i.test(row.feeNote);
        const disputedAmounts = disputedFeeAmounts(row);
        const note = `Workbook ${courseFeeWorkbookVersion}; ${row.sourceSheet} rows ${row.sourceRows.join(", ")}. ${row.feeNote}`;
        if (row.annualFees?.length) {
          if (oneTime) {
            const amount = toPaise(row.annualFees.reduce((sum, value) => sum + value, 0));
            if (amount > 0 && amount <= 1_000_000_000) {
              addSource(index, amount, "LISTED_COURSE_TOTAL", row.sourceRows[0], `${note} One-time amount: reference only; not an annual payment schedule.`);
            }
          } else {
            const firstYearAmount = toPaise(row.annualFees[0]);
            if (firstYearAmount > 0 && firstYearAmount <= 1_000_000_000) {
              addSource(index, firstYearAmount, "PER_YEAR", row.sourceRows[0], `${note} Annual amounts by year are preserved in component breakdown.`);
            }
          }
          continue;
        }
        // Preserve every contradictory workbook amount rather than preferring
        // the summary total or selecting one side of an internal discrepancy.
        if (row.reviewRequired && disputedAmounts.length > 1) {
          disputedAmounts.forEach((value, position) => addSource(
            index,
            toPaise(value),
            "UNSPECIFIED_TOTAL",
            row.sourceRows[Math.min(position, row.sourceRows.length - 1)] || row.sourceRows[0],
            `${note} Conflicting workbook amount; admissions review required.`
          ));
          continue;
        }
        if (row.referenceFee != null) {
          addSource(index, toPaise(row.referenceFee), "UNSPECIFIED_TOTAL", row.sourceRows[0], note);
        }
      }

      const importedUniversityIds = [...new Set(universityIds.values())];
      if (importedUniversityIds.length) {
        await tx.delete(universityFeeSources).where(inArray(universityFeeSources.universityId, importedUniversityIds));
      }
      let sourceFeesCreated = 0;
      if (workbookSourceRows.length) {
        const inserted = await tx.insert(universityFeeSources).values(workbookSourceRows).returning({ id: universityFeeSources.id });
        sourceFeesCreated = inserted.length;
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
          sourceFeesCreated,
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
        sourceFeesCreated,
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
