const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("inquiry follow-ups are recorded against the existing lead follow-up table", () => {
  const schema = fs.readFileSync("src/db/schema.ts", "utf8");
  const route = fs.readFileSync("src/app/api/admin/leads/[id]/follow-ups/route.ts", "utf8");
  const leadsRoute = fs.readFileSync("src/app/api/admin/leads/route.ts", "utf8");
  const page = fs.readFileSync("src/app/admin/dashboard/leads/page.tsx", "utf8");

  assert.match(schema, /export const leadFollowUps = pgTable\("lead_follow_ups"/);
  assert.match(schema, /createdBy: bigint\("created_by"/);
  assert.match(route, /requireAdmin\(req\)/);
  assert.match(route, /FOLLOW_UP_METHODS/);
  assert.match(route, /result: method/);
  assert.match(route, /createdBy: doneById/);
  assert.match(route, /eq\(staff\.status, "ACTIVE"\)/);
  assert.match(route, /lastContactedAt: followUpAt/);
  assert.match(leadsRoute, /followUpCount: count\(\)/);
  assert.match(leadsRoute, /and\(\.\.\.conditions\)/);
  assert.match(leadsRoute, /requireAdmin\(req\)/);
  assert.match(page, /followUpCount/);
  assert.match(page, /Contact method/);
  assert.match(page, /Done by/);
  assert.match(page, /Save follow-up/);
  assert.match(page, /View \/ log/);
});

test("follow-up channels cover common admissions contact methods", () => {
  const route = fs.readFileSync("src/app/api/admin/leads/[id]/follow-ups/route.ts", "utf8");
  for (const method of ["CALL", "WHATSAPP", "SMS", "EMAIL", "IN_PERSON", "OTHER"]) {
    assert.match(route, new RegExp('"' + method + '"'));
  }
});
