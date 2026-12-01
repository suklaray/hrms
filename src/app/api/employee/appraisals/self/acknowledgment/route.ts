import { NextRequest, NextResponse } from "next/server";
import { checkAuth } from "@/lib/apiAuth";
import { verifyEmployeeToken } from "@/lib/auth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import {
  acknowledgeFinalAppraisal,
  AppraisalServiceError,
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
  console.error("Appraisal acknowledgment failed:", error);
  return NextResponse.json({ error: "Unable to record appraisal acknowledgment." }, { status: 500 });
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_ACKNOWLEDGE);
  if (auth.error) return auth.error;
  const employee = await verifyEmployeeToken(req);
  if (!employee?.empid || employee.empid !== auth.user?.empid) {
    return NextResponse.json({ error: "Employee session is invalid." }, { status: 401 });
  }
  const companyId = auth.user?.companyId;
  if (!companyId) {
    return NextResponse.json({ error: "Company context is required." }, { status: 403 });
  }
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
    if (data.decision !== "ACKNOWLEDGED" && data.decision !== "DISPUTED") {
      throw new AppraisalServiceError("Invalid acknowledgment decision.", "INVALID_INPUT");
    }
    if (data.comment !== undefined && data.comment !== null && typeof data.comment !== "string") {
      throw new AppraisalServiceError("Comment must be text.", "INVALID_INPUT");
    }
    const result = await acknowledgeFinalAppraisal({
      appraisalId,
      employeeEmpid: employee.empid,
      companyId,
      disputed: data.decision === "DISPUTED",
      comment: typeof data.comment === "string" ? data.comment : null,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    return respondError(error);
  }
}
