import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import getUserFromToken from "@/lib/getUserFromToken";
import { checkAnyPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import AppraisalTemplatesClient from "./Client";

export const dynamic = "force-dynamic";

export default async function AppraisalTemplatesPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value || "";
  const user = getUserFromToken(token);
  if (!user) redirect("/login");

  const allowed = await checkAnyPermission(user, [
    PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES,
  ]);
  if (!allowed) redirect("/403");

  return <AppraisalTemplatesClient />;
}
