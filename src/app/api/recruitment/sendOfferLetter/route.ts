import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import nodemailer from "nodemailer";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { getRequestBody } from "@/lib/routeHelper";

export const runtime = "nodejs";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function POST(req: NextRequest) {
  try {
    // 1. Authenticate and check recruitment permission.
    const { error } = await checkAuth(req, [
      PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER,
    ]);

    if (error) return error;

    // 2. Read and validate the candidate ID + the PDF bytes.
    const body = (await getRequestBody(req)) || {};
    const candidateId = body.candidateId;
    const pdfBase64 = body.pdfBase64;

    if (!candidateId || typeof candidateId !== "string") {
      return NextResponse.json(
        { error: "A valid candidateId is required" },
        { status: 400 }
      );
    }

    if (!pdfBase64 || typeof pdfBase64 !== "string") {
      return NextResponse.json(
        { error: "Missing pdfBase64 — cannot send offer letter" },
        { status: 400 }
      );
    }
    // 3. Find the candidate (including details for address/father name if needed).
    const candidate = await prisma.candidates.findUnique({
      where: { candidate_id: candidateId },
      include: {
        candidate_details: {
          include: { addresses: true }
        }
      }
    });

    if (!candidate) {
      return NextResponse.json(
        { error: "Candidate not found" },
        { status: 404 }
      );
    }

    // 4. Prevent sending the same offer letter twice.
    if (candidate.offer_letter_sent) {
      return NextResponse.json(
        { error: "Offer letter has already been sent" },
        { status: 409 }
      );
    }
    if (candidate.offer_letter_status !== "INITIATED") {
      return NextResponse.json(
        { error: "Offer letter must be approved and initiated before it can be sent" },
        { status: 409 }
      );
    }

    // 5. Validate the recipient email.
    if (!candidate.email) {
      return NextResponse.json(
        { error: "Candidate email address is missing" },
        { status: 400 }
      );
    }

    const candidateName = candidate.name || "Candidate";
    const designation = candidate.designation || "Full Stack Web Developer";

    // Extract address from the included details
    const candidateAddress = candidate.candidate_details?.addresses?.[0]?.address_line1 || "";

    // 7. Fetch company details from the database for the EMAIL AND PDF.
    const companyRecord = await prisma.company.findFirst({
      select: {
        name: true,      
      },
    });

    if (!companyRecord) {
      return NextResponse.json(
        { error: "Company details not found" },
        { status: 404 }
      );
    }

    const companyName = companyRecord.name?.trim() || "";
    // 8. Use the PDF bytes the client generated from the saved HTML
    const pdfBuffer = Buffer.from(pdfBase64, "base64");

    if (pdfBuffer.subarray(0, 5).toString() !== "%PDF-") {
      return NextResponse.json(
        { error: "Invalid PDF payload" },
        { status: 400 }
      );
    }

    // 9. Validate SMTP configuration.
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

    // 10. Configure the email transporter.
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
      tls: {
        rejectUnauthorized: false,
      },
    });

    const safeName = candidateName.replace(
      /[^a-zA-Z0-9_-]+/g,
      "_"
    );

    const fileName = `Offer_Letter_${safeName}.pdf`;

    // Escape all database-sourced company details before inserting into HTML.
    const safeCompanyName = escapeHtml(companyName);

    // 11. Send the email with the formatted PDF attached.
    // ONLY THE COMPANY DETAILS IN THIS EMAIL BODY ARE DYNAMIC.
    await transporter.sendMail({
      from: `"Sukla Manna - HR Director" <${process.env.EMAIL_USER}>`,
      to: candidate.email,
      subject: `Offer Letter - ${designation}`,

      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.8;color:#222;max-width:650px;margin:0 auto;padding:24px;">
          <p>Dear ${escapeHtml(candidateName)},</p>
          <p>
            Greetings from
            <strong>${safeCompanyName}</strong>!
          </p>

          <p>
            We are elated to inform you that you have been selected
            for the profile of
            <strong>${escapeHtml(designation)}</strong>
            with <strong>${safeCompanyName}</strong>, and I welcome
            you aboard on behalf of our Company. Please find enclosed
            the Offer Letter with this email.
            You are requested to sign the duplicate copy of the
            enclosed Offer Letter and send it back as confirmation
            of acceptance of the appointment.
          </p>

          <p>
            We shall keep you posted on further formalities once we
            have received your signed copy of the offer letter.
            In case of any clarification, please feel free to write
            back to us on the same email ID.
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

    // 12. Mark as sent only after the email succeeds.
    await prisma.candidates.update({
      where: { candidate_id: candidateId },
      data: { offer_letter_sent: true, offer_letter_status: "GENERATED" },
    });

    return NextResponse.json({
      message: "Offer letter generated and emailed successfully",
      fileName,
    });
  } catch (error) {
    console.error("Send offer letter error:", error);

    return NextResponse.json(
      { error: "Failed to generate or send the offer letter" },
      { status: 500 }
    );
  }
}