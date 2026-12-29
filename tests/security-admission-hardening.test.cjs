const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const ts = require("typescript");
require.extensions[".ts"] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
process.env.JWT_SECRET = "aiit-hardening-test-secret";

const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === "@/db") return { db: {} };
  if (request === "@/db/schema") return { studentLoginAttempts: {} };
  return originalLoad.call(this, request, parent, isMain);
};
const rateLimit = require('../src/lib/admin-login-rate-limit.ts');
Module._load = originalLoad;
const { verifyAdminToken, requireAdmin } = require('../src/lib/admin-auth.ts');
const { securePostgresPoolConfig } = require('../src/lib/database-connection.ts');
const { verifiedDocumentExtension } = require('../src/lib/document-validation.ts');
const jwt = require('jsonwebtoken');

test('administrator throttling scopes are HMAC-only, namespaced and separately bounded', () => {
  const first = rateLimit.createAdminLoginScopes(' ADMIN@AIIT.EXAMPLE ', '203.0.113.10');
  const same = rateLimit.createAdminLoginScopes('admin@aiit.example', '203.0.113.10');
  const otherIp = rateLimit.createAdminLoginScopes('admin@aiit.example', '203.0.113.11');
  assert.deepEqual(first, same);
  assert.equal(first[0].maxAttempts, 5);
  assert.equal(first[1].maxAttempts, 20);
  assert.notEqual(first[0].hash, 'admin@aiit.example');
  assert.notEqual(first[1].hash, otherIp[1].hash);
  assert.equal(first[0].hash, otherIp[0].hash);
});

test('administrator lockout is active only until its expiry', () => {
  const now = Date.now();
  assert.equal(rateLimit.hasActiveLoginLock([{ lockedUntil: new Date(now + 1000) }], now), true);
  assert.equal(rateLimit.hasActiveLoginLock([{ lockedUntil: new Date(now - 1000) }], now), false);
  assert.equal(rateLimit.hasActiveLoginLock([{ lockedUntil: null }], now), false);
});

test('server-side admin token verification rejects malformed and non-admin tokens', () => {
  const valid = jwt.sign({ id: 7, email: 'admin@aiit.example' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const student = jwt.sign({ id: 7, email: 'admin@aiit.example', role: 'student' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const invalidId = jwt.sign({ id: '7', email: 'admin@aiit.example' }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal(verifyAdminToken(valid).id, 7);
  assert.equal(verifyAdminToken(student), null);
  assert.equal(verifyAdminToken(invalidId), null);
  assert.equal(verifyAdminToken('not-a-token'), null);
  assert.equal(requireAdmin({ cookies: { get: () => ({ value: valid }) } }).id, 7);
});

test('PostgreSQL connection config strips insecure URL SSL overrides and requires certificate verification', () => {
  const config = securePostgresPoolConfig('postgresql://user:pass@db.example/aiit?sslmode=no-verify&ssl=0&application_name=AIIT');
  const url = new URL(config.connectionString);
  assert.equal(url.searchParams.has('sslmode'), false);
  assert.equal(url.searchParams.has('ssl'), false);
  assert.equal(url.searchParams.get('application_name'), 'AIIT');
  assert.equal(config.ssl.rejectUnauthorized, true);
  const ca = '-----BEGIN CERTIFICATE-----\\npublic-test-certificate\\n-----END CERTIFICATE-----';
  const withCa = securePostgresPoolConfig('postgresql://user:pass@db.example/aiit?sslmode=require', ca);
  assert.equal(withCa.ssl.ca, ca.replace(/\\n/g, '\n'));
  assert.equal(withCa.ssl.rejectUnauthorized, true);
  assert.throws(() => securePostgresPoolConfig('postgresql://db.example/aiit', 'not a PEM certificate'), /PEM-encoded/);
  assert.throws(() => securePostgresPoolConfig('https://db.example/aiit'), /PostgreSQL/);
});

test('admission document MIME declarations must match actual file signatures', () => {
  const pdf = Buffer.from('%PDF-1.7 sample');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0xff, 0xd9]);
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png, 0);
  png.write('IHDR', 12, 'ascii');
  const webp = Buffer.alloc(16); webp.write('RIFF', 0, 'ascii'); webp.writeUInt32LE(8, 4); webp.write('WEBP', 8, 'ascii');
  assert.equal(verifiedDocumentExtension('application/pdf', pdf), 'pdf');
  assert.equal(verifiedDocumentExtension('image/jpeg', jpeg), 'jpg');
  assert.equal(verifiedDocumentExtension('image/png', png), 'png');
  assert.equal(verifiedDocumentExtension('image/webp', webp), 'webp');
  assert.equal(verifiedDocumentExtension('application/pdf', jpeg), null);
  assert.equal(verifiedDocumentExtension('image/gif', Buffer.from('GIF89a')), null);
});


test('admission submits form data separately from authenticated document uploads', () => {
  const admissionPage = fs.readFileSync('src/app/admission/page.tsx', 'utf8');
  const documentRoute = fs.readFileSync('src/app/api/applications/documents/route.ts', 'utf8');
  assert.match(admissionPage, /formData\.delete\(key\)/);
  assert.match(admissionPage, /\/api\/applications\/documents/);
  assert.match(admissionPage, /MAX_DOCUMENT_UPLOAD_BYTES = 4 \* 1024 \* 1024/);
  assert.match(documentRoute, /identity\(req\)/);
  assert.match(documentRoute, /MAX_DOCUMENT_FILE_SIZE = 4 \* 1024 \* 1024/);
  assert.match(documentRoute, /verifiedDocumentExtension/);
  assert.match(documentRoute, /import \{ feeResponse, identity, sameOrigin \} from "@\/lib\/fees\/auth"/);
});


test('online and Tamnar inquiries capture and persist an optional reference name', () => {
  const onlineForm = fs.readFileSync('src/app/online-inquiry/page.tsx', 'utf8');
  const tamnarForm = fs.readFileSync('src/app/tamnar/inquiry/page.tsx', 'utf8');
  const onlineRoute = fs.readFileSync('src/app/api/online-inquiry/route.ts', 'utf8');
  const adminRoute = fs.readFileSync('src/app/api/admin/leads/route.ts', 'utf8');
  const leadsPage = fs.readFileSync('src/app/admin/dashboard/leads/page.tsx', 'utf8');
  const schema = fs.readFileSync('src/db/schema.ts', 'utf8');
  const migration = fs.readFileSync('drizzle/0014_lead_reference_name.sql', 'utf8');

  assert.match(onlineForm, /name="referenceName"/);
  assert.match(tamnarForm, /name="referenceName"/);
  assert.match(tamnarForm, /referenceName: String\(form\.get\("referenceName"\)/);
  assert.match(onlineRoute, /referenceName: clean\(body\.referenceName, 120\)/);
  assert.match(adminRoute, /referenceName: String\(body\.referenceName/);
  assert.match(adminRoute, /ilike\(leads\.referenceName/);
  assert.match(leadsPage, /lead\.referenceName/);
  assert.match(schema, /referenceName: varchar\("reference_name"/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS reference_name/);
});
