import { NextRequest, NextResponse } from "next/server";
import { AppraisalCycleEligibilityType } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  activateAppraisalTemplate,
  AppraisalServiceError,
  createAppraisalTemplate,
  updateAppraisalTemplate,
} from "@/lib/appraisals/service";

type SectionInput = {
  name: string;
  code: string;
  description?: string | null;
  sequence?: number;
  kpis: Array<{
    name: string;
    code: string;
    description?: string | null;
    evaluationCriteria?: string | null;
    weight: number;
    isRequired?: boolean;
    sequence?: number;
  }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseTemplateInput(body: Record<string, unknown>) {
  const templateId = body.templateId === undefined ? undefined : Number(body.templateId);
  const ratingScaleId = Number(body.ratingScaleId);
  if (
    (templateId !== undefined && (!Number.isInteger(templateId) || templateId < 1)) ||
    !Number.isInteger(ratingScaleId) ||
    ratingScaleId < 1 ||
    typeof body.name !== "string" ||
    typeof body.code !== "string" ||
    !Array.isArray(body.sections) ||
    !Array.isArray(body.eligibility)
  ) {
    throw new AppraisalServiceError("Template fields are invalid.", "INVALID_INPUT");
  }

  const sections: SectionInput[] = body.sections.map((rawSection) => {
    if (
      !isRecord(rawSection) ||
      typeof rawSection.name !== "string" ||
      typeof rawSection.code !== "string" ||
      !Array.isArray(rawSection.kpis)
    ) {
      throw new AppraisalServiceError("Template section is invalid.", "INVALID_INPUT");
    }
    return {
      name: rawSection.name,
      code: rawSection.code,
      description: typeof rawSection.description === "string" ? rawSection.description : null,
      sequence: Number.isInteger(rawSection.sequence) ? Number(rawSection.sequence) : undefined,
      kpis: rawSection.kpis.map((rawKpi) => {
        if (
          !isRecord(rawKpi) ||
          typeof rawKpi.name !== "string" ||
          typeof rawKpi.code !== "string" ||
          typeof rawKpi.weight !== "number" ||
          !Number.isFinite(rawKpi.weight) ||
          (rawKpi.isRequired !== undefined && typeof rawKpi.isRequired !== "boolean")
        ) {
          throw new AppraisalServiceError("KPI fields are invalid.", "INVALID_INPUT");
        }
        return {
          name: rawKpi.name,
          code: rawKpi.code,
          description: typeof rawKpi.description === "string" ? rawKpi.description : null,
          evaluationCriteria:
            typeof rawKpi.evaluationCriteria === "string"
              ? rawKpi.evaluationCriteria
              : null,
          weight: rawKpi.weight,
          isRequired: rawKpi.isRequired as boolean | undefined,
          sequence: Number.isInteger(rawKpi.sequence) ? Number(rawKpi.sequence) : undefined,
        };
      }),
    };
  });
  const eligibility = body.eligibility.map((rawRule) => {
    if (
      !isRecord(rawRule) ||
      !Object.values(AppraisalCycleEligibilityType).includes(
        rawRule.criterion as AppraisalCycleEligibilityType
      ) ||
      typeof rawRule.value !== "string"
    ) {
      throw new AppraisalServiceError("Template applicability rule is invalid.", "INVALID_INPUT");
    }
    return {
      criterion: rawRule.criterion as AppraisalCycleEligibilityType,
      value: rawRule.value,
    };
  });
  return {
    templateId,
    ratingScaleId,
    name: body.name,
    code: body.code,
    description: typeof body.description === "string" ? body.description : null,
    sections,
    eligibility,
  };
}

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
  console.error("Appraisal template operation failed:", error);
  return NextResponse.json({ error: "Appraisal template operation failed." }, { status: 500 });
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  if (!companyId) {
    return NextResponse.json({ error: "Company context is required." }, { status: 403 });
  }
  try {
    const templates = await prisma.appraisal_template.findMany({
      where: { company_id: companyId },
      include: {
        ratingScale: { include: { bands: { orderBy: { rating_value: "desc" } } } },
        sections: {
          include: { kpis: { orderBy: { sequence: "asc" } } },
          orderBy: { sequence: "asc" },
        },
        eligibility: true,
        _count: { select: { cycles: true, appraisals: true } },
      },
      orderBy: [{ code: "asc" }, { version: "desc" }],
    });
    return NextResponse.json({ success: true, data: templates });
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  const actorEmpid = auth.user?.empid;
  if (!companyId || !actorEmpid) {
    return NextResponse.json({ error: "Company and employee context are required." }, { status: 403 });
  }
  try {
    const body: unknown = await req.json();
    if (!isRecord(body)) {
      throw new AppraisalServiceError("Request body must be an object.", "INVALID_INPUT");
    }
    if (body.action === "activate") {
      const templateId = Number(body.templateId);
      if (!Number.isInteger(templateId) || templateId < 1) {
        throw new AppraisalServiceError("A valid template ID is required.", "INVALID_INPUT");
      }
      const data = await activateAppraisalTemplate({ templateId, actorEmpid });
      return NextResponse.json({ success: true, data });
    }
    const input = parseTemplateInput(body);
    if (input.templateId) {
      throw new AppraisalServiceError("Use PATCH to edit a template.", "INVALID_INPUT");
    }
    const data = await createAppraisalTemplate({ ...input, companyId, actorEmpid });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return respondError(error);
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  const actorEmpid = auth.user?.empid;
  if (!companyId || !actorEmpid) {
    return NextResponse.json({ error: "Company and employee context are required." }, { status: 403 });
  }
  try {
    const body: unknown = await req.json();
    if (!isRecord(body)) {
      throw new AppraisalServiceError("Request body must be an object.", "INVALID_INPUT");
    }
    const input = parseTemplateInput(body);
    if (!input.templateId) {
      throw new AppraisalServiceError("A valid template ID is required.", "INVALID_INPUT");
    }
    const data = await updateAppraisalTemplate({ ...input, companyId, actorEmpid });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return respondError(error);
  }
}
