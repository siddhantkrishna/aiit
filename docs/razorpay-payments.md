# AIIT verified fee payments

## Architecture and audit

The existing college app remains Next.js / Drizzle / PostgreSQL. The original `payments` table, student fee columns and application screenshot fields are preserved as historical records. New collections use the `fee_*` ledger. Nothing in the old archive is silently promoted to verified Razorpay revenue.

The shared `documents` bucket must be private. Admission documents, historical payment screenshots and recruitment resumes are served to authenticated administrators using five-minute signed URLs; stored references and files are preserved.

The audit found manual UPI/reference submissions, no gateway verification, independent writable student balances, OR-combined payment filters, and a Drizzle mismatch: production `students.application_id` is a text admission reference, not an integer. The new enrollment path validates that reference, matching mobile and date of birth, and prevents duplicate enrollment links. New financial APIs validate authorization inside each handler; the proxy is an additional check. Admin verification rejects student/applicant JWTs.

Changed areas: admission form and submission API; fee calculation, provider, ownership, reconciliation, reporting and receipt modules in `src/lib/fees`; public payment routes in `src/app/api/fees`; admin payment routes; shared fee panels; applicant and student profiles; Payments, Accounting, Reports and overview totals; schema and migration; tests; environment example; font assets and their license. Existing request effects received small React transition fixes so lint can pass. Next.js and Zod were updated for security advisories; no unrelated application features were added.

## Database deployment

1. Take the normal Supabase backup/snapshot. Confirm this is the database attached to Vercel project `aiit`.
2. Ensure migrations `0006` through `0016` are already applied. Apply `drizzle/0017_annual_fee_and_university_remittances.sql` once, after `0016`, as the database owner using Supabase SQL Editor or a trusted migration session. Do not use `drizzle-kit push` against production. This implementation run committed the migration but did not execute it against any database.
3. The migration is additive and transactional. It creates ten ledger/access/audit tables, constraints and indexes, enables RLS and revokes browser/Data API access. It adds a unique index on non-null student application references and a NOT VALID foreign key: old orphan references are preserved, while new references must be valid. If existing duplicate links prevent the index, the migration rolls back; resolve them with admissions before retrying. Do not delete financial records to make a migration pass.
4. Existing courses require explicit fee configuration before checkout. No fees or semester counts are inferred from free-text fee descriptions. Configurations are versioned, scoped to a course and optionally university, and effective-dated. Existing plans keep their configuration snapshot.
5. No historical records or balances are rewritten. Accounts must import verified historical amounts as explicitly labeled opening credits, with unique source references, then complete the historical review. Opening credits reduce receivables but are excluded from new collections.

`npm test` provisions disposable PostgreSQL on loopback and applies this exact migration. It never reads `DATABASE_URL`. `embedded-postgres` is a development-only dependency; its platform binary is needed for the test suite.

## Razorpay and Vercel setup

