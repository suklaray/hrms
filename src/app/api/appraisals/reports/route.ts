import { NextRequest, NextResponse } from "next/server";
import {
  AppraisalAssessmentType,
  AppraisalWorkflowStatus,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { isSuperAdmin } from "@/rbac/service";
import prisma from "@/lib/prisma";

const workflowStatuses = new Set<string>(Object.values(AppraisalWorkflowStatus));

function csvCell(value: unknown) {
  const raw = value == null ? "" : String(value);
  const text = /^[\t\r ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_VIEW_REPORTS);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  if (!companyId) {
    return NextResponse.json(
      { error: "Company context is required." },
      { status: 403 }
    );
  }

  const permissions = auth.permissions ?? new Set<string>();
  const privileged = isSuperAdmin(auth.user);
  const canViewCompensation =
    privileged || permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_COMPENSATION);
  const canViewPromotion =
    privileged || permissions.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION);
  const params = req.nextUrl.searchParams;
  const cycleIdValue = params.get("cycleId");
  const cycleId = cycleIdValue ? Number(cycleIdValue) : undefined;
  const departmentIdValue = params.get("departmentId");
  const departmentId = departmentIdValue ? Number(departmentIdValue) : undefined;
  const ratingValue = params.get("finalRating");
  const finalRating = ratingValue ? Number(ratingValue) : undefined;
  const status = params.get("status") || undefined;
  if (
    (cycleId !== undefined && (!Number.isInteger(cycleId) || cycleId < 1)) ||
    (departmentId !== undefined &&
      (!Number.isInteger(departmentId) || departmentId < 1)) ||
    (finalRating !== undefined &&
      (!Number.isFinite(finalRating) || finalRating < 1 || finalRating > 5)) ||
    (status !== undefined && !workflowStatuses.has(status))
  ) {
    return NextResponse.json({ error: "Invalid report filter." }, { status: 400 });
  }

  try {
    const where: Parameters<typeof prisma.appraisal.findMany>[0]["where"] = {
      company_id: companyId,
      ...(cycleId === undefined ? {} : { cycle_id: cycleId }),
      ...(status ? { status: status as AppraisalWorkflowStatus } : {}),
      ...(finalRating === undefined
        ? {}
        : { final_rating: finalRating }),
      ...(params.get("designation")
        ? { employee_position_snapshot: params.get("designation")! }
        : {}),
      ...(params.get("employee")
        ? {
            OR: [
              {
                employee_name_snapshot: {
                  contains: params.get("employee")!,
                },
              },
              { employee_id: { contains: params.get("employee")! } },
            ],
          }
        : {}),
      ...(params.get("manager")
        ? {
            assessments: {
              some: {
                assessment_type: AppraisalAssessmentType.MANAGER,
                reviewer_empid: { contains: params.get("manager")! },
              },
            },
          }
        : {}),
    };

    if (departmentId !== undefined) {
      const positions = await prisma.positions.findMany({
        where: { department_id: departmentId },
        select: { position_name: true },
      });
      const positionNames = [
        ...new Set<string>(positions.map((position) => position.position_name)),
      ];
      where.employee_position_snapshot = { in: positionNames };
    }

    const rows = await prisma.appraisal.findMany({
      where,
      select: {
        id: true,
        employee_id: true,
        employee_name_snapshot: true,
        employee_position_snapshot: true,
        status: true,
        final_rating: true,
        outcome: true,
        compensation_recommendation: true,
        payroll_implementation_status: true,
        acknowledgment_status: true,
        finalized_at: true,
        cycle: { select: { id: true, name: true } },
        assessments: {
          where: {
            assessment_type: {
              in: [AppraisalAssessmentType.SELF, AppraisalAssessmentType.MANAGER],
            },
          },
          select: {
            assessment_type: true,
            reviewer_empid: true,
            reviewer: { select: { name: true } },
            promotion_recommendation: true,
            salary_increment_recommendation: true,
          },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 5000,
    });

    const positions = rows.length
      ? await prisma.positions.findMany({
          where: {
            position_name: {
              in: [
                ...new Set<string>(
                  rows
                    .map((row) => row.employee_position_snapshot)
                    .filter((name): name is string => Boolean(name))
                ),
              ],
            },
          },
          select: {
            position_name: true,
            department: { select: { name: true } },
          },
        })
      : [];
    const departmentByPosition = new Map<string, string>();
    for (const position of positions) {
      if (!position.department) continue;
      const current = departmentByPosition.get(position.position_name);
      if (current && current !== position.department.name) {
        departmentByPosition.set(position.position_name, "Multiple departments");
      } else {
        departmentByPosition.set(position.position_name, position.department.name);
      }
    }

    const output = rows.map((row) => {
      const manager = row.assessments.find(
        (assessment) =>
          assessment.assessment_type === AppraisalAssessmentType.MANAGER
      );
      return {
        appraisalId: row.id,
        cycleId: row.cycle.id,
        cycle: row.cycle.name,
        employeeId: row.employee_id,
        employee: row.employee_name_snapshot,
        designation: row.employee_position_snapshot,
        department: row.employee_position_snapshot
          ? departmentByPosition.get(row.employee_position_snapshot) ?? null
          : null,
        manager: manager?.reviewer.name ?? null,
        managerId: manager?.reviewer_empid ?? null,
        status: row.status,
        finalRating: row.final_rating == null ? null : Number(row.final_rating),
        outcome: row.outcome,
        ...(canViewCompensation
          ? {
              compensationRecommendation:
                row.compensation_recommendation == null
                  ? null
                  : Number(row.compensation_recommendation),
              salaryIncrementRecommendation:
                manager?.salary_increment_recommendation ?? null,
              payrollImplementationStatus: row.payroll_implementation_status,
            }
          : {}),
        ...(canViewPromotion
          ? {
              promotionRecommendation:
                manager?.promotion_recommendation ?? null,
            }
          : {}),
        acknowledgmentStatus: row.acknowledgment_status,
        finalizedAt: row.finalized_at?.toISOString() ?? null,
      };
    });

    if (params.get("format") === "csv") {
      const headers = [
        "Appraisal ID",
        "Cycle",
        "Employee ID",
        "Employee",
        "Department",
        "Designation",
        "Manager",
        "Status",
        "Final Rating",
        "Outcome",
        ...(canViewCompensation
          ? [
              "Compensation Recommendation",
              "Salary Increment Recommendation",
              "Payroll Implementation Status",
            ]
          : []),
        ...(canViewPromotion ? ["Promotion Recommendation"] : []),
        "Acknowledgment Status",
        "Finalized At",
      ];
      const lines = [
        headers,
        ...output.map((row) => [
          row.appraisalId,
          row.cycle,
          row.employeeId,
          row.employee,
          row.department,
          row.designation,
          row.manager,
          row.status,
          row.finalRating,
          row.outcome,
          ...(canViewCompensation
            ? [
                row.compensationRecommendation,
                row.salaryIncrementRecommendation,
                row.payrollImplementationStatus,
              ]
            : []),
          ...(canViewPromotion ? [row.promotionRecommendation] : []),
          row.acknowledgmentStatus,
          row.finalizedAt,
        ]),
      ];
      return new NextResponse(
        `\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}`,
        {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="appraisal-report.csv"',
            "Cache-Control": "no-store",
          },
        }
      );
    }

    return NextResponse.json({ reports: output, limit: 5000 });
  } catch (error) {
    console.error("Appraisal report query failed:", error);
    return NextResponse.json(
      { error: "Unable to generate the appraisal report." },
      { status: 500 }
    );
  }
}
