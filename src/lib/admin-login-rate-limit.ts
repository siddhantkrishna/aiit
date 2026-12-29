import { createHmac } from "node:crypto";
import { inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { studentLoginAttempts } from "@/db/schema";

export type AdminLoginScope = { hash: string; maxAttempts: number };
type LockRow = { lockedUntil: Date | null };
const ACCOUNT_MAX_ATTEMPTS = 5;
const IP_MAX_ATTEMPTS = 20;

/**
 * Reuses the existing HMAC-only login-attempt table. Explicit namespaces
 * keep administrator email/IP buckets separate from student mobile buckets.
 */
export function createAdminLoginScopes(email: string, clientIp?: string | null): AdminLoginScope[] {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) throw new Error("Administrator email is required");
  const digest = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  const scopes: AdminLoginScope[] = [{ hash: digest('aiit:admin-login:email:' + normalizedEmail), maxAttempts: ACCOUNT_MAX_ATTEMPTS }];
  if (clientIp) scopes.push({ hash: digest('aiit:admin-login:ip:' + clientIp.trim()), maxAttempts: IP_MAX_ATTEMPTS });
  return scopes;
}

export function hasActiveLoginLock(rows: readonly LockRow[], now = Date.now()): boolean {
  return rows.some(row => row.lockedUntil instanceof Date && row.lockedUntil.getTime() > now);
}

export async function isAdminLoginBlocked(scopes: readonly AdminLoginScope[]): Promise<boolean> {
  const hashes = scopes.map(scope => scope.hash);
  if (!hashes.length) return false;
  const rows = await db.select({ lockedUntil: studentLoginAttempts.lockedUntil })
    .from(studentLoginAttempts).where(inArray(studentLoginAttempts.scopeHash, hashes));
  return hasActiveLoginLock(rows);
}

export async function recordAdminLoginFailure(scopes: readonly AdminLoginScope[]): Promise<void> {
  await db.transaction(async tx => {
    for (const scope of scopes) {
      await tx.insert(studentLoginAttempts).values({
        scopeHash: scope.hash, failedCount: 1, windowStartedAt: new Date(), updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: studentLoginAttempts.scopeHash,
        set: {
          failedCount: sql.raw("CASE WHEN window_started_at < now() - interval '15 minutes' THEN 1 ELSE failed_count + 1 END"),
          windowStartedAt: sql.raw("CASE WHEN window_started_at < now() - interval '15 minutes' THEN now() ELSE window_started_at END"),
          lockedUntil: sql.raw("CASE WHEN window_started_at >= now() - interval '15 minutes' AND failed_count >= " + String(scope.maxAttempts - 1) + " THEN now() + interval '15 minutes' ELSE NULL END"),
          updatedAt: new Date(),
        },
      });
    }
    await tx.delete(studentLoginAttempts).where(lt(studentLoginAttempts.updatedAt, sql.raw("now() - interval '24 hours'")));
  });
}

export async function clearAdminLoginFailures(scopes: readonly AdminLoginScope[]): Promise<void> {
  const hashes = scopes.map(scope => scope.hash);
  if (hashes.length) await db.delete(studentLoginAttempts).where(inArray(studentLoginAttempts.scopeHash, hashes));
}
