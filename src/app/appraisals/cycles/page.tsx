import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import getUserFromToken from "@/lib/getUserFromToken";
import { checkAnyPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import AppraisalCyclesClient from "./Client";

export const dynamic = "force-dynamic";

export default async function AppraisalCyclesPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value || "";
  const user = getUserFromToken(token);
  if (!user) redirect("/login");

  const allowed = await checkAnyPermission(user, [
    PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES,
    PERMISSION_KEYS.APPRAISAL_APPROVE_CYCLE,
  ]);
  if (!allowed) redirect("/403");

  const canManage = await checkAnyPermission(user, [PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES]);
  const canApprove = await checkAnyPermission(user, [PERMISSION_KEYS.APPRAISAL_APPROVE_CYCLE]);

  return <AppraisalCyclesClient canManage={canManage} canApprove={canApprove} />;
}
