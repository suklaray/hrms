
import { NextRequest, NextResponse } from "next/server";
import { checkAuth } from "@/lib/apiAuth";
import { isSuperAdmin } from "@/rbac/service";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    // Authenticate first. Permission is checked below so Super Admin
    // can bypass individual appraisal permissions.
    const auth = await checkAuth(req);

    if (auth.error) return auth.error;

    const superAdmin = isSuperAdmin(auth.user);

    if (
      !superAdmin &&
      !auth.permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_DISPUTED)
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: insufficient permissions." },
        { status: 403 }
      );
    }

    const companyId = auth.user?.companyId;

    if (!superAdmin && !companyId) {
      return NextResponse.json(
        { success: false, error: "Company context is required." },
        { status: 403 }
      );
    }

    const records = await prisma.appraisal.findMany({
      where: {
        acknowledgment_status: "DISPUTED",
        ...(superAdmin ? {} : { company_id: companyId }),
      },
      select: {
        id: true,
        company_id: true,
        employee_id: true,
        employee_name_snapshot: true,
        employee_position_snapshot: true,
        status: true,
        final_rating: true,
        acknowledgment_status: true,
        acknowledgment_sent_at: true,
        acknowledged_at: true,
        acknowledgment_comment: true,
        cycle: {
          select: {
            name: true,
            cycle_type: true,
            review_start: true,
            review_end: true,
          },
        },
      },
      orderBy: [
        { acknowledged_at: "desc" },
        { id: "desc" },
      ],
    });

    return NextResponse.json({
      success: true,
      data: records,
      total: records.length,
      capabilities: {
        viewDisputed: true,
        isSuperAdmin: superAdmin,
      },
    });
  } catch (error) {
    console.error("Get disputed appraisals failed:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to load disputed appraisals.",
      },
      { status: 500 }
    );
  }
}
