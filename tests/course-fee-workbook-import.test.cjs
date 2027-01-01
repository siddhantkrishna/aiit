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
  assert.equal(rows.filter(r => Array.isArray(r.annualFees) && r.annualFees.length && !/one-time programme fee/i.test(r.feeNote)).length, 160);
  assert.equal(rows.filter(r => !r.annualFees || !r.annualFees.length || /one-time programme fee/i.test(r.feeNote)).length, 88);
  assert.equal(rows.filter(r => r.reviewRequired).length, 8);
  assert.equal(new Set(rows.map(r => r.universityKey)).size, 7);
});

test("workbook import is admin-gated, versioned and replaces older source rows", () => {
  const route = fs.readFileSync("src/app/api/admin/payments/import-course-workbook/route.ts", "utf8");
  const panel = fs.readFileSync("src/components/WorkbookCourseFeeImport.tsx", "utf8");
  const migration = fs.readFileSync("drizzle/0017_annual_fee_and_university_remittances.sql", "utf8");
  assert.match(route, /adminIdentity\(req\)/);
  assert.match(route, /aiit-course-fee-workbook-v1/);
  assert.match(route, /dueDate: null/);
  assert.match(route, /Workbook import .*;/);
  assert.match(route, /tx\.delete\(universityFeeSources\)/);
  assert.match(route, /row\.reviewRequired \|\| oneTime/);
  assert.match(route, /courseName: \(row\.fullName \|\| row\.name\)/);
  assert.match(panel, /Confirm and import workbook/);
  assert.ok(migration.includes("~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}
  assert.match(migration, /\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$/);
});

test("public catalogue keeps undated annual schedules as reference listings", () => {
  const catalog = fs.readFileSync("src/lib/university-course-catalog.ts", "utf8");
  assert.match(catalog, /fee\.billingCycle === "annual"/);
  assert.match(catalog, /!item\.dueDate/);
  assert.match(catalog, /course\.fullName/);
});
"));
  assert.match(migration, /\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$/);
});

test("public catalogue keeps undated annual schedules as reference listings", () => {
  const catalog = fs.readFileSync("src/lib/university-course-catalog.ts", "utf8");
  assert.match(catalog, /fee\.billingCycle === "annual"/);
  assert.match(catalog, /!item\.dueDate/);
  assert.match(catalog, /course\.fullName/);
});
