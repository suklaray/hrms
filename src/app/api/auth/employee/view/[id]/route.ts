import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { canReviewEmployeeExit } from "@/lib/employeeExitAccess";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {

  const { id } = await context.params;

  const auth = await checkAuth(req, [
    PERMISSION_KEYS.EMPLOYEE_VIEW,
    PERMISSION_KEYS.EMPLOYEE_EDIT,
    PERMISSION_KEYS.EMPLOYEE_EXIT,
    PERMISSION_KEYS.EMPLOYEE_EXIT_APPROVE,
    PERMISSION_KEYS.COMPLIANCE_REQUEST_RESUBMISSION
  ]);
  if ("error" in auth) return auth.error;

  try {
    const user = await prisma.users.findUnique({
      where: { id: parseInt(id) },
      include: {
        rbacRole: true,
      },
    });

    if (!user) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }

    const employee = await prisma.employees.findUnique({
      where: { email: user.email },
    });

    let canReviewExit = false;
    const requesterUserId = Number(employee?.exitRequestedBy);
    const reviewerUserId = Number(auth.user.id);
    if (
      employee?.exitApprovalStatus === "PENDING" &&
      Number.isSafeInteger(requesterUserId) &&
      Number.isSafeInteger(reviewerUserId)
    ) {
      const [reviewer, requester, roles] = await Promise.all([
        prisma.users.findUnique({
          where: { id: reviewerUserId },
          select: { id: true, roleId: true },
        }),
        prisma.users.findUnique({
          where: { id: requesterUserId },
          select: { id: true, roleId: true },
        }),
        prisma.role.findMany({ select: { id: true, parentId: true } }),
      ]);

      canReviewExit =
        reviewer != null &&
        requester != null &&
        canReviewEmployeeExit(
          String(reviewer.id),
          String(requester.id),
          reviewer.roleId,
          requester.roleId,
          roles
        );
    }

    let addresses = [];
    let bankDetails = [];

    if (employee) {
      addresses = await prisma.addresses.findMany({
        where: { employee_id: employee.empid },
      });

      bankDetails = await prisma.bank_details.findMany({
        where: { employee_id: employee.empid },
      });
    }

    const { password: _password, ...safeUser } = user;

    return NextResponse.json({
      user: safeUser,
      employee: employee || null,
      canReviewExit,
      addresses,
      bankDetails,
    }, { status: 200 });

  } catch (error) {
    console.error("Error in employee view API:", error);
    return NextResponse.json({
      message: "Internal Server Error",
      error: (error as Error).message,
    }, { status: 500 });
  }
}
