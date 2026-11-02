import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { getRequestBody } from "@/lib/routeHelper";
import { formatOrdinalDate } from "@/utils/dateTime";

type RouteContext = {
  params: Promise<{ empid: string }>;
};

// ── helpers ─────────────────────────────────────────────────────────────

const toStr = (v: any): string | null =>
  v == null || String(v).trim() === "" ? null : String(v).trim();

const toDate = (v: any): Date | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

// Local ISO date — avoids the UTC-midnight shift bug that produced
// "1st November" when today is 2nd November in IST.
const toLocalIsoDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

// Extracts the DATE value out of the rendered HTML.
// Tolerates both "<strong>DATE:</strong> - 5th December 2026"
// and           "<strong>DATE:</strong> 5th December 2026".
const extractDateFromHtml = (html: string): string | null => {
  const m = html.match(/<strong>DATE:<\/strong>\s*(?:-\s*)?([^<\n]+)/i);
  return m ? m[1].trim() : null;
};

// Parses free-text dates, including ordinal suffixes
// ("5th December 2026" → Date). Falls back to null when unparseable.
const parseDisplayDate = (s: string | null): Date | null => {
  if (!s) return null;

  const cleaned = s.replace(/(\d+)(st|nd|rd|th)/i, "$1").trim();
  const d = new Date(cleaned);

  return Number.isNaN(d.getTime()) ? null : d;
};

// ── GET: load previously saved letter ───────────────────────────────────

export async function GET(req: NextRequest, { params }: RouteContext) {
  const { error } = await checkAuth(req, [
    PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
  ]);
  if (error) return error;

  const { empid } = await params;

  if (!empid || !empid.trim()) {
    return NextResponse.json({ error: "Invalid empid" }, { status: 400 });
  }

  const emp = await prisma.employees.findFirst({
    where: { user_empid: empid },
    select: {
      empid: true,
      user_empid: true,
      experience_letter_html: true,
      experience_letter_ref_no: true,
      experience_letter_date: true,
    },
  });

  if (!emp) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  return NextResponse.json({
    experienceLetter: emp.experience_letter_html
      ? {
          rendered_html: emp.experience_letter_html,
          ref_no: emp.experience_letter_ref_no,
          letter_date: emp.experience_letter_date,
        }
      : null,
  });
}

// ── POST: save (or re-save) the letter ──────────────────────────────────

export async function POST(req: NextRequest, { params }: RouteContext) {
  const { error } = await checkAuth(req, [
    PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
  ]);
  if (error) return error;

  const { empid } = await params;

  if (!empid || !empid.trim()) {
    return NextResponse.json({ error: "Invalid empid" }, { status: 400 });
  }

  const body = (await getRequestBody(req)) || {};

  // Find employee. `department` is intentionally not selected — it does not
  // exist in the employees Prisma model.
  const emp = await prisma.employees.findFirst({
    where: { user_empid: empid },
    select: {
      empid: true,
      user_empid: true,
    },
  });

  if (!emp) {
    return NextResponse.json({ error: "Employee not found" }, { status: 404 });
  }

  const renderedHtml = toStr(body.renderedHtml) ?? "";

  // Same department codes as the Offer Letter API.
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

  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yy = String(now.getFullYear()).slice(-2);
  const mmyy = `${mm}${yy}`;

  // Department comes from the frontend request.
  const deptRaw = String(body.department ?? "").trim();

  const deptInitials =
    DEPT_CODE[deptRaw.toLowerCase()] ||
    deptRaw.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() ||
    "GEN";

  const prefix = `RASS/${deptInitials}/${mmyy}/`;

  const MAX_ATTEMPTS = 3;
  let updated: any = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      updated = await prisma.$transaction(async (tx) => {
        // 1) Reference number — keep existing if already generated.
        const existing = await tx.employees.findUnique({
          where: { empid: emp.empid },
          select: { experience_letter_ref_no: true },
        });

        let refNo = existing?.experience_letter_ref_no ?? null;

        if (!refNo) {
          // Global monthly counter across all departments,
          // matching the Offer Letter reference logic.
          const count = await tx.employees.count({
            where: {
              AND: [
                { experience_letter_ref_no: { startsWith: "RASS/" } },
                { experience_letter_ref_no: { contains: `/${mmyy}/` } },
              ],
            },
          });

          refNo = `${prefix}${String(count + 1).padStart(3, "0")}`;
        }

        // 2) Resolve the effective letter date.
        //    Priority: user's edited HTML  →  client-supplied ISO  →  now.
        const htmlDateStr = extractDateFromHtml(renderedHtml);
        const htmlDate = parseDisplayDate(htmlDateStr);

        const letterDate =
          htmlDate ??                 // user's edited date in the HTML
          toDate(body.letterDate) ??  // client's date (ISO)
          now;

        // 3) Build final HTML.
        let html = renderedHtml;

        if (html) {
          // Always enforce REF NO (server-owned).
          html = html.replace(
            /<strong>REF NO:<\/strong>[^<]*/,
            `<strong>REF NO:</strong> ${refNo}`
          );

          // Only stamp DATE if the HTML has no usable date —
          // otherwise leave the user's edit untouched.
          if (!htmlDate) {
            const printedDate = formatOrdinalDate(toLocalIsoDate(letterDate));

            html = html.replace(
              /<strong>DATE:<\/strong>[^<]*/,
              `<strong>DATE:</strong> - ${printedDate}`
            );
          }
        }

        return tx.employees.update({
          where: { empid: emp.empid },
          data: {
            experience_letter_html: html || null,
            experience_letter_ref_no: refNo,
            experience_letter_date: letterDate,
          },
          select: {
            empid: true,
            experience_letter_html: true,
            experience_letter_ref_no: true,
            experience_letter_date: true,
          },
        });
      });

      break;
    } catch (err: any) {
      if (err?.code === "P2002" && attempt < MAX_ATTEMPTS) {
        continue;
      }

      if (err?.code === "P2002") {
        return NextResponse.json(
          { error: "REF NO collision — please retry save." },
          { status: 409 }
        );
      }

      console.error("Failed to save experience letter:", err);

      return NextResponse.json(
        { error: "Failed to save experience letter" },
        { status: 500 }
      );
    }
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Failed to save experience letter" },
      { status: 500 }
    );
  }

  return NextResponse.json({
    message: "Experience letter saved",
    employee: updated,
  });
}