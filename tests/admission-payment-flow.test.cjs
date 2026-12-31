const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("admission sends applicants to Applicant Corner without starting payment", () => {
 const admission=fs.readFileSync("src/app/admission/page.tsx","utf8"); const panel=fs.readFileSync("src/components/FeePanel.tsx","utf8"); const page=fs.readFileSync("src/app/applicant/page.tsx","utf8");
 assert.match(admission,/window\.location\.assign\("\/applicant"\)/); assert.doesNotMatch(admission,/autoCheckout|checkoutStarted|FeePanel/); assert.match(admission,/name="website"/);
 assert.match(page,/Applicant Corner/); assert.match(page,/autoSelectAnnual/); assert.match(panel,/Application under review/); assert.match(panel,/annual fee payment/);
});
test("annual fee plans are approval-gated and unlock one due academic year at a time", () => {
 const service=fs.readFileSync("src/lib/fees/service.ts","utf8"); const schema=fs.readFileSync("src/db/schema.ts","utf8"); const admin=fs.readFileSync("src/lib/fees/admin.ts","utf8");
 assert.match(schema,/billingCycle/); assert.match(schema,/academicYear/); assert.match(schema,/universityRemittances/); assert.match(service,/item\.academicYear === firstUnpaidAcademicYear/); assert.match(service,/item\.dueDate <= today/); assert.match(service,/Admissions approval is required before payment can be collected/); assert.match(service,/studentId: mobile/); assert.match(admin,/billingCycle = body\.billingCycle/);
});
test("student login remains Student ID mobile plus DOB without OTP", () => { const dashboard=fs.readFileSync("src/components/StudentDashboard.tsx","utf8"); assert.match(dashboard,/Student ID \(registered mobile number\)/); assert.match(dashboard,/Date of birth/); assert.doesNotMatch(dashboard,/OTP/i); });