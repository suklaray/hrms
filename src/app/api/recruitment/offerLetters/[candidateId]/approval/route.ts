import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { isRoleAncestor } from "@/lib/employeeExitAccess";
import { isSuperAdmin } from "@/rbac/service";

type RouteContext = { params: Promise<{ candidateId: string }> };

async function findCandidate(candidateId: string) {
  const numericId = Number(candidateId);
  if (Number.isInteger(numericId) && String(numericId) === candidateId) {
    const candidate = await prisma.candidates.findUnique({
      where: { id: numericId },
      select: {
        id: true,
        offer_letter_html: true,
        offer_letter_sent: true,
        offer_letter_status: true,
        offer_letter_submitted_by: true,
      },
    });
    if (candidate) return candidate;
  }

  return prisma.candidates.findUnique({
    where: { candidate_id: candidateId },
    select: {
      id: true,
      offer_letter_html: true,
      offer_letter_sent: true,
      offer_letter_status: true,
      offer_letter_submitted_by: true,
    },
  });
}

function actorId(user: { empid?: string; id: number | string } | undefined) {
  return String(user?.empid ?? user?.id ?? "").trim();
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  const { error, user } = await checkAuth(req, [
    PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER,
  ]);
  if (error) return error;

  try {
    const { candidateId } = await params;
    const candidate = await findCandidate(candidateId);
    if (!candidate) {
      return NextResponse.json({ error: "Candidate not found" }, { status: 404 });
    }
    if (!candidate.offer_letter_html?.trim()) {
      return NextResponse.json(
        { error: "Save the offer letter as a draft before submitting it for approval" },
        { status: 400 },
      );
    }

    const result = await prisma.candidates.updateMany({
      where: {
        id: candidate.id,
        offer_letter_status: "DRAFT",
        offer_letter_sent: false,
      },
      data: {
        offer_letter_status: "PENDING",
        offer_letter_submitted_by: actorId(user),
        offer_letter_submitted_at: new Date(),
        offer_letter_approved_by: null,
        offer_letter_approved_at: null,
        offer_letter_rejected_by: null,
        offer_letter_rejected_at: null,
        offer_letter_rejection_reason: null,
      },
    });
    if (result.count !== 1) {
      return NextResponse.json(
        { error: "Only a saved draft can be submitted for approval" },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message: "Offer letter submitted for approval",
      status: "PENDING",
    });
  } catch (error) {
    console.error("Failed to submit offer letter for approval:", error);
    return NextResponse.json(
      { error: "Failed to submit offer letter for approval" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { error, user } = await checkAuth(req, [
    PERMISSIONS.RECRUITMENT.APPROVE_OFFER_LETTER,
  ]);
  if (error) return error;

  try {
    const { candidateId } = await params;
    const body = await req.json();
    const action = String(body.action ?? "").toUpperCase();
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";

    if (action !== "APPROVED" && action !== "REJECTED") {
      return NextResponse.json(
        { error: "action must be APPROVED or REJECTED" },
        { status: 400 },
      );
    }
    if (action === "REJECTED" && !reason) {
      return NextResponse.json(
        { error: "A rejection reason is required" },
        { status: 400 },
      );
    }
    if (reason.length > 2000) {
      return NextResponse.json(
        { error: "Rejection reason must be 2000 characters or fewer" },
        { status: 400 },
      );
    }

    const candidate = await findCandidate(candidateId);
    if (!candidate) {
      return NextResponse.json({ error: "Candidate not found" }, { status: 404 });
    }
    if (
      candidate.offer_letter_status !== "PENDING" ||
      candidate.offer_letter_sent
    ) {
      return NextResponse.json(
        { error: "There is no pending offer letter to review" },
        { status: 409 },
      );
    }
    if (
      candidate.offer_letter_submitted_by &&
      candidate.offer_letter_submitted_by === actorId(user)
    ) {
      return NextResponse.json(
        { error: "You cannot review your own offer-letter submission" },
        { status: 403 },
      );
    }

    const reviewerId = actorId(user);
    if (!isSuperAdmin(user)) {
      const submittedBy = candidate.offer_letter_submitted_by;
      const submittedById = Number(submittedBy);
      const submitterLookup = submittedBy
        ? prisma.users.findFirst({
            where: {
              OR: [
                { empid: submittedBy },
                ...(Number.isSafeInteger(submittedById) && submittedById > 0
                  ? [{ id: submittedById }]
                  : []),
              ],
            },
            select: { id: true, roleId: true },
          })
        : Promise.resolve(null);
      const [reviewer, submitter, roles] = await Promise.all([
        user?.empid
          ? prisma.users.findUnique({
              where: { empid: user.empid },
              select: { id: true, roleId: true },
            })
          : prisma.users.findUnique({
              where: { id: Number(user?.id) },
              select: { id: true, roleId: true },
            }),
        submitterLookup,
        prisma.role.findMany({ select: { id: true, parentId: true } }),
      ]);

      if (
        !reviewer ||
        !submitter ||
        reviewer.id === submitter.id ||
        !isRoleAncestor(reviewer.roleId, submitter.roleId, roles)
      ) {
        return NextResponse.json(
          { error: "Only a higher-level role in the submitter's role hierarchy can review this offer letter" },
          { status: 403 },
        );
      }
    }

    const result = await prisma.candidates.updateMany({
      where: {
        id: candidate.id,
        offer_letter_status: "PENDING",
        offer_letter_sent: false,
      },
      data:
        action === "APPROVED"
          ? {
              offer_letter_status: "INITIATED",
              offer_letter_approved_by: reviewerId,
              offer_letter_approved_at: new Date(),
              offer_letter_rejected_by: null,
              offer_letter_rejected_at: null,
              offer_letter_rejection_reason: null,
            }
          : {
              offer_letter_status: "REJECTED",
              offer_letter_approved_by: null,
              offer_letter_approved_at: null,
              offer_letter_rejected_by: reviewerId,
              offer_letter_rejected_at: new Date(),
              offer_letter_rejection_reason: reason,
            },
    });

    if (result.count !== 1) {
      return NextResponse.json(
        { error: "This offer letter has already been reviewed" },
        { status: 409 },
      );
    }

    return NextResponse.json({
      message:
        action === "APPROVED"
          ? "Offer letter approved and initiated. It is ready to email."
          : "Offer letter rejected",
      status: action === "APPROVED" ? "INITIATED" : action,
      rejectionReason: action === "REJECTED" ? reason : null,
    });
  } catch (error) {
    console.error("Failed to review offer letter:", error);
    return NextResponse.json(
      { error: "Failed to review offer letter" },
      { status: 500 },
    );
  }
}
