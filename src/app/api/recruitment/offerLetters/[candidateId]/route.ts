import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ candidateId: string }> }
) {
  const raw = (await params).candidateId;

  try {
    let candidate: { id: number } | null = null;

    const asNum = Number(raw);
    if (Number.isFinite(asNum) && String(asNum) === raw) {
      candidate = await prisma.candidates.findUnique({
        where: { id: asNum },
        select: { id: true },
      });
    }
    if (!candidate) {
      candidate = await prisma.candidates.findUnique({
        where: { candidate_id: raw },
        select: { id: true },
      });
    }
    if (!candidate) {
      return NextResponse.json(
        { error: "Candidate not found", candidateId: raw },
        { status: 404 }
      );
    }

    const offerLetter = await prisma.candidates.findUnique({
      where: { id: candidate.id },
      select: {
        id: true,
        candidate_id: true,
        name: true,
        email: true,
        contact_number: true,
        father_name: true,
        designation: true,
        department: true,
        date_of_joining: true,
        monthly_gross_salary: true,
        probation_period: true,
        notice_period: true,
        reporting_to: true,
        work_hours: true,
        ref_no: true,

        offer_letter_html: true,
        offer_letter_sent: true,
        offer_letter_status: true,
        offer_letter_submitted_by: true,
        offer_letter_submitted_at: true,
        offer_letter_approved_by: true,
        offer_letter_approved_at: true,
        offer_letter_rejected_by: true,
        offer_letter_rejected_at: true,
        offer_letter_rejection_reason: true,
        hr_signatory_empid: true,
        hr_signatory: {
          select: { empid: true, name: true, email: true, position: true },
        },

        // 🆕 Address comes from candidate_details → candidates_addresses
        candidate_details: {
          select: {
            id: true,
            candidate_id: true,
            name: true,
            email: true,
            addresses: {
              select: {
                id: true,
                address_line1: true,
              },
              take: 1,
            },
          },
        },

        created_at: true,
      },
    });
    // console.log("GET offerLetters:", { candidateId: raw, offerLetter });
    return NextResponse.json({
      offerLetters:
        offerLetter && offerLetter.offer_letter_html ? [offerLetter] : [],
    });
  } catch (err: any) {
    console.error("GET offerLetters failed:", err);
    return NextResponse.json(
      { error: err?.message ?? "Internal error" },
      { status: 500 }
    );
  }
}