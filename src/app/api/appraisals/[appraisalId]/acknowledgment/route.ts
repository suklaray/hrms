
import { NextRequest, NextResponse } from "next/server";
import { AppraisalWorkflowStatus } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { isSuperAdmin } from "@/rbac/service";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ appraisalId: string }> }
) {
  try {
    // 1. Authenticate
    const auth = await checkAuth(
      req,
      PERMISSION_KEYS.APPRAISAL_SEND_FOR_ACKNOWLEDGMENT
    );

    if (auth.error) return auth.error;

    const superAdmin = isSuperAdmin(auth.user);
    const permissions = auth.permissions ?? new Set<string>();

    if (
      !superAdmin &&
      !permissions.has(
        PERMISSION_KEYS.APPRAISAL_SEND_FOR_ACKNOWLEDGMENT
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "You are not authorized to send appraisals for acknowledgment.",
        },
        { status: 403 }
      );
    }

    const actorEmpid = auth.user?.empid;
    const companyId = auth.user?.companyId;

    if (!actorEmpid || !companyId) {
      return NextResponse.json(
        {
          success: false,
          error: "User or company context is missing.",
        },
        { status: 403 }
      );
    }

    // 2. Validate appraisal ID
    const { appraisalId: rawId } = await context.params;
    const appraisalId = Number(rawId);

    if (!Number.isInteger(appraisalId) || appraisalId < 1) {
      return NextResponse.json(
        { success: false, error: "Invalid appraisal ID." },
        { status: 400 }
      );
    }

    // 3. Check appraisal
    const appraisal = await prisma.appraisal.findFirst({
      where: {
        id: appraisalId,
        company_id: companyId,
      },
      select: {
        id: true,
        status: true,
        acknowledgment_sent_at: true,
      },
    });

    if (!appraisal) {
      return NextResponse.json(
        { success: false, error: "Appraisal not found." },
        { status: 404 }
      );
    }

    if (appraisal.status !== AppraisalWorkflowStatus.FINALIZED) {
      return NextResponse.json(
        {
          success: false,
          error: "Only finalized appraisals can be sent for acknowledgment.",
        },
        { status: 400 }
      );
    }

    if (appraisal.acknowledgment_sent_at) {
      return NextResponse.json(
        {
          success: false,
          error: "This appraisal has already been sent for acknowledgment.",
        },
        { status: 409 }
      );
    }

    // 4. Atomically mark appraisal as sent
    const sentAt = new Date();

    const updateResult = await prisma.appraisal.updateMany({
      where: {
        id: appraisalId,
        company_id: companyId,
        status: AppraisalWorkflowStatus.FINALIZED,
        acknowledgment_sent_at: null,
      },
      data: {
        acknowledgment_sent_at: sentAt,
        acknowledgment_sent_by: actorEmpid,
      },
    });

    if (updateResult.count === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "This appraisal has already been sent or is no longer eligible.",
        },
        { status: 409 }
      );
    }

    // 5. Fetch updated appraisal
    const updatedAppraisal = await prisma.appraisal.findFirst({
      where: {
        id: appraisalId,
        company_id: companyId,
      },
      select: {
        id: true,
        status: true,
        employee_id: true,
        acknowledgment_status: true,
        acknowledgment_sent_at: true,
        acknowledgment_sent_by: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Appraisal sent for employee acknowledgment successfully.",
      data: updatedAppraisal,
    });
  } catch (error) {
    console.error("Send appraisal for acknowledgment failed:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Unable to send appraisal for acknowledgment.",
      },
      { status: 500 }
    );
  }
}
