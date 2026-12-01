import { NextRequest, NextResponse } from "next/server";
import {
  AppraisalAssessmentType,
  AppraisalCycleStatus,
  AppraisalWorkflowStatus,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { isSuperAdmin } from "@/rbac/service";
import prisma from "@/lib/prisma";

const dashboardPermissions = [
  PERMISSION_KEYS.APPRAISAL_VIEW_OWN,
  PERMISSION_KEYS.APPRAISAL_VIEW_ASSIGNED,
  PERMISSION_KEYS.APPRAISAL_VIEW_REPORTS,
  PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY,
  PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES,
  PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT,
  PERMISSION_KEYS.APPRAISAL_REVIEW_HR,
  PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
  PERMISSION_KEYS.APPRAISAL_APPROVE,
];

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, dashboardPermissions);
  if (auth.error) return auth.error;

  const employeeId = auth.user?.empid;
  const companyId = auth.user?.companyId;
  if (!employeeId || !companyId) {
    return NextResponse.json(
      { error: "Employee and company context are required." },
      { status: 403 }
    );
  }

  const permissions = auth.permissions ?? new Set<string>();
  const privileged = isSuperAdmin(auth.user);
  const can = (permission: string) => privileged || permissions.has(permission);
  const canViewReports =
    can(PERMISSION_KEYS.APPRAISAL_VIEW_REPORTS) ||
    can(PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES) ||
    can(PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY);
  const canViewOwn = can(PERMISSION_KEYS.APPRAISAL_VIEW_OWN);
  const canViewAssigned = can(PERMISSION_KEYS.APPRAISAL_VIEW_ASSIGNED);
  const canViewCompensation = can(PERMISSION_KEYS.APPRAISAL_VIEW_COMPENSATION);
  const canViewPromotion = can(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION);

  if (!canViewReports && !canViewOwn && !canViewAssigned) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    let rows;
    let scope: "company" | "manager" | "employee";
    if (canViewReports) {
      scope = "company";
      rows = await prisma.appraisal.findMany({
        where: { company_id: companyId },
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
          current_approval_stage: true,
          cycle: {
            select: { id: true, name: true, status: true, self_assessment_deadline: true },
          },
          assessments: {
            select: {
              assessment_type: true,
              reviewer_empid: true,
              status: true,
              promotion_recommendation: true,
              salary_increment_recommendation: true,
              reviewer: { select: { name: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      });
    } else if (canViewAssigned) {
      scope = "manager";
      rows = await prisma.appraisal.findMany({
        where: {
          company_id: companyId,
          assessments: {
            some: {
              assessment_type: AppraisalAssessmentType.MANAGER,
              reviewer_empid: employeeId,
            },
          },
        },
        select: {
          id: true,
          employee_id: true,
          employee_name_snapshot: true,
          employee_position_snapshot: true,
          status: true,
          final_rating: true,
          outcome: true,
          acknowledgment_status: true,
          current_approval_stage: true,
          cycle: {
            select: { id: true, name: true, status: true, self_assessment_deadline: true },
          },
          assessments: {
            select: {
              assessment_type: true,
              reviewer_empid: true,
              status: true,
              promotion_recommendation: true,
              salary_increment_recommendation: true,
              reviewer: { select: { name: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      });
    } else {
      scope = "employee";
      rows = await prisma.appraisal.findMany({
        where: { company_id: companyId, employee_id: employeeId },
        select: {
          id: true,
          employee_id: true,
          employee_name_snapshot: true,
          employee_position_snapshot: true,
          status: true,
          final_rating: true,
          outcome: true,
          acknowledgment_status: true,
          current_approval_stage: true,
          cycle: {
            select: { id: true, name: true, status: true, self_assessment_deadline: true },
          },
          assessments: {
            select: {
              assessment_type: true,
              reviewer_empid: true,
              status: true,
              promotion_recommendation: true,
              salary_increment_recommendation: true,
              reviewer: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
    }

    const activeCycles = canViewReports
      ? await prisma.appraisal_cycle.count({
          where: {
            company_id: companyId,
            status: { in: [AppraisalCycleStatus.OPEN, AppraisalCycleStatus.IN_PROGRESS] },
          },
        })
      : new Set(
          rows
            .filter((row) =>
              [AppraisalCycleStatus.OPEN, AppraisalCycleStatus.IN_PROGRESS].includes(
                row.cycle.status
              )
            )
            .map((row) => row.cycle.id)
        ).size;
    const totalCycles = canViewReports
      ? await prisma.appraisal_cycle.count({
          where: { company_id: companyId },
        })
      : new Set(rows.map((row) => row.cycle.id)).size;
    const pendingSelf = rows.filter(
      (row) => row.status === AppraisalWorkflowStatus.SELF_ASSESSMENT
    ).length;
    const pendingManager = rows.filter(
      (row) => row.status === AppraisalWorkflowStatus.MANAGER_ASSESSMENT
    ).length;
    const submittedManagerEvaluations = rows.filter((row) =>
      row.assessments?.some(
        (assessment) =>
          assessment.assessment_type === AppraisalAssessmentType.MANAGER &&
          assessment.status === "SUBMITTED"
      )
    ).length;
    const pendingApprovals = rows.filter(
      (row) => row.status === AppraisalWorkflowStatus.PENDING_APPROVAL
    ).length;
    const completed = rows.filter(
      (row) => row.status === AppraisalWorkflowStatus.FINALIZED
    ).length;
    const pendingAcknowledgment = rows.filter(
      (row) =>
        row.status === AppraisalWorkflowStatus.FINALIZED &&
        row.acknowledgment_status === "PENDING"
    ).length;

    const positionNames: string[] = [
      ...new Set<string>(
        rows
          .map((row) => row.employee_position_snapshot)
          .filter((position): position is string => Boolean(position))
      ),
    ];
    const positionRows = positionNames.length
      ? await prisma.positions.findMany({
          where: { position_name: { in: positionNames } },
          select: {
            position_name: true,
            department_id: true,
            department: { select: { id: true, name: true } },
          },
        })
      : [];
    const positionDepartments = new Map<string, string>();
    for (const position of positionRows) {
      if (!position.department) continue;
      const current = positionDepartments.get(position.position_name);
      if (current && current !== position.department.name) {
        positionDepartments.set(position.position_name, "Multiple departments");
      } else {
        positionDepartments.set(position.position_name, position.department.name);
      }
    }

    type AppraisalOutputRow = {
      id: number;
      employeeId: string;
      employeeName: string;
      designation: string | null;
      department: string | null;
      status: AppraisalWorkflowStatus;
      cycle: {
        id: number;
        name: string;
        status: AppraisalCycleStatus;
        self_assessment_deadline: Date | null;
      };
      finalRating: number | null;
      outcome: string | null;
      currentApprovalStage: string | null;
      acknowledgmentStatus: string;
      compensationRecommendation?: number | null;
      payrollImplementationStatus?: string | null;
      promotionRecommended?: boolean;
    };

    const output: AppraisalOutputRow[] = rows.map((row) => ({
      id: row.id,
      employeeId: row.employee_id,
      employeeName: row.employee_name_snapshot,
      designation: row.employee_position_snapshot,
      department: row.employee_position_snapshot
        ? positionDepartments.get(row.employee_position_snapshot) ?? null
        : null,
      status: row.status,
      cycle: row.cycle,
      finalRating: row.final_rating === null ? null : Number(row.final_rating),
      outcome: row.outcome,
      currentApprovalStage: row.current_approval_stage,
      acknowledgmentStatus: row.acknowledgment_status,
      ...(canViewCompensation
        ? {
          compensationRecommendation:
            row.compensation_recommendation == null
              ? null
              : Number(row.compensation_recommendation),
          payrollImplementationStatus: row.payroll_implementation_status,
        }
        : {}),
      ...(canViewPromotion
        ? {
          promotionRecommended:
            row.assessments?.some((assessment) =>
              Boolean(assessment.promotion_recommendation?.trim())
            ) ?? row.outcome === "PROMOTION",
        }
        : {}),
    }));
    const departmentStats = scope === "company"
      ? Array.from(
          output.reduce((groups, row) => {
            const key = row.department ?? "Unassigned";
            const current = groups.get(key) ?? { department: key, appraisals: 0, finalized: 0, ratingTotal: 0, ratingCount: 0 };
            current.appraisals += 1;
            if (row.status === AppraisalWorkflowStatus.FINALIZED) current.finalized += 1;
            if (row.finalRating !== null) {
              current.ratingTotal += row.finalRating;
              current.ratingCount += 1;
            }
            groups.set(key, current);
            return groups;
          }, new Map<string, { department: string; appraisals: number; finalized: number; ratingTotal: number; ratingCount: number }>())
        ).map(([, group]) => ({
          department: group.department,
          appraisals: group.appraisals,
          finalized: group.finalized,
          averageFinalRating: group.ratingCount
            ? Number((group.ratingTotal / group.ratingCount).toFixed(2))
            : null,
        }))
      : [];
    const ratingDistribution = scope === "company"
      ? output.reduce<Record<string, number>>((distribution, row) => {
          if (row.finalRating !== null) {
            const rating = row.finalRating.toFixed(2);
            distribution[rating] = (distribution[rating] ?? 0) + 1;
          }
          return distribution;
        }, {})
      : {};

    return NextResponse.json({
      scope,
      counts: {
        totalAppraisals: rows.length,
        totalCycles,
        activeCycles,
        pendingSelfAssessment: pendingSelf,
        pendingManagerEvaluation: pendingManager,
        submittedManagerEvaluations,
        pendingApprovals,
        completedAppraisals: completed,
        pendingAcknowledgment,
        incrementRecommendations: canViewCompensation
          ? rows.filter(
              (row) =>
                row.outcome === "SALARY_REVISION" ||
                row.assessments?.some((assessment) =>
                  Boolean(assessment.salary_increment_recommendation?.trim())
                )
            ).length
          : null,
        promotionRecommendations: canViewPromotion || canViewReports
          ? rows.filter(
              (row) =>
                row.outcome === "PROMOTION" ||
                row.assessments?.some((assessment) =>
                  Boolean(assessment.promotion_recommendation?.trim())
                )
            ).length
          : null,
      },
      management: scope === "company"
        ? { departmentStats, ratingDistribution }
        : null,
      appraisals: output,
    });
  } catch (error) {
    console.error("Appraisal dashboard query failed:", error);
    return NextResponse.json(
      { error: "Unable to load the appraisal dashboard." },
      { status: 500 }
    );
  }
}
