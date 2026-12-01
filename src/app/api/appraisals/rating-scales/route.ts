import { NextRequest, NextResponse } from "next/server";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import {
  AppraisalServiceError,
  createAppraisalRatingScale,
} from "@/lib/appraisals/service";

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  if (!companyId) {
    return NextResponse.json({ error: "Company context is required." }, { status: 403 });
  }
  try {
    const scales = await prisma.appraisal_rating_scale.findMany({
      where: { company_id: companyId },
      include: {
        bands: { orderBy: { rating_value: "desc" } },
        _count: { select: { templates: true } },
      },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ success: true, data: scales });
  } catch (error) {
    console.error("Failed to load appraisal rating scales:", error);
    return NextResponse.json(
      { error: "Failed to load appraisal rating scales." },
      { status: 500 }
    );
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
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new AppraisalServiceError("Request body must be an object.", "INVALID_INPUT");
    }
    const input = body as Record<string, unknown>;
    if (
      typeof input.name !== "string" ||
      typeof input.code !== "string" ||
      !Array.isArray(input.bands)
    ) {
      throw new AppraisalServiceError("Rating scale fields are invalid.", "INVALID_INPUT");
    }
    const bands = input.bands.map((rawBand) => {
      if (!rawBand || typeof rawBand !== "object" || Array.isArray(rawBand)) {
        throw new AppraisalServiceError("Rating band is invalid.", "INVALID_INPUT");
      }
      const band = rawBand as Record<string, unknown>;
      if (typeof band.value !== "number" || typeof band.label !== "string") {
        throw new AppraisalServiceError("Rating band value and label are required.", "INVALID_INPUT");
      }
      return {
        value: band.value,
        label: band.label,
        description: typeof band.description === "string" ? band.description : null,
      };
    });
    const data = await createAppraisalRatingScale({
      companyId,
      actorEmpid,
      name: input.name,
      code: input.code,
      description: typeof input.description === "string" ? input.description : null,
      bands,
    });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    if (error instanceof AppraisalServiceError) {
      const status = error.code === "INVALID_INPUT" ? 400 : error.code === "FORBIDDEN" ? 403 : 409;
      return NextResponse.json({ error: error.message }, { status });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    console.error("Failed to create appraisal rating scale:", error);
    return NextResponse.json(
      { error: "Failed to create appraisal rating scale." },
      { status: 500 }
    );
  }
}
