import { NextRequest, NextResponse } from "next/server";
import {
  AppraisalAssessmentType,
  AppraisalWorkflowStatus,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  AppraisalServiceError,
  saveAppraisalAssessment,
} from "@/lib/appraisals/service";
import { getAppraisalPerformanceContexts } from "@/lib/appraisals/moduleIntegrations";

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
  console.error("Manager appraisal evaluation failed:", error);
  return NextResponse.json({ error: "Unable to process the manager evaluation." }, { status: 500 });
}

function textField(data: Record<string, unknown>, key: string) {
  const value = data[key];
  if (value !== undefined && value !== null && typeof value !== "string") {
    throw new AppraisalServiceError(`${key} must be text.`, "INVALID_INPUT");
  }
  return value as string | null | undefined;
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_VIEW_ASSIGNED);
  if (auth.error) return auth.error;
  const managerEmpid = auth.user?.empid;
  const companyId = auth.user?.companyId;
  if (!managerEmpid || !companyId) {
    return NextResponse.json(
      { error: "Manager and company context are required." },
      { status: 403 }
    );
  }

  try {
    const appraisals = await prisma.appraisal.findMany({
      where: {
        company_id: companyId,
        status: { not: AppraisalWorkflowStatus.CANCELLED },
        assessments: {
          some: {
            assessment_type: AppraisalAssessmentType.MANAGER,
            reviewer_empid: managerEmpid,
          },
        },
      },
      include: {
        cycle: {
          select: {
            id: true,
            name: true,
            cycle_type: true,
            review_start: true,
            review_end: true,
            manager_review_deadline: true,
            status: true,
          },
        },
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
          select: { decision: true, returned_to: true, comment: true, acted_at: true },
          orderBy: { acted_at: "desc" },
        },
      },
      orderBy: [{ cycle: { review_start: "desc" } }, { createdAt: "desc" }],
    });

    const performanceContexts = await getAppraisalPerformanceContexts(
      appraisals.map((appraisal) => ({
        appraisalId: appraisal.id,
        employeeId: appraisal.employee_id,
        reviewStart: appraisal.cycle.review_start,
        reviewEnd: appraisal.cycle.review_end,
      })),
      companyId,
      auth.permissions ?? new Set()
    );

    const data = appraisals.map((appraisal) => ({
      ...appraisal,
      performanceContext: performanceContexts.get(appraisal.id)!,
      assessments: appraisal.assessments.map((assessment) => ({
        ...assessment,
        overall_rating:
          assessment.overall_rating === null
            ? null
            : Number(assessment.overall_rating),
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
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    return respondError(error);
  }
}

export async function PUT(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_REVIEW_ASSIGNED);
  if (auth.error) return auth.error;
  const reviewerEmpid = auth.user?.empid;
  const companyId = auth.user?.companyId;
  if (!reviewerEmpid || !companyId) {
    return NextResponse.json(
      { error: "Manager and company context are required." },
      { status: 403 }
    );
  }

  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppraisalServiceError("Request body must be an object.", "INVALID_INPUT");
    }
    const data = body as Record<string, unknown>;
    const appraisalId = Number(data.appraisalId);
    if (!Number.isInteger(appraisalId) || appraisalId < 1 || !Array.isArray(data.ratings)) {
      throw new AppraisalServiceError("Appraisal ID and ratings are required.", "INVALID_INPUT");
    }
    if (typeof data.submit !== "boolean") {
      throw new AppraisalServiceError("Specify whether to submit the evaluation.", "INVALID_INPUT");
    }
    if (
      typeof data.promotionRecommendation === "string" &&
      data.promotionRecommendation.trim() &&
      !auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_PROMOTION)
    ) {
      return NextResponse.json({ error: "Promotion recommendation permission is required." }, { status: 403 });
    }
    if (
      typeof data.salaryIncrementRecommendation === "string" &&
      data.salaryIncrementRecommendation.trim() &&
      !auth.permissions?.has(PERMISSION_KEYS.APPRAISAL_RECOMMEND_INCREMENT)
    ) {
      return NextResponse.json({ error: "Increment recommendation permission is required." }, { status: 403 });
    }
    const ratings = data.ratings.map((rawRating) => {
      if (!rawRating || typeof rawRating !== "object" || Array.isArray(rawRating)) {
        throw new AppraisalServiceError("KPI rating is invalid.", "INVALID_INPUT");
      }
      const rating = rawRating as Record<string, unknown>;
      if (
        !Number.isInteger(Number(rating.kpiId)) ||
        typeof rating.rating !== "number" ||
        !Number.isFinite(rating.rating) ||
        (rating.comment !== undefined && rating.comment !== null && typeof rating.comment !== "string")
      ) {
        throw new AppraisalServiceError("KPI rating fields are invalid.", "INVALID_INPUT");
      }
      return {
        kpiId: Number(rating.kpiId),
        rating: rating.rating,
        comment: typeof rating.comment === "string" ? rating.comment : null,
      };
    });

    const evaluation = await saveAppraisalAssessment({
      appraisalId,
      reviewerEmpid,
      companyId,
      ratings,
      overallComment: textField(data, "overallComment"),
      strengths: textField(data, "strengths"),
      improvementAreas: textField(data, "improvementAreas"),
      developmentRecommendations: textField(data, "developmentRecommendations"),
      promotionRecommendation: textField(data, "promotionRecommendation"),
      salaryIncrementRecommendation: textField(data, "salaryIncrementRecommendation"),
      submit: data.submit,
    });
    return NextResponse.json({ success: true, data: evaluation });
  } catch (error) {
    return respondError(error);
  }
}