Follow the official [Node integration](https://razorpay.com/docs/payments/server-integration/nodejs/integration-steps), [Orders API](https://razorpay.com/docs/api/orders/create), and [webhook verification](https://razorpay.com/docs/webhooks/validate-test) documentation.

1. Open the [Razorpay Dashboard](https://dashboard.razorpay.com/), select **Test Mode**, then **Account & Settings → API Keys → Generate Test Key**. Save the key ID and secret directly into the environment manager; never put them in chat, Git, screenshots or browser code.
2. In **Vercel → aiit → Settings → Environment Variables**, configure these server-only values for the environment under test:

   | Variable | Value/source |
   | --- | --- |
   | `RAZORPAY_KEY_ID` | Test key ID from Razorpay |
   | `RAZORPAY_KEY_SECRET` | Matching test API secret |
   | `RAZORPAY_WEBHOOK_SECRET` | Strong independent secret chosen when creating the webhook |
   | `RAZORPAY_LIVE_ENABLED` | `false` until test sign-off and account activation |
   | `DATABASE_URL` | Existing PostgreSQL connection; keep the existing value |
   | `JWT_SECRET` | Existing session secret; keep the existing value |
   | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Existing server storage configuration for admission documents |

   None of the gateway secrets use `NEXT_PUBLIC_`. The key ID is returned to an authorized checkout as required by Standard Checkout. Redeploy after environment changes. Configure Preview separately if testing on a preview host; keep Test and Live payment databases isolated.
3. Enable **automatic capture** in Razorpay payment capture settings. An authorized payment alone never counts as collection and cannot produce a paid receipt.
4. In **Account & Settings → Webhooks**, create an HTTPS webhook for the deployment being tested:

   `https://www.aiitcollege.in/api/fees/webhook`

   Use the matching preview/staging hostname when testing elsewhere. Preview deployment protection must permit Razorpay to reach this route; a Vercel login page is not a successful webhook response. Set the webhook secret to the same value as `RAZORPAY_WEBHOOK_SECRET`.
5. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`. Test and Live webhook settings and secrets are separate. Enable delivery failure alerts in Razorpay.
6. In `/admin/dashboard/payments`, open **University-wise Annual Fee Configuration**. Select the course and university, enter the full fee for each academic year, each year due date, and the university fee circular or approval reference. The annual amounts must add up to the configured programme total. No fee amounts are seeded by this change.

## Complete test-mode acceptance flow

Use an isolated test database and Razorpay Test Mode first. Do not create synthetic financial records in the production database.

1. Submit an admission form. The applicant must land in **Applicant Corner**, with an Application ID and private recovery code. No checkout or payment starts at submission.
2. In Admin → Applications, review the applicant and set the status to **APPROVED** only after verification. The status change is recorded in application history. Until approval, Applicant Corner shows Under Review and the fee APIs reject plan creation and payment orders.
3. In Admin → Payments → University-wise Annual Fee Configuration, publish the approved full amount for every academic year and its due date for the selected university/course.
4. After approval, Applicant Corner creates the annual plan. Only the earliest unpaid year can become payable, and only on or after its due date. Pay the complete current-year amount in one Razorpay transaction. Confirm provider capture, receipt, automatic student creation, Student ID equal to the registered mobile number, and Student Corner activation.
5. Confirm future years remain visible but unavailable until the prior year is fully paid and the next year reaches its due date. A direct API request for a future year must be rejected.
6. Test failed, dismissed and repeated checkouts. The application and fee plan remain saved, and the same outstanding order is reconciled. There must be only one active order per obligation.
7. In Admin → Payments → University Remittances, record a transfer with university, course, academic year, amount, date, bank/university reference and notes. The API rejects a remittance greater than net collected fees less previous remittances. Recording it never changes student receipts or balances.
8. Repeat webhook delivery, send events out of order and interrupt callback delivery. Confirm captures and receipts remain single entries and invalid signatures do not write to the ledger.
9. Issue a test refund in Razorpay and reconcile. Only provider-processed refunds reduce collected balances and remittance capacity.
10. Verify annual fee balances, the university remittance ledger, student fee history, and Student ID + DOB login. Historical semester-based contracts remain intact.

## Operations and financial rules

* Submitting the admission form creates an applicant record only. Applicant Corner displays the application status and private recovery-code access; it does not create an enrolled student or start payment.
* Admissions must approve an application before an applicant fee plan or payment order can be created. Approval changes are audited. Duplicate applications for the same mobile, including already-admitted students, are blocked under a database advisory lock. A hidden honeypot rejects basic automated submissions.
* New fee contracts use one complete academic-year obligation at a time. The next year becomes payable only after the prior year is paid and the next due date is reached. Semester contracts remain historical and are not rewritten.
* Annual fee configuration is versioned by university and course. It stores the full amount for each academic year, its due date and the approval reference. No fee is inferred from a text description or source list.
* Student collections and university remittances are separate ledgers. Remittance entries record the amount actually transferred, date, reference and academic year. The server prevents recorded remittances from exceeding net captured/offline collections less previous remittances. A remittance never changes a student fee receipt or balance.
* After the first verified annual fee capture, the system creates or links the student record, assigns the registered 10-digit mobile as Student ID and activates Student Corner. Later annual fees are paid from Student Corner when due.
* Applicant recovery codes are private and hashed at rest. A public Application ID alone never grants fee access. Lost codes require administrator identity verification and an audited reset.
* Payment orders are reserved before provider calls. Uncertain orders are reconciled by unique receipt reference. Only provider-confirmed captures create receipts. Refunds are initiated through Razorpay and reconciled from provider state.
* Net student collections are derived from captured transactions less processed refunds plus audited offline credits. University remittances are separate from student balances and collections.

## Course and annual-fee workbook import

The source workbook `ALL COURSE LIST WITH FEES STRUCTURE.xlsx` contains 248 course entries across seven populated university sheets. Three sheets (AISECT SKILL, SCOP GLOBAL UNIVERSITY, and SMARTO SYSTEMS) contain no course rows and are skipped.

- 160 entries have a validated academic-year fee schedule and are imported as annual fee configurations.
- 88 entries remain reference-only: RNTU IODE courses without a stated duration, six discounted CVRU one-time programme totals, one additional CVRU reference-only row and fee rows requiring review.
- Eight entries require manual fee review: two RNTU conflicting course-fee rows and six ISBM fee schedules, including the Executive MBA duration/split ambiguity.
- All 248 course entries remain in the catalogue. Reference-only entries do not receive payable fee configurations.
- The workbook has no annual due dates. Imported configurations use null due dates and must be replaced by an Accounts-approved annual configuration with explicit due dates before checkout is enabled.
- Admins can preview and import at Admin → Payments → Import all courses and university fee schedules. The operation matches existing course/university records, is idempotent, preserves conflicting fee versions and writes an audit entry.
- Apply `drizzle/0017_annual_fee_and_university_remittances.sql` before running the import. This code change does not execute the migration or modify a database.

## Safe Live activation

After all acceptance steps pass with Razorpay Test Mode, confirm merchant KYC, approval and activation in the Razorpay Dashboard. Obtain **Live Mode → Account & Settings → API Keys** credentials and create the corresponding Live webhook. Keep Test and Live keys, webhook secrets and databases separate. Reconcile all old test orders before changing environments; existing orders cannot be reused under another key ID.

Set Live credentials in Vercel Production only, keep `RAZORPAY_LIVE_ENABLED=false`, deploy, and verify the correct production database, configurations and webhook endpoint. After documented test-mode sign-off, set `RAZORPAY_LIVE_ENABLED=true` and redeploy. An authorized human should make and verify the first small real payment. This implementation run does not authorize or perform a real-money test, activate a merchant account, or enable live collection.
