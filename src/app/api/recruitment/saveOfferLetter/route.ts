import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { getRequestBody } from "@/lib/routeHelper";
import { formatOrdinalDate } from "@/utils/dateTime";

export async function POST(req: NextRequest) {
  const { error } = await checkAuth(req, [PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER]);
  if (error) return error;

  const body = (await getRequestBody(req)) || {};
  const rawId = String(body.candidateId ?? "");
  if (!rawId) {
    return NextResponse.json({ error: "candidateId is required" }, { status: 400 });
  }

  // ─── Resolve candidate (by numeric id OR candidate_id) ────────────────
  let candidate: { id: number; candidate_id: string | null } | null = null;
  const asNum = Number(rawId);
  if (Number.isFinite(asNum) && String(asNum) === rawId) {
    candidate = await prisma.candidates.findUnique({
      where: { id: asNum },
      select: { id: true, candidate_id: true },
    });
  }
  if (!candidate) {
    candidate = await prisma.candidates.findUnique({
      where: { candidate_id: rawId },
      select: { id: true, candidate_id: true },
    });
  }
  if (!candidate) {
    return NextResponse.json({ error: "Candidate not found" }, { status: 404 });
  }

  // ─── Helpers ──────────────────────────────────────────────────────────
  const toStr = (v: any): string | null =>
    v == null || String(v).trim() === "" ? null : String(v);

  const toInt = (v: any): number | null => {
    if (v == null || v === "") return null;
    const s = String(v).trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    const words: Record<string, number> = {
      one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
      eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
      thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
      seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    };
    return words[s.toLowerCase()] ?? null;
  };

  const toDate = (v: any): Date | null => {
    if (!v) return null;
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const toDecimal = (v: any): string | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(2) : null;
  };

    // ─── Resolve HR signatory (with FK validation) ───────────────────────
  let hrSignatoryEmpid: string | null = null;

  if (body.hrSignatoryName) {
    const hr = await prisma.users.findFirst({
      where: { name: String(body.hrSignatoryName) },
      select: { empid: true },
    });
    hrSignatoryEmpid = toStr(hr?.empid);
  }

  if (!hrSignatoryEmpid) {
    const candidateEmpid = toStr(body.hrSignatoryEmpId);
    if (candidateEmpid) {
      const exists = await prisma.users.findUnique({
        where: { empid: candidateEmpid },
        select: { empid: true },
      });
      hrSignatoryEmpid = toStr(exists?.empid);
    }
  }
  
  // ─── Map camelCase → Prisma columns ──────────────────────────────────
  const data: Record<string, any> = {
    father_name: toStr(body.fatherName),
    department: toStr(body.department),
    designation: toStr(body.designation ?? body.position),
    reporting_to: toStr(body.reportingTo),
    work_hours: toStr(body.workHours),
    date_of_joining: toDate(body.joiningDate),
    monthly_gross_salary: toDecimal(body.salaryAnnual ?? body.salary),
    probation_period: toInt(body.probationMonthsInt ?? body.probationMonths),
    notice_period: toInt(body.noticePeriodDays),
    hr_signatory_empid: hrSignatoryEmpid,
  };
  for (const key of Object.keys(data)) {
    if (data[key] == null) delete data[key];
  }

  // ─── REF NO format: RASS/<DEPT_CODE>/<MMYY>/<NNN> ───────────────────
  //   e.g.  RASS/GEN/1026/001
  //   <NNN> is a GLOBAL monthly counter across all departments
  const DEPT_CODE: Record<string, string> = {
    general: "GEN",
    engineering: "ENG",
    "human resources": "HRD",
    hr: "HRD",
    sales: "SAL",
    marketing: "MKT",
    finance: "FIN",
    operations: "OPS",
    "research and development": "RND",
    "research & development": "RND",
    design: "DSN",
    product: "PRD",
    support: "SUP",
    administration: "ADM",
    legal: "LEG",
    it: "ITS",
    "information technology": "ITS",
    accounts: "ACC",
  };

  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0"); // "10"
  const yy = String(now.getFullYear()).slice(-2);          // "26"
  const mmyy = `${mm}${yy}`;                               // "1026"

  const deptRaw = String(data.department ?? body.department ?? "").trim();
  const deptInitials =
    DEPT_CODE[deptRaw.toLowerCase()] ||
    deptRaw.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() ||
    "GEN";

  const prefix = `RASS/${deptInitials}/${mmyy}/`;

  let renderedHtml = toStr(body.renderedHtml) ?? "";

  // ─── Transaction: generate ref_no (if needed), patch HTML, save ──────
  // Retries up to 3 times on P2002 (ref_no unique-constraint collision)
  const MAX_ATTEMPTS = 3;
  let updated: any = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.candidates.findUnique({
          where: { id: candidate!.id },
          select: { ref_no: true, offer_letter_status: true, offer_letter_sent: true },
        });
        if (
          !existing ||
          existing.offer_letter_status === "PENDING" ||
          existing.offer_letter_status === "INITIATED" ||
          existing.offer_letter_sent
        ) {
          const error = new Error("Offer letter is awaiting review or has already been sent.");
          error.name = "OfferLetterLockedError";
          throw error;
        }

        let refNo = existing?.ref_no ?? null;
        if (!refNo) {
          // GLOBAL monthly count — matches RASS/*/<MMYY>/<NNN>
          const count = await tx.candidates.count({
            where: {
              AND: [
                { ref_no: { startsWith: "RASS/" } },
                { ref_no: { contains: `/${mmyy}/` } },
              ],
            },
          });
          const seq = String(count + 1).padStart(3, "0"); // "001", "002"…
          refNo = `${prefix}${seq}`;
        }

        // Patch the FINAL ref no into the HTML we're about to store
        let html = renderedHtml;
        if (html) {
          const saveDate = formatOrdinalDate(now.toISOString().slice(0, 10)); // e.g. "28th October 2026"

          html = html
            .replace(
              /<strong>REF NO:<\/strong>[^<]*/,
              `<strong>REF NO:</strong> ${refNo}`,
            )
            .replace(
              /<strong>DATE:<\/strong>[^<]*/,
              `<strong>DATE:</strong> ${saveDate}`,
            );
        }

        const savePermission = await tx.candidates.updateMany({
          where: {
            id: candidate!.id,
            offer_letter_status: { notIn: ["PENDING", "INITIATED"] },
            offer_letter_sent: false,
          },
          data: {
            ...data,
            ref_no: refNo,
            offer_letter_html: html || null,
            offer_letter_status: "DRAFT",
            offer_letter_submitted_by: null,
            offer_letter_submitted_at: null,
            offer_letter_approved_by: null,
            offer_letter_approved_at: null,
            offer_letter_rejected_by: null,
            offer_letter_rejected_at: null,
            offer_letter_rejection_reason: null,
          },
        });
        if (savePermission.count !== 1) {
          const error = new Error("Offer letter is awaiting review or has already been sent.");
          error.name = "OfferLetterLockedError";
          throw error;
        }

        return tx.candidates.findUniqueOrThrow({
          where: { id: candidate!.id },
          select: {
            id: true,
            candidate_id: true,
            ref_no: true,
            offer_letter_html: true,
            offer_letter_status: true,
            offer_letter_rejection_reason: true,
            offer_letter_sent: true,
            father_name: true,
            department: true,
            designation: true,
            date_of_joining: true,
            monthly_gross_salary: true,
            probation_period: true,
            notice_period: true,
            reporting_to: true,
            work_hours: true,
            hr_signatory_empid: true,
          },
        });
      });
      break; // success → exit retry loop
    } catch (err: any) {
      if (err?.name === "OfferLetterLockedError") {
        return NextResponse.json(
          { error: err.message },
          { status: 409 },
        );
      }
      if (err?.code === "P2002" && attempt < MAX_ATTEMPTS) {
        // Another save raced us — recompute count and retry
        continue;
      }
      if (err?.code === "P2002") {
        return NextResponse.json(
          { error: "REF NO collision — please retry save." },
          { status: 409 },
        );
      }
      console.error("Failed to save offer letter:", err);
      return NextResponse.json(
        { error: "Failed to save offer letter" },
        { status: 500 },
      );
    }
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Failed to save offer letter" },
      { status: 500 },
    );
  }

  // ─── Persist address to candidate_details → candidates_addresses ─────
  const address = toStr(body.candidateAddress ?? body.address);
  const candidateName = toStr(body.candidateName);

  if ((address || candidateName) && candidate.candidate_id) {
    try {
      
      // 1. Find details using the actual Prisma relation first.
      let details = await prisma.candidate_details.findUnique({
        where: {
          candidates_table_id: candidate.id,
        },
        select: {
          id: true,
        },
      });

      // 2. Fall back to the legacy string identifier only if necessary.
      if (!details && candidate.candidate_id) {
        const legacyDetails = await prisma.candidate_details.findFirst({
          where: {
            candidate_id: candidate.candidate_id,
          },
          select: {
            id: true,
            candidates_table_id: true,
          },
        });

        if (legacyDetails) {
          // Never attach a record already linked to another candidate.
          if (
            legacyDetails.candidates_table_id != null &&
            legacyDetails.candidates_table_id !== candidate.id
          ) {
            throw new Error(
              "Candidate details are linked to a different candidate."
            );
          }

          details = await prisma.candidate_details.update({
            where: {
              id: legacyDetails.id,
            },
            data: {
              candidates_table_id: candidate.id,
            },
            select: {
              id: true,
            },
          });
        }
      }

      // 3. Create details only if no matching record exists.
      if (!details) {
        details = await prisma.candidate_details.create({
          data: {
            candidate_id: candidate.candidate_id,
            candidates_table_id: candidate.id,
            name: candidateName,
          },
          select: {
            id: true,
          },
        });
      } else if (candidateName) {
        await prisma.candidate_details.update({
          where: {
            id: details.id,
          },
          data: {
            name: candidateName,
          },
        });
      }
      // 4) Upsert the address row keyed on candidate_details.id
      if (address) {
        const existingAddress = await prisma.candidates_addresses.findFirst({
          where: { candidate_id: details.id },
          select: { id: true },
        });

        if (existingAddress) {
          await prisma.candidates_addresses.update({
            where: { id: existingAddress.id },
            data: { address_line1: address },
          });
        } else {
          await prisma.candidates_addresses.create({
            data: {
              candidate_id: details.id,
              address_line1: address,
              city: "",
              state: "",
              country: "",
              pincode: "",
            },
          });
        }
      }
    } catch (addrErr) {
      // Don't fail the whole request if the address save fails — log it
      console.error("Failed to save candidate address:", addrErr);
    }
  }

  return NextResponse.json({ message: "Offer letter saved", candidate: updated });
}