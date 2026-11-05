import { EmployeeExitApprovalStatus, UserActiveStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { checkAuth } from "@/lib/apiAuth";
import prisma from "@/lib/prisma";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { canReviewEmployeeExit } from "@/lib/employeeExitAccess";

type RouteContext = {
  params: Promise<{ empid: string }>;
};

function isValidExitDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === value
  );
}

function employeeResponse(employee: {
  empid: number;
  isExit: boolean;
  exitDate: Date | null;
  exitReason: string | null;
  exitApprovalStatus: EmployeeExitApprovalStatus | null;
  exitRejectionReason: string | null;
}) {
  return {
    empid: employee.empid,
    isExit: employee.isExit,
    exitDate: employee.exitDate,
    exitReason: employee.exitReason,
    exitApprovalStatus: employee.exitApprovalStatus,
    exitRejectionReason: employee.exitRejectionReason,
  };
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await checkAuth(req, PERMISSION_KEYS.EMPLOYEE_EXIT);
    if (auth.error) return auth.error;
    if (!auth.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { empid } = await params;
    if (!empid) {
      return NextResponse.json({ error: "Employee ID is required." }, { status: 400 });
    }

    const body = await req.json();
    const exitDateValue: unknown = body.exitDate;
    const exitReason =
      typeof body.exitReason === "string" ? body.exitReason.trim() : "";

    if (!isValidExitDate(exitDateValue)) {
      return NextResponse.json({ error: "A valid exit date is required." }, { status: 400 });
    }
    if (!exitReason) {
      return NextResponse.json({ error: "Reason for exit is required." }, { status: 400 });
    }
    if (exitReason.length > 2000) {
      return NextResponse.json(
        { error: "The exit reason cannot exceed 2000 characters." },
        { status: 400 }
      );
    }

    const parsedDate = new Date(`${exitDateValue}T00:00:00.000Z`);
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.users.findUnique({
        where: { empid },
        select: {
          employeeProfile: {
            select: { empid: true, isExit: true, exitApprovalStatus: true },
          },
        },
      });

      if (!user?.employeeProfile) return { kind: "not-found" as const };
      if (user.employeeProfile.isExit) return { kind: "already-exited" as const };
      if (user.employeeProfile.exitApprovalStatus === EmployeeExitApprovalStatus.PENDING) {
        return { kind: "already-pending" as const };
      }

      const updated = await tx.employees.updateMany({
        where: {
          empid: user.employeeProfile.empid,
          isExit: false,
          OR: [
            { exitApprovalStatus: null },
            { exitApprovalStatus: EmployeeExitApprovalStatus.REJECTED },
          ],
        },
        data: {
          exitDate: parsedDate,
          exitReason,
          exitApprovalStatus: EmployeeExitApprovalStatus.PENDING,
          exitRequestedBy: String(auth.user.id),
          exitRequestedAt: new Date(),
          exitRejectionReason: null,
          exitRejectedBy: null,
          exitRejectedAt: null,
          exitApprovedBy: null,
          exitApprovedAt: null,
        },
      });

      if (updated.count !== 1) return { kind: "conflict" as const };
      const employee = await tx.employees.findUniqueOrThrow({
        where: { empid: user.employeeProfile.empid },
        select: {
          empid: true,
          isExit: true,
          exitDate: true,
          exitReason: true,
          exitApprovalStatus: true,
          exitRejectionReason: true,
        },
      });
      return { kind: "submitted" as const, employee };
    });

    if (result.kind === "not-found") {
      return NextResponse.json({ error: "Linked employee record not found." }, { status: 404 });
    }
    if (result.kind === "already-exited") {
      return NextResponse.json({ error: "Exit has already been approved for this employee." }, { status: 409 });
    }
    if (result.kind === "already-pending" || result.kind === "conflict") {
      return NextResponse.json({ error: "An exit request is already pending review." }, { status: 409 });
    }

    return NextResponse.json(
      {
        success: true,
        message: "Employee exit request submitted for approval.",
        employee: employeeResponse(result.employee),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Employee exit request API error:", error);
    return NextResponse.json(
      { error: "Failed to submit employee exit request." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    const auth = await checkAuth(req, PERMISSION_KEYS.EMPLOYEE_EXIT_APPROVE);
    if (auth.error) return auth.error;
    if (!auth.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { empid } = await params;
    const body = await req.json();
    const action: unknown = body.action;
    const rejectionReason =
      typeof body.rejectionReason === "string" ? body.rejectionReason.trim() : "";

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { error: "Action must be either approve or reject." },
        { status: 400 }
      );
    }
    if (action === "reject" && !rejectionReason) {
      return NextResponse.json({ error: "A rejection reason is required." }, { status: 400 });
    }
    if (rejectionReason.length > 2000) {
      return NextResponse.json(
        { error: "The rejection reason cannot exceed 2000 characters." },
        { status: 400 }
      );
    }

    const reviewerId = String(auth.user.id);
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.users.findUnique({
        where: { empid },
        select: {
          empid: true,
          employeeProfile: {
            select: {
              empid: true,
              isExit: true,
              exitApprovalStatus: true,
              exitRequestedBy: true,
              exitDate: true,
              exitReason: true,
            },
          },
        },
      });

      if (!user?.employeeProfile) return { kind: "not-found" as const };
      const employee = user.employeeProfile;
      if (employee.isExit || employee.exitApprovalStatus !== EmployeeExitApprovalStatus.PENDING) {
        return { kind: "not-pending" as const };
      }

      const reviewerUserId = Number(reviewerId);
      const requesterUserId = Number(employee.exitRequestedBy);
      if (!Number.isSafeInteger(reviewerUserId) || !Number.isSafeInteger(requesterUserId)) {
        return { kind: "not-authorized" as const };
      }

      const [reviewer, requester, roles] = await Promise.all([
        tx.users.findUnique({
          where: { id: reviewerUserId },
          select: { id: true, roleId: true },
        }),
        tx.users.findUnique({
          where: { id: requesterUserId },
          select: { id: true, roleId: true },
        }),
        tx.role.findMany({ select: { id: true, parentId: true } }),
      ]);

      if (!reviewer || !requester) return { kind: "not-authorized" as const };
      if (
        !canReviewEmployeeExit(
          String(reviewer.id),
          String(requester.id),
          reviewer.roleId,
          requester.roleId,
          roles
        )
      ) {
        return { kind: "not-authorized" as const };
      }

      const updated = await tx.employees.updateMany({
        where: {
          empid: employee.empid,
          isExit: false,
          exitApprovalStatus: EmployeeExitApprovalStatus.PENDING,
        },
        data:
          action === "approve"
            ? {
                isExit: true,
                exitApprovalStatus: EmployeeExitApprovalStatus.APPROVED,
                exitApprovedBy: reviewerId,
                exitApprovedAt: new Date(),
                exitRejectionReason: null,
                exitRejectedBy: null,
                exitRejectedAt: null,
              }
            : {
                exitApprovalStatus: EmployeeExitApprovalStatus.REJECTED,
                exitRejectionReason: rejectionReason,
                exitRejectedBy: reviewerId,
                exitRejectedAt: new Date(),
              },
      });

      if (updated.count !== 1) return { kind: "not-pending" as const };
      if (action === "approve") {
        await tx.users.update({
          where: { empid },
          data: { is_active: UserActiveStatus.INACTIVE },
        });
      }

      const updatedEmployee = await tx.employees.findUniqueOrThrow({
        where: { empid: employee.empid },
        select: {
          empid: true,
          isExit: true,
          exitDate: true,
          exitReason: true,
          exitApprovalStatus: true,
          exitRejectionReason: true,
        },
      });
      return { kind: "updated" as const, employee: updatedEmployee };
    });

    if (result.kind === "not-found") {
      return NextResponse.json({ error: "Linked employee record not found." }, { status: 404 });
    }
    if (result.kind === "not-pending") {
      return NextResponse.json(
        { error: "This employee does not have a pending exit request." },
        { status: 409 }
      );
    }
    if (result.kind === "not-authorized") {
      return NextResponse.json(
        { error: "Only a senior user in the requester's RBAC hierarchy can review this exit request." },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          action === "approve"
            ? "Employee exit approved and account deactivated."
            : "Employee exit request rejected. The requester may correct and resubmit it.",
        employee: employeeResponse(result.employee),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Employee exit review API error:", error);
    return NextResponse.json(
      { error: "Failed to review employee exit request." },
      { status: 500 }
    );
  }
}
