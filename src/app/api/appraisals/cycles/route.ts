import { NextRequest, NextResponse } from "next/server";
import {
  AppraisalCycleEligibilityType,
  AppraisalCycleType,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  AppraisalServiceError,
  closeAppraisalCycle,
  createAppraisalCycle,
  publishAppraisalCycle,
  updateDraftAppraisalCycle,
  submitCycleForApproval,
  approveCycle,
  rejectCycle,
} from "@/lib/appraisals/service";

function parseDate(value: unknown, label: string, required = false): Date | null {
  if (value === null || value === undefined || value === "") {
    if (required) throw new AppraisalServiceError(`${label} is required.`, "INVALID_INPUT");
    return null;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppraisalServiceError(`${label} must be a date.`, "INVALID_INPUT");
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppraisalServiceError(`${label} must be a valid date.`, "INVALID_INPUT");
  }
  return date;
}

function parseEligibility(value: unknown) {
  if (!Array.isArray(value)) {
    throw new AppraisalServiceError("Eligibility must be a list.", "INVALID_INPUT");
  }
  return value.map((rule) => {
    if (
      !rule ||
      typeof rule !== "object" ||
      !Object.values(AppraisalCycleEligibilityType).includes(rule.criterion) ||
      typeof rule.value !== "string"
    ) {
      throw new AppraisalServiceError("Invalid eligibility rule.", "INVALID_INPUT");
    }
    return {
      criterion: rule.criterion as AppraisalCycleEligibilityType,
      value: rule.value,
    };
  });
}

function parseCycleInput(body: Record<string, unknown>) {
  const cycleType = body.cycleType;
  if (!Object.values(AppraisalCycleType).includes(cycleType as AppraisalCycleType)) {
    throw new AppraisalServiceError("Invalid appraisal cycle type.", "INVALID_INPUT");
  }
  const templateId = Number(body.templateId);
  if (!Number.isInteger(templateId) || templateId < 1 || typeof body.name !== "string") {
    throw new AppraisalServiceError("Cycle name and template are required.", "INVALID_INPUT");
  }
  return {
    templateId,
    name: body.name,
    description: typeof body.description === "string" ? body.description : null,
    cycleType: cycleType as AppraisalCycleType,
    reviewStart: parseDate(body.reviewStart, "Appraisal start date", true)!,
    reviewEnd: parseDate(body.reviewEnd, "Appraisal end date", true)!,
    selfAssessmentDeadline: parseDate(body.selfAssessmentDeadline, "Self-assessment deadline"),
    managerReviewDeadline: parseDate(body.managerReviewDeadline, "Manager-review deadline"),
    requiresDepartmentHeadReview: body.requiresDepartmentHeadReview === true,
    eligibility: parseEligibility(body.eligibility),
    managerAssignments: parseManagerAssignmentsLoose(body.managerAssignments),
  };
}

function parseManagerAssignments(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppraisalServiceError(
      "Manager assignments must be a mapping of employee to reviewer.",
      "INVALID_INPUT"
    );
  }
  const entries = Object.entries(value);
  if (entries.some(([, reviewer]) => typeof reviewer !== "string" || !reviewer.trim())) {
    throw new AppraisalServiceError(
      "Every manager reviewer assignment must be a non-empty employee ID.",
      "INVALID_INPUT"
    );
  }
  return Object.fromEntries(entries.map(([employee, reviewer]) => [employee, String(reviewer).trim()]));
}
function parseManagerAssignmentsLoose(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new AppraisalServiceError("Manager assignments must be an object.", "INVALID_INPUT");
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== "string") continue;
    const emp = k.trim();
    const mgr = v.trim();
    if (emp && mgr) out[emp] = mgr;
  }
  return out;
}
function serviceError(error: unknown) {
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (error instanceof AppraisalServiceError) {
    const status =
      error.code === "NOT_FOUND" ? 404 :
      error.code === "FORBIDDEN" ? 403 :
      error.code === "CONFLICT" ? 409 :
      error.code === "INVALID_INPUT" ? 400 : 422;
    return NextResponse.json({ error: error.message }, { status });
  }
  console.error("Appraisal cycle operation failed:", error);
  return NextResponse.json({ error: "Appraisal cycle operation failed." }, { status: 500 });
}


