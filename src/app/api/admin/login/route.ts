import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { admin } from "@/db/schema";
import { sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { clearAdminLoginFailures, createAdminLoginScopes, isAdminLoginBlocked, recordAdminLoginFailure } from "@/lib/admin-login-rate-limit";

const JWT_SECRET = process.env.JWT_SECRET;
const NO_STORE = { 'Cache-Control': 'no-store' };

function requestIp(req: NextRequest): string | null {
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp && isIP(realIp)) return realIp;
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded && isIP(forwarded) ? forwarded : null;
}

export async function POST(req: NextRequest) {
  try {
    if (!JWT_SECRET) {
      console.error('JWT_SECRET is not configured.');
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500, headers: NO_STORE });
    }
    const body = await req.json();
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!email || !password || email.length > 255 || password.length > 1024) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401, headers: NO_STORE });
    }
    const scopes = createAdminLoginScopes(email, requestIp(req));
    if (await isAdminLoginBlocked(scopes)) {
      return NextResponse.json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, { status: 429, headers: { ...NO_STORE, 'Retry-After': '900' } });
    }
    const [user] = await db.select().from(admin).where(sql`lower(${admin.email}) = ${email.toLowerCase()}`).limit(1);
    const valid = !!user && await bcrypt.compare(password, user.password);
    if (!valid) {
      await recordAdminLoginFailure(scopes);
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401, headers: NO_STORE });
    }
    await clearAdminLoginFailures(scopes);
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '24h' });
    const response = NextResponse.json({ success: true, name: user.name }, { headers: NO_STORE });
    response.cookies.set('admin_token', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 86400, path: '/' });
    return response;
  } catch (error) {
    console.error('Admin login failed:', error instanceof Error ? error.name : 'UnknownError');
    return NextResponse.json({ error: 'Login failed' }, { status: 503, headers: NO_STORE });
  }
}

export const dynamic = "force-dynamic";
