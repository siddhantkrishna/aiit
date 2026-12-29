import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyAdminToken } from "@/lib/admin-auth";
import AdminDashboardShell from "./AdminDashboardShell";

export default async function AdminDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const admin = verifyAdminToken(cookieStore.get("admin_token")?.value);
  if (!admin) redirect("/admin/login");
  return <AdminDashboardShell>{children}</AdminDashboardShell>;
}
