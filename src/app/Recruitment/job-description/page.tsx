import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Client from "./client";
import { getUserFromToken } from "@/lib/getUserFromToken";
import { getUserPermissions } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Job Descriptions - HRMS",
};

// Permissions that grant access to this page (any one is enough)
const REQUIRED_ANY = [
  PERMISSION_KEYS.JD_VIEW,
  PERMISSION_KEYS.JD_CREATE,
];

export default async function JobDescriptionsPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value || "";
  const user = getUserFromToken(token);

  if (!user) {
    redirect("/login");
  }

  const permissions = await getUserPermissions(user);   // Set<string>
  const hasAccess = REQUIRED_ANY.some((p) => permissions.has(p));

  if (!hasAccess) {
    redirect("/403");
  }

  return <Client permissions={Array.from(permissions)} />;
}