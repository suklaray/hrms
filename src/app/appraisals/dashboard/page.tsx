import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import getUserFromToken from "@/lib/getUserFromToken";
import { checkAnyPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import AppraisalDashboardClient from "./Client";

export const dynamic = "force-dynamic";

export default async function AppraisalDashboardPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value || "";
  const user = getUserFromToken(token);
  if (!user) redirect("/login");

  const allowed = await checkAnyPermission(user, [
    PERMISSION_KEYS.APPRAISAL_VIEW_OWN,
    PERMISSION_KEYS.APPRAISAL_VIEW_ASSIGNED,
    PERMISSION_KEYS.APPRAISAL_VIEW_REPORTS,
    PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY,
    PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES,
    PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT,
    PERMISSION_KEYS.APPRAISAL_REVIEW_HR,
    PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
    PERMISSION_KEYS.APPRAISAL_APPROVE,
  ]);
  if (!allowed) redirect("/403");

  return <AppraisalDashboardClient />;
}
