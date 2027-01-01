const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { gunzipSync } = require("node:zlib");

test("workbook catalogue has the inspected course and fee counts", () => {
  const source = fs.readFileSync("src/data/course-fee-workbook.ts", "utf8");
  const match = source.match(/courseFeeWorkbookPacked = `([^`]+)`/);
  assert.ok(match, "embedded workbook payload exists");
  const rows = JSON.parse(gunzipSync(Buffer.from(match[1], "base64")).toString("utf8"));
  assert.equal(rows.length, 248);
  assert.equal(rows.filter(r => Array.isArray(r.a) && r.a.length && !/one-time programme fee/i.test(r.t)).length, 160);
  assert.equal(rows.filter(r => !r.a || !r.a.length || /one-time programme fee/i.test(r.t)).length, 88);
  assert.equal(rows.filter(r => r.v).length, 8);
  assert.equal(new Set(rows.map(r => r.u)).size, 7);
});

test("workbook import is admin-gated, versioned and preserves conflicting source amounts", () => {
  const route = fs.readFileSync("src/app/api/admin/payments/import-course-workbook/route.ts", "utf8");
  const panel = fs.readFileSync("src/components/WorkbookCourseFeeImport.tsx", "utf8");
  const migration = fs.readFileSync("drizzle/0017_annual_fee_and_university_remittances.sql", "utf8");
  assert.match(route, /adminIdentity\(req\)/);
  assert.match(route, /aiit-course-fee-workbook-v1/);
  assert.match(route, /dueDate: null/);
  assert.match(route, /Workbook import .*;/);
  assert.match(route, /tx\.delete\(universityFeeSources\)/);
  assert.match(route, /row\.reviewRequired \|\| oneTime/);
  assert.match(route, /sourceCourseTitle\(row\)/);
  assert.match(route, /disputedAmounts/);
  assert.match(route, /Conflicting workbook amount/);
  assert.match(panel, /Confirm and import workbook/);
  assert.ok(migration.includes("~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'"));
});

test("course codes are not globally unique and workbook courses retain distinct university identities", () => {
  const schema = fs.readFileSync("src/db/schema.ts", "utf8");
  const migration = fs.readFileSync("drizzle/0018_allow_course_codes_across_universities.sql", "utf8");
  assert.match(schema, /index\("courses_course_code_idx"\)\.on\(t\.courseCode\)/);
  assert.match(migration, /DROP INDEX IF EXISTS public\.courses_course_code_unique/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS courses_course_code_idx/);
});

test("public catalogue keeps undated annual schedules as references and exposes annual breakdown", () => {
  const catalog = fs.readFileSync("src/lib/university-course-catalog.ts", "utf8");
  const page = fs.readFileSync("src/app/courses/page.tsx", "utf8");
  assert.match(catalog, /fee\.billingCycle === "annual"/);
  assert.match(catalog, /!item\.dueDate/);
  assert.match(catalog, /componentBreakdown\?\.annualFees/);
  assert.match(catalog, /feeBasis === "PER_YEAR"/);
  assert.match(catalog, /annualAmountsPaise/);
  assert.match(page, /componentBreakdown: universityFeeSources\.componentBreakdown/);
  const browser = fs.readFileSync("src/components/UniversityCourseBrowser.tsx", "utf8");
  assert.match(browser, /Year \{index \+ 1\}/);
  assert.match(browser, /Year-wise fee amounts/);
});