export async function GET(req: NextRequest) {
  const auth = await checkAuth(
    req,
    PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES
  );

  if (auth.error) return auth.error;

  const companyId = auth.user?.companyId;

  if (!companyId) {
    return NextResponse.json(
      { error: "Company context is required." },
      { status: 403 }
    );
  }

  try {
    const cycles = await prisma.appraisal_cycle.findMany({
      where: { company_id: companyId },
      include: {
        template: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        assignments: {
          select: {
            employee_id: true,
            manager_id: true,
          },
        },
        eligibility: true,
        _count: {
          select: {
            appraisals: true,
            assignments: true,
          },
        },
      },
      orderBy: [
        { createdAt: "desc" },
        { id: "desc" },
      ],
    });

    return NextResponse.json({
      success: true,
      data: cycles,
    });
  } catch (error) {
    return serviceError(error);
  }
}


export async function POST(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  const actorEmpid = auth.user?.empid;
  if (!companyId || !actorEmpid) {
    return NextResponse.json({ error: "Company and employee context are required." }, { status: 403 });
  }

  try {
    const body = await req.json();
    if (
      body.action === "publish" ||
      body.action === "close" ||
      body.action === "submit_for_approval" ||
      body.action === "approve_cycle" ||
      body.action === "reject_cycle"
    ) {
      const cycleId = Number(body.cycleId);
      if (!Number.isInteger(cycleId) || cycleId < 1) {
        throw new AppraisalServiceError("A valid cycle ID is required.", "INVALID_INPUT");
      }
      if (body.action === "submit_for_approval") {
        const data = await submitCycleForApproval({ cycleId, companyId, actorEmpid });
        return NextResponse.json({ success: true, data });
      }
      if (body.action === "approve_cycle") {
        const approveAuth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_APPROVE_CYCLE);
        if (approveAuth.error) return approveAuth.error;
        const data = await approveCycle({ cycleId, companyId, actorEmpid });
        return NextResponse.json({ success: true, data });
      }
      if (body.action === "reject_cycle") {
        const rejectAuth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_APPROVE_CYCLE);
        if (rejectAuth.error) return rejectAuth.error;
        if (!body.reason || typeof body.reason !== "string" || !body.reason.trim()) {
          throw new AppraisalServiceError("A rejection reason is required.", "INVALID_INPUT");
        }
        const data = await rejectCycle({ cycleId, companyId, actorEmpid, reason: body.reason.trim() });
        return NextResponse.json({ success: true, data });
      }
      if (body.action === "publish") {
        const data = await publishAppraisalCycle({ cycleId, companyId, actorEmpid });
        return NextResponse.json({ success: true, data });
      }
      const data = await closeAppraisalCycle({ cycleId, companyId, actorEmpid });
      return NextResponse.json({ success: true, data });
    }
    const input = parseCycleInput(body);
    const cycle = await createAppraisalCycle({ ...input, companyId, actorEmpid });
    return NextResponse.json({ success: true, data: cycle }, { status: 201 });
  } catch (error) {
    return serviceError(error);
  }
}
export async function PATCH(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  const actorEmpid = auth.user?.empid;
  if (!companyId || !actorEmpid) {
    return NextResponse.json({ error: "Company and employee context are required." }, { status: 403 });
  }

  try {
    const body = await req.json();
    const cycleId = Number(body.cycleId);
    if (!Number.isInteger(cycleId) || cycleId < 1) {
      throw new AppraisalServiceError("A valid cycle ID is required.", "INVALID_INPUT");
    }
    const input = parseCycleInput(body);
    const cycle = await updateDraftAppraisalCycle({
      ...input,
      cycleId,
      companyId,
      actorEmpid,
    });
    return NextResponse.json({ success: true, data: cycle });
  } catch (error) {
    return serviceError(error);
  }
}