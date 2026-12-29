import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "./src/lib/admin-auth";

const PUBLIC_ADMIN_API = new Set([
  "/api/admin/login",
  "/api/admin/logout",
  "/api/admin/verify",
]);

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const protectedPage = pathname === "/admin/dashboard" || pathname.startsWith("/admin/dashboard/");
  const protectedApi = pathname.startsWith("/api/admin/") && !PUBLIC_ADMIN_API.has(pathname);
  if (protectedPage || protectedApi) {
    let admin = null;
    try { admin = requireAdmin(req); } catch { admin = null; }
    if (!admin) {
      if (protectedPage) return NextResponse.redirect(new URL('/admin/login', req.url));
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/admin/:path*", "/admin/dashboard", "/admin/dashboard/:path*"],
};
