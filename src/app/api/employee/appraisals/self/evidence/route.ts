import { randomUUID } from "crypto";
import { mkdir, readFile, unlink, writeFile } from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { AppraisalEvidenceSource } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { verifyEmployeeToken } from "@/lib/auth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  addAppraisalEvidence,
  AppraisalServiceError,
} from "@/lib/appraisals/service";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const allowedTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "image/jpeg",
  "image/png",
]);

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
  return { employee, companyId: auth.user.companyId };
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
    return NextResponse.json({ error: "Request body is invalid." }, { status: 400 });
  }
  console.error("Appraisal evidence operation failed:", error);
  return NextResponse.json({ error: "Unable to process appraisal evidence." }, { status: 500 });
}

export async function POST(req: NextRequest) {
  const access = await authorize(req, PERMISSION_KEYS.APPRAISAL_ADD_EVIDENCE);
  if (access.error) return access.error;
  let savedPath: string | null = null;
  try {
    const formData = await req.formData();
    const appraisalId = Number(formData.get("appraisalId"));
    const title = formData.get("title");
    const description = formData.get("description");
    const file = formData.get("file");
    if (
      !Number.isInteger(appraisalId) ||
      appraisalId < 1 ||
      typeof title !== "string" ||
      !title.trim() ||
      !(file instanceof File) ||
      file.size <= 0
    ) {
      throw new AppraisalServiceError(
        "Appraisal, evidence title, and file are required.",
        "INVALID_INPUT"
      );
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new AppraisalServiceError(
        "Evidence files must be no larger than 10 MB.",
        "INVALID_INPUT"
      );
    }
    if (!allowedTypes.has(file.type)) {
      throw new AppraisalServiceError(
        "Supported evidence formats are PDF, Word, Excel, JPEG, and PNG.",
        "INVALID_INPUT"
      );
    }
    const extension = path.extname(path.basename(file.name)).toLowerCase();
    const storageKey = `${randomUUID()}${extension}`;
    const directory = path.join(process.cwd(), "storage", "appraisal-evidence");
    await mkdir(directory, { recursive: true });
    savedPath = path.join(directory, storageKey);
    await writeFile(savedPath, Buffer.from(await file.arrayBuffer()), { flag: "wx" });

    const evidence = await addAppraisalEvidence({
      appraisalId,
      addedByEmpid: access.employee.empid!,
      source: AppraisalEvidenceSource.EMPLOYEE,
      title: title.trim(),
      description: typeof description === "string" ? description : null,
      storageKey,
      fileName: path.basename(file.name).slice(0, 191),
      mimeType: file.type,
      metadata: { size: file.size },
    });
    return NextResponse.json({
      success: true,
      data: {
        ...evidence,
        downloadUrl: `/api/employee/appraisals/self/evidence?evidenceId=${evidence.id}`,
      },
    }, { status: 201 });
  } catch (error) {
    if (savedPath) {
      try {
        await unlink(savedPath);
      } catch (cleanupError) {
        console.error("Failed to remove unattached appraisal evidence:", cleanupError);
      }
    }
    return respondError(error);
  }
}

export async function GET(req: NextRequest) {
  const access = await authorize(req, PERMISSION_KEYS.APPRAISAL_VIEW_OWN);
  if (access.error) return access.error;
  const evidenceId = Number(req.nextUrl.searchParams.get("evidenceId"));
  if (!Number.isInteger(evidenceId) || evidenceId < 1) {
    return NextResponse.json({ error: "A valid evidence ID is required." }, { status: 400 });
  }
  try {
    const evidence = await prisma.appraisal_evidence.findFirst({
      where: {
        id: evidenceId,
        source: AppraisalEvidenceSource.EMPLOYEE,
        added_by: access.employee.empid,
        appraisal: {
          employee_id: access.employee.empid,
          company_id: access.companyId,
        },
      },
    });
    if (!evidence?.storage_key) {
      return NextResponse.json({ error: "Appraisal evidence was not found." }, { status: 404 });
    }
    const storageKey = path.basename(evidence.storage_key);
    if (storageKey !== evidence.storage_key) {
      return NextResponse.json({ error: "Appraisal evidence was not found." }, { status: 404 });
    }
    const filePath = path.join(
      process.cwd(),
      "storage",
      "appraisal-evidence",
      storageKey
    );
    const bytes = await readFile(filePath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": evidence.mime_type || "application/octet-stream",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(evidence.file_name || "evidence")}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return NextResponse.json({ error: "The stored evidence file is missing." }, { status: 404 });
    }
    return respondError(error);
  }
}
