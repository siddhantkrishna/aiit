const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const migration = read("drizzle/0015_university_catalog_additions.sql");

const requested = [
  "Smart O System",
  "Atal Bihari Vajpayee University",
  "Swami Vivekanand University",
  "Chaudhary Charan Singh University, Meerut",
  "ISBM University",
  "Kalinga University",
  "Sri Krishna Global University",
  "MATS University",
];

test("institution migration adds every requested catalogue entry", () => {
  for (const name of requested) assert.ok(migration.includes(name), `Missing ${name}`);
  assert.match(migration, /WHERE NOT EXISTS/i);
  assert.match(migration, /institution_type SET NOT NULL/i);
  assert.doesNotMatch(migration, /Smart4 System/i);
});

test("Smart O System is explicitly classified as a certification body", () => {
  assert.match(migration, /\('Smart O System', 'CERTIFICATION_BODY'\)/);
  assert.match(read("src/app/admission/page.tsx"), /Certification body/);
  assert.match(read("src/app/universities/page.tsx"), /Certification body/);
  assert.match(read("src/app/admin/dashboard/universities/page.tsx"), /CERTIFICATION_BODY/);
});

test("institution type is stored and maintained through the API and admin form", () => {
  assert.match(read("src/db/schema.ts"), /institutionType: varchar\("institution_type"/);
  assert.match(read("src/app/api/universities/route.ts"), /institutionType:/);
  assert.match(read("src/app/api/universities/[id]/route.ts"), /institutionType:/);
  assert.match(read("src/app/admin/dashboard/universities/page.tsx"), /value="CERTIFICATION_BODY"/);
});
