import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import ClientPage from "./Client";
import { getUserFromToken } from "@/lib/getUserFromToken";
import { checkAnyPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

export const dynamic = "force-dynamic";

export default async function GenerateDocumentPage() {
  const cookieStore = await cookies();
  const user = getUserFromToken(cookieStore.get("token")?.value || "");

  if (!user) redirect("/login");

  const canAccess = await checkAnyPermission(user, [
    PERMISSION_KEYS.GENERATE_FNF_SETTLEMENT,
    PERMISSION_KEYS.PAYSLIP_INITIATE,
    PERMISSION_KEYS.PAYSLIP_DISBURSED,
  ]);
  if (!canAccess) redirect("/403");

  return (
    <Suspense fallback={null}>
      <ClientPage />
    </Suspense>
  );
}
