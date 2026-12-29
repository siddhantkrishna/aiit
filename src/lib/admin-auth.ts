import type { NextRequest } from "next/server";
import jwt, { type JwtPayload } from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET;

export function verifyAdminToken(token: string | undefined | null): JwtPayload | null {
  if (!JWT_SECRET || !token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded === 'string' || !Number.isSafeInteger(decoded.id) || typeof decoded.email !== 'string' || !decoded.email.trim() || decoded.role !== undefined) return null;
    return decoded as JwtPayload;
  } catch {
    return null;
  }
}

export function requireAdmin(req: NextRequest) {
  if (!JWT_SECRET) throw new Error("JWT_SECRET is not configured");
  return verifyAdminToken(req.cookies.get("admin_token")?.value);
}
