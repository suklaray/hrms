import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import nodemailer from "nodemailer";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.PAYSLIP_DISBURSED);
  if ("error" in auth) return auth.error;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!isRecord(parsed)) throw new Error("Request body must be an object.");
    body = parsed;
  } catch {
    return NextResponse.json(
      { error: "A valid JSON request body is required." },
      { status: 400 }
    );
  }

  const empid = typeof body.empid === "string" ? body.empid.trim() : "";
  const pdfBase64 =
    typeof body.pdfBase64 === "string" ? body.pdfBase64 : "";
  if (!empid || !pdfBase64) {
    return NextResponse.json(
      { error: "Employee ID and settlement PDF are required." },
      { status: 400 }
    );
  }

  const pdfBuffer = Buffer.from(pdfBase64, "base64");
  if (
    pdfBuffer.length === 0 ||
    pdfBuffer.length > 15 * 1024 * 1024 ||
    pdfBuffer.subarray(0, 5).toString() !== "%PDF-"
  ) {
    return NextResponse.json(
      { error: "The settlement PDF is invalid or exceeds the 15 MB limit." },
      { status: 400 }
    );
  }

  try {
    const settlement = await prisma.fnf_settlement.findUnique({
      where: { empid },
      select: {
        status: true,
        employee: { select: { name: true, email: true } },
        company: { select: { name: true } },
      },
    });

    if (!settlement) {
      return NextResponse.json(
        { error: "Full and final settlement was not found." },
        { status: 404 }
      );
    }
    if (settlement.status !== "DISBURSED") {
      return NextResponse.json(
        { error: "Only a disbursed settlement can be sent by email." },
        { status: 409 }
      );
    }
    if (!settlement.employee.email) {
      return NextResponse.json(
        { error: "Employee email address is missing." },
        { status: 400 }
      );
    }
    if (
      !process.env.SMTP_HOST ||
      !process.env.EMAIL_USER ||
      !process.env.EMAIL_PASS
    ) {
      return NextResponse.json(
        { error: "SMTP configuration is incomplete." },
        { status: 500 }
      );
    }

    const smtpPort = Number(process.env.SMTP_PORT || 465);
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
    const employeeName = settlement.employee.name || "Employee";
    const companyName = settlement.company.name?.trim() || "our company";
    const safeEmployeeName = employeeName.replace(/[^a-zA-Z0-9_-]+/g, "_");

    await transporter.sendMail({
      from: `"Sukla Manna - HR Director" <${process.env.EMAIL_USER}>`,
      to: settlement.employee.email,
      subject: `Full & Final Settlement - ${companyName}`,
      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.8;color:#222;max-width:650px;margin:0 auto;padding:24px;">
          <p>Dear ${escapeHtml(employeeName)},</p>
          <p>Greetings from <strong>${escapeHtml(companyName)}</strong>!</p>
          <p>
            Your Full &amp; Final Settlement has been disbursed. Please find
            the settlement statement attached for your records.
          </p>
          <p>
            If you have any questions, please reply to this email.
          </p>
          <p>
            Thanks and Regards,<br /><br />
            <strong>Sukla Manna</strong><br />
            HR Director<br />
            ${escapeHtml(companyName)}
          </p>
        </div>
      `,
      attachments: [
        {
          filename: `Full_Final_Settlement_${safeEmployeeName}.pdf`,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });

    return NextResponse.json({
      success: true,
      message: `Settlement statement sent to ${settlement.employee.email}.`,
    });
  } catch (error) {
    console.error("Failed to send full and final settlement email:", error);
    return NextResponse.json(
      { error: "Failed to send the full and final settlement email." },
      { status: 500 }
    );
  }
}
