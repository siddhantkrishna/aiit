const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("admission redirects straight into the AIIT semester-fee page", () => {
  const admission = fs.readFileSync("src/app/admission/page.tsx", "utf8");
  const paymentPage = fs.readFileSync("src/app/online-fee-payment/page.tsx", "utf8");
  const feePanel = fs.readFileSync("src/components/FeePanel.tsx", "utf8");

  assert.match(admission, /router\.replace/);
  assert.match(admission, /\/online-fee-payment\?flow=admission/);
  assert.doesNotMatch(admission, /Save your private payment recovery code/);
  assert.doesNotMatch(admission, /if \(submitted\) return/);
  assert.match(paymentPage, /autoSelectSemester=\{admissionFlow\}/);
  assert.match(feePanel, /plan: "semester"/);
  assert.match(feePanel, /No payment will be collected until the official schedule is configured/);
  assert.match(feePanel, /checkout\.razorpay\.com\/v1\/checkout\.js/);
});

test("captured Razorpay payments create a student with the registered mobile as Student ID", () => {
  const service = fs.readFileSync("src/lib/fees/service.ts", "utf8");
  const verify = fs.readFileSync("src/app/api/fees/verify/route.ts", "utf8");
  const reconcile = fs.readFileSync("src/app/api/fees/orders/[id]/route.ts", "utf8");

  assert.match(service, /ensureEnrolledStudent/);
  assert.match(service, /studentId: mobile/);
  assert.match(service, /studentStatus: "ACTIVE"/);
  assert.match(service, /applicationStatus: "ADMITTED"/);
  assert.match(service, /set\(\{ studentId: student\.id \}\)/);
  assert.match(service, /students\.mobile/);
  assert.match(verify, /setStudentCookie/);
  assert.match(reconcile, /setStudentCookie/);
});

test("student portal keeps DOB login with Student ID as the registered mobile number", () => {
  const dashboard = fs.readFileSync("src/components/StudentDashboard.tsx", "utf8");
  const env = fs.readFileSync(".env.example", "utf8");
  assert.match(dashboard, /Student ID \(registered mobile number\)/);
  assert.match(dashboard, /Date of birth/);
  assert.doesNotMatch(dashboard, /OTP/i);
  assert.doesNotMatch(env, /MSG91_STUDENT_OTP_TEMPLATE_ID/);
  assert.equal(fs.existsSync("src/app/api/student/otp/route.ts"), false);
  assert.equal(fs.existsSync("src/app/api/student/otp/verify/route.ts"), false);
  assert.equal(fs.existsSync("src/app/api/student/otp/resend/route.ts"), false);
});
