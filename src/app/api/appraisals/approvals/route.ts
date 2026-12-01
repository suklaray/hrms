import { NextRequest, NextResponse } from "next/server";
import {
  AppraisalAssessmentType,
  AppraisalApprovalDecision,
  AppraisalApprovalStage,
  AppraisalOutcome,
  AppraisalReturnTarget,
  AppraisalWorkflowStatus,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { isSuperAdmin } from "@/rbac/service";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  AppraisalServiceError,
  recordAppraisalApproval,
} from "@/lib/appraisals/service";

const stagePermissions: Record<AppraisalApprovalStage, string> = {
  DEPARTMENT_HEAD: PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT,
  HR: PERMISSION_KEYS.APPRAISAL_REVIEW_HR,
  FINAL: PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
};

function respondError(error: unknown) {
  if (error instanceof AppraisalServiceError) {
    const status =
      error.code === "NOT_FOUND" ? 404 :
        error.code === "FORBIDDEN" ? 403 :
          error.code === "CONFLICT" ? 409 :
            error.code === "INVALID_INPUT" ? 400 : 422;
    return NextResponse.json({ error: error.message }, { status });
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  console.error("Appraisal approval operation failed:", error);
  return NextResponse.json({ error: "Unable to process the appraisal approval." }, { status: 500 });
}

function parseDate(value: unknown, label: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppraisalServiceError(`${label} must be a date.`, "INVALID_INPUT");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppraisalServiceError(`${label} must be a valid date.`, "INVALID_INPUT");
  }
  return date;
}
export async function isHigherRole(
  reviewerEmpid: string,
  previousReviewerEmpid: string
): Promise<boolean> {
  if (reviewerEmpid === previousReviewerEmpid) {
    return false;
  }

  const [reviewer, previousReviewer] = await Promise.all([
    prisma.users.findUnique({
      where: { empid: reviewerEmpid },
      select: {
        roleId: true,
        rbacRole: {
          select: { id: true, parentId: true },
        },
      },
    }),

    prisma.users.findUnique({
      where: { empid: previousReviewerEmpid },
      select: {
        roleId: true,
        rbacRole: {
          select: { id: true, parentId: true },
        },
      },
    }),
  ]);

  if (!reviewer?.rbacRole || !previousReviewer?.rbacRole) {
    return false;
  }

  // Walk upwards from the previous reviewer's role.
  // If we encounter the current reviewer's role,
  // the current reviewer is higher in the hierarchy.
  let currentRoleId = previousReviewer.rbacRole.parentId;

  const visited = new Set<number>();

  while (currentRoleId !== null) {
    if (visited.has(currentRoleId)) {
      return false;
    }

    visited.add(currentRoleId);

    if (currentRoleId === reviewer.rbacRole.id) {
      return true;
    }

    const parentRole = await prisma.role.findUnique({
      where: { id: currentRoleId },
      select: { parentId: true },
    });

    currentRoleId = parentRole?.parentId ?? null;
  }

  return false;
}
function getPreviousReviewerEmpid(
  stage: AppraisalApprovalStage,
  assessments: Array<{
    assessment_type: AppraisalAssessmentType;
    status: string;
    reviewer_empid: string;
    submitted_at: Date | null;
    createdAt: Date;
  }>,
  approvals: Array<{
    stage_name: AppraisalApprovalStage | null;
    decision: AppraisalApprovalDecision;
    actor_empid: string;
    acted_at: Date;
  }>
): string | null {
  if (stage === AppraisalApprovalStage.HR) {
    // The manager assessment submitter is the previous reviewer.
    const managerAssessment = assessments
      .filter(
        (item) =>
          item.assessment_type === AppraisalAssessmentType.MANAGER &&
          item.status === "SUBMITTED"
      )
      .sort(
        (a, b) =>
          (b.submitted_at?.getTime() ?? b.createdAt.getTime()) -
          (a.submitted_at?.getTime() ?? a.createdAt.getTime())
      )[0];

    return managerAssessment?.reviewer_empid ?? null;
  }

  if (stage === AppraisalApprovalStage.FINAL) {
    // The HR approver who forwarded the appraisal is the previous reviewer.
    const hrApproval = approvals
      .filter(
        (item) =>
          item.stage_name === AppraisalApprovalStage.HR &&
          (item.decision === AppraisalApprovalDecision.FORWARDED ||
            item.decision === AppraisalApprovalDecision.APPROVED)
      )
      .sort((a, b) => b.acted_at.getTime() - a.acted_at.getTime())[0];

    return hrApproval?.actor_empid ?? null;
  }

  // Department Head stage is not used.
  return null;
}
export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, [
    PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT,
    PERMISSION_KEYS.APPRAISAL_REVIEW_HR,
    PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
    PERMISSION_KEYS.APPRAISAL_APPROVE,
    PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY,
    PERMISSION_KEYS.APPRAISAL_SEND_FOR_ACKNOWLEDGMENT,
  ]);
  if (auth.error) return auth.error;
  const actorEmpid = auth.user?.empid;
  const companyId = auth.user?.companyId;
  if (!actorEmpid || !companyId) {
    return NextResponse.json({ error: "Employee and company context are required." }, { status: 403 });
  }

  try {
    const permissions = auth.permissions ?? new Set<string>();
    const superAdmin = isSuperAdmin(auth.user);
    const canSendForAcknowledgment =
      superAdmin ||
      permissions.has(PERMISSION_KEYS.APPRAISAL_SEND_FOR_ACKNOWLEDGMENT);
    const canViewHistory = superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY);
    const canViewIncrement = superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_INCREMENT) ||
      permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_COMPENSATION);
    const canViewPromotion = superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION);
    const canReviewStages = superAdmin || Object.values(stagePermissions).some((permission) => permissions.has(permission)) ||
      permissions.has(PERMISSION_KEYS.APPRAISAL_APPROVE);
    const rows = await prisma.appraisal.findMany({
      where: {
        company_id: companyId,
        ...(canViewHistory
          ? {
            OR: [
              { status: AppraisalWorkflowStatus.PENDING_APPROVAL },
              { status: AppraisalWorkflowStatus.FINALIZED },
              { status: AppraisalWorkflowStatus.REJECTED },
              { status: AppraisalWorkflowStatus.RETURNED },
            ],
          }
          : {
            OR: [
              // Currently pending appraisals
              {
                status: AppraisalWorkflowStatus.PENDING_APPROVAL,
                ...(canReviewStages ? {} : { id: -1 }),
              },

              // Appraisals previously forwarded by this HR reviewer
              {
                status: AppraisalWorkflowStatus.PENDING_APPROVAL,
                current_approval_stage: AppraisalApprovalStage.FINAL,
                approvals: {
                  some: {
                    stage_name: AppraisalApprovalStage.HR,
                    actor_empid: actorEmpid,
                    decision: AppraisalApprovalDecision.FORWARDED,
                  },
                },
              },

              // Previously completed appraisals
              {
                status: AppraisalWorkflowStatus.FINALIZED,
                ...(canViewHistory || canSendForAcknowledgment
                  ? {}
                  : {
                    approvals: {
                      some: { actor_empid: actorEmpid },
                    },
                  }),
              },
            ],
          }),
      },
      include: {
        cycle: {
          select: {
            id: true,
            name: true,
            cycle_type: true,
            requires_department_head_review: true,
          },
        },
        employee: { select: { empid: true, name: true, position: true } },
        template: {
          include: {
            sections: {
              orderBy: { sequence: "asc" },
              include: { kpis: { orderBy: { sequence: "asc" } } },
            },
            ratingScale: {
              include: { bands: { orderBy: { rating_value: "asc" } } },
            },
          },
        },
        assessments: {
          where: {
            assessment_type: {
              in: [AppraisalAssessmentType.SELF, AppraisalAssessmentType.MANAGER],
            },
          },
          include: {
            reviewer: { select: { empid: true, name: true } },
            ratings: true,
          },
          orderBy: { createdAt: "asc" },
        },
        approvals: {
          include: { actor: { select: { empid: true, name: true } } },
          orderBy: { acted_at: "asc" },
        },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 200,
    });

    let departmentIds = new Set<number>();
    // DEPARTMENT_HEAD stage is not used; department filtering is skipped.

    const visible = [];
    for (const appraisal of rows) {
      if (appraisal.employee.empid === actorEmpid) {
        continue;
      }
      const isPreviouslyForwardedByMe =
        !isSuperAdmin(auth.user) &&
        appraisal.status === AppraisalWorkflowStatus.PENDING_APPROVAL &&
        appraisal.current_approval_stage === AppraisalApprovalStage.FINAL &&
        appraisal.approvals.some(
          (approval) =>
            approval.stage_name === AppraisalApprovalStage.HR &&
            approval.actor_empid === actorEmpid &&
            approval.decision === AppraisalApprovalDecision.FORWARDED
        );

      const isHistory =
        isPreviouslyForwardedByMe ||
        (
          appraisal.status !== AppraisalWorkflowStatus.PENDING_APPROVAL &&
          (canViewHistory ||
            canSendForAcknowledgment ||
            appraisal.approvals.some(
              (approval) => approval.actor_empid === actorEmpid
            ))
        );
      if (!isHistory) {
        const stage = appraisal.current_approval_stage;
        const hasStagePermission = superAdmin || (stage
          ? permissions.has(stagePermissions[stage]) ||
          (stage === AppraisalApprovalStage.FINAL &&
            permissions.has(PERMISSION_KEYS.APPRAISAL_APPROVE))
          : false);
        if (!hasStagePermission) continue;

        // Department Head stage is not used.
        if (stage === AppraisalApprovalStage.DEPARTMENT_HEAD) continue;

        // Super Admin bypasses role hierarchy check.
        if (!isSuperAdmin(auth.user)) {
          const previousReviewerEmpid = getPreviousReviewerEmpid(
            stage,
            appraisal.assessments,
            appraisal.approvals
          );

          if (
            !previousReviewerEmpid ||
            !(await isHigherRole(actorEmpid, previousReviewerEmpid))
          ) {
            continue;
          }
        }
      }
      visible.push({
        ...appraisal,
        readOnly: isPreviouslyForwardedByMe,
        final_rating:
          appraisal.final_rating === null ? null : Number(appraisal.final_rating),
        compensation_recommendation:
          canViewIncrement && appraisal.compensation_recommendation !== null
            ? Number(appraisal.compensation_recommendation)
            : null,
        assessments: appraisal.assessments.map((assessment) => ({
          ...assessment,
          overall_rating:
            assessment.overall_rating === null ? null : Number(assessment.overall_rating),
          promotion_recommendation: canViewPromotion
            ? assessment.promotion_recommendation
            : null,
          salary_increment_recommendation: canViewIncrement
            ? assessment.salary_increment_recommendation
            : null,
          ratings: assessment.ratings.map((rating) => ({
            ...rating,
            rating: Number(rating.rating),
            weight_snapshot: Number(rating.weight_snapshot),
          })),
        })),
        template: {
          ...appraisal.template,
          sections: appraisal.template.sections.map((section) => ({
            ...section,
            kpis: section.kpis.map((kpi) => ({
              ...kpi,
              weight: Number(kpi.weight),
            })),
          })),
          ratingScale: {
            ...appraisal.template.ratingScale,
            bands: appraisal.template.ratingScale.bands.map((band) => ({
              ...band,
              rating_value: Number(band.rating_value),
            })),
          },
        },
      });
    }
    return NextResponse.json({
      success: true,
      data: visible,
      capabilities: {
        recommendIncrement: superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_INCREMENT),
        recommendPromotion: superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION),
        managePip: superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_MANAGE_PIP),
        downloadDocuments: superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_DOWNLOAD_DOCUMENT),
        viewCompensation: superAdmin || permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_COMPENSATION),
        generateDocuments: superAdmin ||
          permissions.has(PERMISSION_KEYS.APPRAISAL_REVIEW_HR) ||
          permissions.has(PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE) ||
          permissions.has(PERMISSION_KEYS.APPRAISAL_VIEW_HISTORY),
          sendForAcknowledgment: canSendForAcknowledgment,
      },
    });
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppraisalServiceError("Request body must be an object.", "INVALID_INPUT");
    }
    const data = body as Record<string, unknown>;
    const appraisalId = Number(data.appraisalId);
    if (!Number.isInteger(appraisalId) || appraisalId < 1) {
      throw new AppraisalServiceError("A valid appraisal ID is required.", "INVALID_INPUT");
    }
    const auth = await checkAuth(req, [
      PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT,
      PERMISSION_KEYS.APPRAISAL_REVIEW_HR,
      PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
      PERMISSION_KEYS.APPRAISAL_APPROVE,
    ]);
    if (auth.error) return auth.error;
    const actorEmpid = auth.user?.empid;
    const companyId = auth.user?.companyId;
    if (!actorEmpid || !companyId) {
      return NextResponse.json({ error: "Employee and company context are required." }, { status: 403 });
    }
    const appraisal = await prisma.appraisal.findFirst({
      where: { id: appraisalId, company_id: companyId },
      select: {
        current_approval_stage: true,
        employee: {
          select: {
            empid: true,
          },
        },
        assessments: {
          where: {
            assessment_type: AppraisalAssessmentType.MANAGER,
            status: "SUBMITTED",
          },
          orderBy: {
            submitted_at: "desc",
          },
          take: 1,
          select: {
            assessment_type: true,
            status: true,
            reviewer_empid: true,
            submitted_at: true,
            createdAt: true,
          },
        },
        approvals: {
          where: {
            stage_name: AppraisalApprovalStage.HR,
            decision: {
              in: [
                AppraisalApprovalDecision.FORWARDED,
                AppraisalApprovalDecision.APPROVED,
              ],
            },
          },
          orderBy: {
            acted_at: "desc",
          },
          take: 1,
          select: {
            stage_name: true,
            decision: true,
            actor_empid: true,
            acted_at: true,
          },
        },
      },
    });

    if (!appraisal) {
      return NextResponse.json(
        { error: "Appraisal not found." },
        { status: 404 }
      );
    }

    // Prevent employees from approving their own appraisal.
    if (appraisal.employee.empid === actorEmpid) {
      return NextResponse.json(
        {
          error: "You cannot approve your own appraisal.",
        },
        { status: 403 }
      );
    }

    if (!appraisal.current_approval_stage) {
      return NextResponse.json(
        { error: "The appraisal is not pending an approval stage." },
        { status: 409 }
      );
    }
    if (!appraisal?.current_approval_stage) {
      return NextResponse.json({ error: "The appraisal is not pending an approval stage." }, { status: 409 });
    }
    const stage = appraisal.current_approval_stage;
    const permission = stagePermissions[stage];
    const superAdminPost = isSuperAdmin(auth.user);
    const hasStagePermission = superAdminPost ||
      auth.permissions?.has(permission) ||
      (stage === AppraisalApprovalStage.FINAL &&
        auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_APPROVE));
    if (!hasStagePermission) {
      return NextResponse.json({ error: "Forbidden: insufficient permission for this approval stage." }, { status: 403 });
    }
    // Department Head stage is not used.
    if (stage === AppraisalApprovalStage.DEPARTMENT_HEAD) {
      return NextResponse.json(
        { error: "Department Head approval stage is not enabled." },
        { status: 403 }
      );
    }

    // Super Admin bypasses role hierarchy check.
    if (!isSuperAdmin(auth.user)) {
      const previousReviewerEmpid = getPreviousReviewerEmpid(
        stage,
        appraisal.assessments,
        appraisal.approvals
      );

      if (
        !previousReviewerEmpid ||
        !(await isHigherRole(actorEmpid, previousReviewerEmpid))
      ) {
        return NextResponse.json(
          {
            error:
              "You are not eligible to approve this appraisal. Approval must be completed by someone higher in the role hierarchy than the previous reviewer.",
          },
          { status: 403 }
        );
      }
    }
    const decision = data.decision;
    if (!Object.values(AppraisalApprovalDecision).includes(decision as AppraisalApprovalDecision)) {
      throw new AppraisalServiceError("Invalid approval decision.", "INVALID_INPUT");
    }
    const returnTo = data.returnTo;
    if (
      (decision === AppraisalApprovalDecision.RETURNED &&
        !Object.values(AppraisalReturnTarget).includes(returnTo as AppraisalReturnTarget)) ||
      (decision !== AppraisalApprovalDecision.RETURNED && returnTo !== undefined)
    ) {
      throw new AppraisalServiceError(
        "Choose whether the employee or manager should correct the appraisal.",
        "INVALID_INPUT"
      );
    }
    if (
      decision !== AppraisalApprovalDecision.APPROVED &&
      (data.outcome !== undefined ||
        (data.outcomeComment !== undefined && data.outcomeComment !== null && data.outcomeComment !== "") ||
        (data.compensationRecommendation !== undefined && data.compensationRecommendation !== null && data.compensationRecommendation !== "") ||
        data.pip !== undefined)
    ) {
      throw new AppraisalServiceError(
        "Outcome, compensation, and PIP fields are only valid for final approval.",
        "INVALID_INPUT"
      );
    }
    const outcome = data.outcome;
    if (
      outcome !== undefined &&
      !Object.values(AppraisalOutcome).includes(outcome as AppraisalOutcome)
    ) {
      throw new AppraisalServiceError("Invalid appraisal outcome.", "INVALID_INPUT");
    }
    if (
      decision === AppraisalApprovalDecision.APPROVED &&
      outcome === AppraisalOutcome.PROMOTION &&
      !superAdminPost &&
      !auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION)
    ) {
      return NextResponse.json({ error: "Promotion recommendation permission is required." }, { status: 403 });
    }
    if (
      decision === AppraisalApprovalDecision.APPROVED &&
      outcome === AppraisalOutcome.PIP &&
      !superAdminPost &&
      !auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_MANAGE_PIP)
    ) {
      return NextResponse.json({ error: "PIP management permission is required." }, { status: 403 });
    }
    if (
      data.pip !== undefined &&
      (decision !== AppraisalApprovalDecision.APPROVED ||
        outcome !== AppraisalOutcome.PIP)
    ) {
      throw new AppraisalServiceError(
        "PIP details are only valid for a final PIP outcome.",
        "INVALID_INPUT"
      );
    }
    const compensationRecommendation =
      data.compensationRecommendation === undefined ||
        data.compensationRecommendation === null ||
        data.compensationRecommendation === ""
        ? null
        : Number(data.compensationRecommendation);
    if (
      compensationRecommendation !== null &&
      !superAdminPost &&
      !auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_INCREMENT)
    ) {
      return NextResponse.json({ error: "Increment recommendation permission is required." }, { status: 403 });
    }
    let pip: {
      startDate: Date;
      endDate: Date;
      summary?: string | null;
      goals: Array<{ title: string; measure: string; dueDate: Date }>;
    } | undefined;
    if (data.pip !== undefined) {
      if (!data.pip || typeof data.pip !== "object" || Array.isArray(data.pip)) {
        throw new AppraisalServiceError("PIP details are invalid.", "INVALID_INPUT");
      }
      const rawPip = data.pip as Record<string, unknown>;
      if (!Array.isArray(rawPip.goals)) {
        throw new AppraisalServiceError("PIP goals must be a list.", "INVALID_INPUT");
      }
      pip = {
        startDate: parseDate(rawPip.startDate, "PIP start date"),
        endDate: parseDate(rawPip.endDate, "PIP end date"),
        summary: typeof rawPip.summary === "string" ? rawPip.summary : null,
        goals: rawPip.goals.map((rawGoal) => {
          if (!rawGoal || typeof rawGoal !== "object" || Array.isArray(rawGoal)) {
            throw new AppraisalServiceError("PIP goal is invalid.", "INVALID_INPUT");
          }
          const goal = rawGoal as Record<string, unknown>;
          if (typeof goal.title !== "string" || typeof goal.measure !== "string") {
            throw new AppraisalServiceError("PIP goal title and measure are required.", "INVALID_INPUT");
          }
          return {
            title: goal.title,
            measure: goal.measure,
            dueDate: parseDate(goal.dueDate, "PIP goal due date"),
          };
        }),
      };
    }
    const comment =
      data.comment === undefined || data.comment === null
        ? null
        : typeof data.comment === "string"
          ? data.comment
          : (() => { throw new AppraisalServiceError("Comment must be text.", "INVALID_INPUT"); })();
    const isFinalApproval = decision === AppraisalApprovalDecision.APPROVED;
    const result = await recordAppraisalApproval({
      appraisalId,
      actorEmpid,
      companyId,
      actorPermission: permission,
      bypassHierarchyCheck: superAdminPost,
      decision: decision as AppraisalApprovalDecision,
      comment,
      returnTo: returnTo as AppraisalReturnTarget | undefined,
      ...(isFinalApproval ? {
        outcome: outcome as AppraisalOutcome | undefined,
        outcomeComment:
          typeof data.outcomeComment === "string" ? data.outcomeComment : null,
        compensationRecommendation,
        pip,
      } : {}),
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return respondError(error);
  }
}
