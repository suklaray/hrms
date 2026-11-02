import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import nodemailer from "nodemailer";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { getRequestBody } from "@/lib/routeHelper";
import { formatOrdinalDate } from "@/utils/dateTime";

export const runtime = "nodejs";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const toDate = (v: any): Date | null => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const toLocalIsoDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const extractDateFromHtml = (html: string): string | null => {
  const m = html.match(/<strong>DATE:<\/strong>\s*(?:-\s*)?([^<\n]+)/i);
  return m ? m[1].trim() : null;
};

const parseDisplayDate = (s: string | null): Date | null => {
  if (!s) return null;
  const cleaned = s.replace(/(\d+)(st|nd|rd|th)/i, "$1").trim();
  const d = new Date(cleaned);
  return Number.isNaN(d.getTime()) ? null : d;
};
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ empid: string }> }   // ✅ FIX #1: Promise type
) {
  try {
    // 1. Authenticate and check experience-letter permission.
    const { error } = await checkAuth(req, [
      PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
    ]);
    if (error) return error;

    // 2. Unwrap params. URL carries the STRING empid (e.g. "NE2382" = users.empid).
    const { empid } = await params;                     // ✅ FIX #1: await
    const cleanEmpid = String(empid ?? "").trim();
    if (!cleanEmpid) {
      return NextResponse.json({ error: "Invalid empid" }, { status: 400 });
    }

    const body = (await getRequestBody(req)) || {};
    const pdfBase64 = body.pdfBase64;
    const renderedHtml = String(body.renderedHtml ?? "");
    const suppliedRef = body.referenceNo ? String(body.referenceNo) : null;

    if (!pdfBase64 || typeof pdfBase64 !== "string") {
      return NextResponse.json(
        { error: "Missing pdfBase64 — cannot send experience letter" },
        { status: 400 }
      );
    }

    // 3. Find the employees row via the STRING link (user_empid / main_employee_id).
    //    employees.empid is Int; the URL string lives on users.empid and is mirrored
    //    into employees.user_empid / employees.main_employee_id.
    const emp = await prisma.employees.findFirst({      // ✅ FIX #2
      where: {
        OR: [
          { user_empid: cleanEmpid },
          { main_employee_id: cleanEmpid },
        ],
      },
      select: {
        empid: true,
        name: true,
        email: true,
        experience_letter_html: true,
        experience_letter_ref_no: true,
        experience_letter_date: true,
        user: {
          select: {
            position: true,
            departments: { select: { name: true }, take: 1 },  // ✅ FIX #3
          },
        },
      },
    });

    if (!emp) {
      return NextResponse.json(
        { error: "Employee not found" },
        { status: 404 }
      );
    }

    const empidNum = emp.empid;                         // Int PK — safe for update()
    const deptRaw = String(emp.user?.departments?.[0]?.name ?? "").trim();  // ✅ FIX #3

    // 4. Validate recipient email.
    if (!emp.email) {
      return NextResponse.json(
        { error: "Employee email address is missing" },
        { status: 400 }
      );
    }

    const employeeName = emp.name || "Employee";

    // 5. Fetch company details for the email body.
    const companyRecord = await prisma.company.findFirst({
      select: { name: true },
    });
    if (!companyRecord) {
      return NextResponse.json(
        { error: "Company details not found" },
        { status: 404 }
      );
    }
    const companyName = companyRecord.name?.trim() || "";

    // 6. Validate the PDF bytes the client generated.
    const pdfBuffer = Buffer.from(pdfBase64, "base64");
    if (pdfBuffer.subarray(0, 5).toString() !== "%PDF-") {
      return NextResponse.json(
        { error: "Invalid PDF payload" },
        { status: 400 }
      );
    }

    // 7. Generate / reuse REF NO: RASS/<DEPT_CODE>/<MMYY>/<NNN>
    const DEPT_CODE: Record<string, string> = {
      general: "GEN", engineering: "ENG", "human resources": "HRD", hr: "HRD",
      sales: "SAL", marketing: "MKT", finance: "FIN", operations: "OPS",
      "research and development": "RND", "research & development": "RND",
      design: "DSN", product: "PRD", support: "SUP", administration: "ADM",
      legal: "LEG", it: "ITS", "information technology": "ITS", accounts: "ACC",
    };

    const now = new Date();
    const mmyy = `${String(now.getMonth() + 1).padStart(2, "0")}${String(
      now.getFullYear()
    ).slice(-2)}`;

    const deptInitials =
      DEPT_CODE[deptRaw.toLowerCase()] ||
      deptRaw.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() ||
      "GEN";
    const prefix = `RASS/${deptInitials}/${mmyy}/`;

    let refNo = suppliedRef ?? emp.experience_letter_ref_no ?? null;
    if (!refNo) {
      const count = await prisma.employees.count({
        where: {
          AND: [
            { experience_letter_ref_no: { startsWith: "RASS/" } },
            { experience_letter_ref_no: { contains: `/${mmyy}/` } },
          ],
        },
      });
      refNo = `${prefix}${String(count + 1).padStart(3, "0")}`;
    }
    
    const htmlDateStr = extractDateFromHtml(renderedHtml);
    const htmlDate = parseDisplayDate(htmlDateStr);

    const letterDate: Date = htmlDate ?? toDate(body.letterDate) ?? now;

    let finalHtml = renderedHtml;
    if (finalHtml) {
      finalHtml = finalHtml.replace(
        /<strong>REF NO:<\/strong>[^<]*/,
        `<strong>REF NO:</strong> ${refNo}`
      );

      if (!htmlDate) {
        const stampedDate = formatOrdinalDate(toLocalIsoDate(letterDate));
        finalHtml = finalHtml.replace(
          /<strong>DATE:<\/strong>[^<]*/,
          `<strong>DATE:</strong> - ${stampedDate}`
        );
      }
    } else {
      finalHtml = emp.experience_letter_html ?? "";
    }
    // 8. Validate SMTP configuration.
    const smtpPort = Number(process.env.SMTP_PORT || 465);

    if (
      !process.env.SMTP_HOST ||
      !process.env.EMAIL_USER ||
      !process.env.EMAIL_PASS
    ) {
      return NextResponse.json(
        { error: "SMTP configuration is incomplete" },
        { status: 500 }
      );
    }

    // 9. Configure the email transporter.
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
      tls: { rejectUnauthorized: false },
    });

    const safeName = employeeName.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const fileName = `Experience_Letter_${safeName}.pdf`;

    const safeCompanyName = escapeHtml(companyName);

    // 10. Send the email with the formatted PDF attached.
    await transporter.sendMail({
      from: `"Sukla Manna - HR Director" <${process.env.EMAIL_USER}>`,
      to: emp.email,
      subject: `Experience Letter - ${employeeName}`,

      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.8;color:#222;max-width:650px;margin:0 auto;padding:24px;">
          <p>Dear ${escapeHtml(employeeName)},</p>

          <p>
            Greetings from <strong>${safeCompanyName}</strong>!
          </p>

          <p>
            Please find enclosed your Experience Letter from
            <strong>${safeCompanyName}</strong>. The certificate
            acknowledges your tenure and contributions during your
            employment with us.
          </p>

          <p>
            We thank you for your service and wish you continued
            success in all your future endeavours. For any
            clarifications, feel free to write back to us on the
            same email ID.
          </p>

          <p>
            Thanks and Regards,<br /><br />
            <strong>Sukla Manna</strong><br />
            HR Director<br />
            ${safeCompanyName}
          </p>
        </div>
      `,

      attachments: [
        {
          filename: fileName,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });

    // 11. Persist the sent version only after the email succeeds.
    await prisma.employees.update({
      where: { empid: empidNum },                       // ✅ Int PK
      data: {
        experience_letter_html: finalHtml || null,
        experience_letter_ref_no: refNo,
        experience_letter_date: letterDate,
        experience_letter_sent_at: now,
      },
    });

    return NextResponse.json({
      message: "Experience Letter PDF sent successfully",
      fileName,
      employee: {
        empid: empidNum,                                // Int PK
        employee_id: cleanEmpid,                        // echo the string
        experience_letter_ref_no: refNo,
        experience_letter_date: letterDate,
        experience_letter_sent_at: now,
      },
    });
  } catch (error) {
    console.error("Send experience letter error:", error);
    return NextResponse.json(
      { error: "Failed to generate or send the experience letter" },
      { status: 500 }
    );
  }
}