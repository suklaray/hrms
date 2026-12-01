import { NextRequest, NextResponse } from "next/server";
import { AppraisalAssessmentType, AppraisalWorkflowStatus } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { verifyEmployeeToken } from "@/lib/auth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  AppraisalServiceError,
  saveAppraisalAssessment,
} from "@/lib/appraisals/service";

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
  console.error("Employee appraisal self-assessment failed:", error);
  return NextResponse.json({ error: "Unable to process the self-assessment." }, { status: 500 });
}

async function authorize(req: NextRequest, permission: string) {
  const auth = await checkAuth(req, permission);
  if (auth.error) return { error: auth.error };
  const employee = await verifyEmployeeToken(req);
  if (!employee?.empid || employee.empid !== auth.user?.empid) {
    return {
      error: NextResponse.json({ error: "Employee session is invalid." }, { status: 401 }),
    };
  }
  if (!auth.user?.companyId) {
    return {
      error: NextResponse.json({ error: "Company context is required." }, { status: 403 }),
    };
  }
  return {
    employee,
    companyId: auth.user.companyId,
    permissions: auth.permissions ?? new Set<string>(),
  };
}

export async function GET(req: NextRequest) {
  const access = await authorize(req, PERMISSION_KEYS.APPRAISAL_VIEW_OWN);
  if (access.error) return access.error;
  const employeeEmpid = access.employee.empid!;
  try {
    const appraisals = await prisma.appraisal.findMany({
      where: {
        employee_id: employeeEmpid,
        company_id: access.companyId,
        status: { not: AppraisalWorkflowStatus.CANCELLED },
      },
      include: {
        cycle: {
          select: {
            id: true,
            name: true,
            cycle_type: true,
            review_start: true,
            review_end: true,
            self_assessment_deadline: true,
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
          include: { ratings: true },
        },
        evidence: {
          where: {
            OR: [
              { source: "EMPLOYEE", added_by: employeeEmpid },
              { source: "DOCUMENT" },
            ],
          },
          orderBy: { createdAt: "desc" },
        },
        approvals: {
          select: { decision: true, returned_to: true, comment: true, acted_at: true },
          orderBy: { acted_at: "desc" },
        },
      },
      orderBy: [{ cycle: { review_start: "desc" } }, { createdAt: "desc" }],
    });
    const data = appraisals.map((appraisal) => ({
      ...appraisal,
      compensation_recommendation: null,
      payroll_implementation_status: undefined,
      final_rating:
        appraisal.final_rating === null ? null : Number(appraisal.final_rating),
      assessments: appraisal.assessments
        .filter(
          (assessment) =>
            assessment.assessment_type === AppraisalAssessmentType.SELF ||
            appraisal.status === AppraisalWorkflowStatus.FINALIZED
        )
        .map((assessment) => ({
        ...assessment,
        overall_rating:
          assessment.overall_rating === null ? null : Number(assessment.overall_rating),
        promotion_recommendation: null,
        salary_increment_recommendation: null,
        ratings: assessment.ratings.map((rating) => ({
          ...rating,
          rating: Number(rating.rating),
          weight_snapshot: Number(rating.weight_snapshot),
        })),
      })),
      approvals: appraisal.approvals.filter(
        (approval) =>
          approval.decision === "RETURNED" &&
          approval.returned_to === "EMPLOYEE"
      ),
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
      evidence: appraisal.evidence
        .filter((item) => item.source !== "DOCUMENT")
        .map((item) => ({
        ...item,
        downloadUrl: item.storage_key
          ? `/api/employee/appraisals/self/evidence?evidenceId=${item.id}`
          : null,
      })),
      documents: access.permissions.has(PERMISSION_KEYS.APPRAISAL_DOWNLOAD_DOCUMENT)
        ? appraisal.evidence
        .filter(
          (item) =>
            item.source === "DOCUMENT" &&
            Boolean(item.storage_key) &&
            item.metadata !== null &&
            typeof item.metadata === "object" &&
            !Array.isArray(item.metadata) &&
            item.metadata.status === "GENERATED" &&
            typeof item.metadata.documentType === "string"
        )
        .map((item) => ({
          id: item.id,
          title: item.title,
          file_name: item.file_name,
          createdAt: item.createdAt,
          generatedAt:
            item.metadata &&
            typeof item.metadata === "object" &&
            !Array.isArray(item.metadata) &&
            typeof item.metadata.generatedAt === "string"
              ? item.metadata.generatedAt
              : item.createdAt.toISOString(),
          downloadUrl: `/api/appraisals/${appraisal.id}/documents?documentId=${item.id}`,
          previewUrl: `/api/appraisals/${appraisal.id}/documents?documentId=${item.id}&mode=preview`,
        }))
        : [],
    }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return respondError(error);
  }
}

export async function PUT(req: NextRequest) {
  const access = await authorize(req, PERMISSION_KEYS.APPRAISAL_SUBMIT_SELF);
  if (access.error) return access.error;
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
    const ratings = data.ratings.map((rawRating) => {
      if (!rawRating || typeof rawRating !== "object" || Array.isArray(rawRating)) {
        throw new AppraisalServiceError("KPI rating is invalid.", "INVALID_INPUT");
      }
      const rating = rawRating as Record<string, unknown>;
      if (
        !Number.isInteger(Number(rating.kpiId)) ||
        typeof rating.rating !== "number" ||
        !Number.isFinite(rating.rating) ||
        (rating.comment !== undefined && typeof rating.comment !== "string")
      ) {
        throw new AppraisalServiceError("KPI rating fields are invalid.", "INVALID_INPUT");
      }
      return {
        kpiId: Number(rating.kpiId),
        rating: rating.rating,
        comment: typeof rating.comment === "string" ? rating.comment : null,
      };
    });
    if (typeof data.submit !== "boolean") {
      throw new AppraisalServiceError("Specify whether to submit the assessment.", "INVALID_INPUT");
    }
    for (const field of ["overallComment", "achievements", "completedGoals"] as const) {
      if (data[field] !== undefined && data[field] !== null && typeof data[field] !== "string") {
        throw new AppraisalServiceError(`${field} must be text.`, "INVALID_INPUT");
      }
    }
    const assessment = await saveAppraisalAssessment({
      appraisalId,
      reviewerEmpid: access.employee.empid!,
      companyId: access.companyId,
      ratings,
      overallComment: data.overallComment as string | null | undefined,
      achievements: data.achievements as string | null | undefined,
      completedGoals: data.completedGoals as string | null | undefined,
      submit: data.submit,
    });
    return NextResponse.json({ success: true, data: assessment });
  } catch (error) {
    return respondError(error);
  }
}
