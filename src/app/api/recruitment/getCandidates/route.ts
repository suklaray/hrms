import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";
import { isSuperAdmin, resolveUserRole } from "@/rbac/service";
import { canVerifyRecruitmentCandidate } from "@/lib/recruitmentVerificationAccess";
import { isRoleAncestor } from "@/lib/employeeExitAccess";

export async function GET(req: NextRequest) {
  const { error, user, permissions } = await checkAuth(req, [
    PERMISSIONS.RECRUITMENT.VIEW,
    PERMISSIONS.RECRUITMENT.APPROVE_OFFER_LETTER,
  ]);
  if (error) return error;

  try {
    const candidates = await prisma.candidates.findMany({
      orderBy: {
        id: "desc",
      },
      include: {
        verified_by_user: {
          select: { name: true },
        },
        parsed_resume: {
          select: {
            job_description: {
              select: { hiring_manager_id: true },
            },
          },
        },
      },
    });

    const hiringManagerIds = [
      ...new Set(
        candidates
          .map((candidate) => candidate.parsed_resume?.job_description?.hiring_manager_id)
          .filter((empid): empid is string => Boolean(empid))
      ),
    ];
    const offerLetterSubmitterIds = [
      ...new Set(
        candidates
          .map((candidate) => candidate.offer_letter_submitted_by)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const numericOfferLetterSubmitterIds = offerLetterSubmitterIds
      .map(Number)
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    const [hiringManagers, offerLetterSubmitters, roles, currentRole] = await Promise.all([
      prisma.users.findMany({
        where: { empid: { in: hiringManagerIds } },
        select: { empid: true, roleId: true },
      }),
      offerLetterSubmitterIds.length
        ? prisma.users.findMany({
            where: {
              OR: [
                { empid: { in: offerLetterSubmitterIds } },
                { id: { in: numericOfferLetterSubmitterIds } },
              ],
            },
            select: { id: true, empid: true, roleId: true },
          })
        : Promise.resolve([]),
      prisma.role.findMany({ select: { id: true, parentId: true } }),
      resolveUserRole(user),
    ]);
    const hiringManagerRoleIds = new Map(
      hiringManagers.map((manager) => [manager.empid, manager.roleId])
    );
    const offerLetterSubmitterRoleIds = new Map(
      offerLetterSubmitters.flatMap((submitter) => [
        [submitter.empid, submitter.roleId] as const,
        [String(submitter.id), submitter.roleId] as const,
      ])
    );
    const canViewRecruitment =
      permissions?.has(PERMISSIONS.RECRUITMENT.VIEW) ?? false;
    const canReviewOfferLetters =
      permissions?.has(PERMISSIONS.RECRUITMENT.APPROVE_OFFER_LETTER) ?? false;

    // Check if each candidate is already an employee
    const candidatesWithEmployeeStatus = await Promise.all(
      candidates.map(async (candidate) => {
        const existingEmployee = await prisma.users.findUnique({
          where: { email: candidate.email },
          select: { empid: true },
        });
        const { parsed_resume, ...candidateData } = candidate;

        return {
          ...candidateData,
          isEmployee: !!existingEmployee,
          canReviewOfferLetter:
            candidate.offer_letter_status === "PENDING" &&
            canReviewOfferLetters &&
            candidate.offer_letter_submitted_by !== user?.empid &&
            isRoleAncestor(
              currentRole?.roleId,
              offerLetterSubmitterRoleIds.get(candidate.offer_letter_submitted_by ?? "") ?? null,
              roles
            ),
          canVerifyCandidate: canVerifyRecruitmentCandidate(
            user?.empid,
            currentRole?.roleId,
            parsed_resume?.job_description?.hiring_manager_id,
            hiringManagerRoleIds.get(parsed_resume?.job_description?.hiring_manager_id || "") ?? null,
            roles,
            isSuperAdmin(user) ||
              (permissions?.has(PERMISSIONS.RECRUITMENT.VERIFY_CANDIDATE) ?? false),
            isSuperAdmin(user)
          ),
        };
      })
    );

    return NextResponse.json(
      canViewRecruitment
        ? candidatesWithEmployeeStatus
        : candidatesWithEmployeeStatus.filter((candidate) => candidate.canReviewOfferLetter),
      { status: 200 }
    );
  } catch (error) {
    console.error("Error fetching candidates:", error);
    return NextResponse.json({ message: "Server Error" }, { status: 500 });
  }
}
