import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import getUserFromToken from "@/lib/getUserFromToken";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import AppraisalReportsClient from "./Client";

export const dynamic = "force-dynamic";

export default async function AppraisalReportsPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value || "";
  const user = getUserFromToken(token);
  if (!user) redirect("/login");
  if (!(await checkPermission(user, PERMISSION_KEYS.APPRAISAL_VIEW_REPORTS))) {
    redirect("/403");
  }
  return <AppraisalReportsClient />;
}
