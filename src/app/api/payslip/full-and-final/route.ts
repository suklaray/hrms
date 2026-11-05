import { Prisma } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { calculateFullAndFinalSettlement, FullAndFinalCalculationError } from "@/lib/fullAndFinalSettlement";
import {
  isFullAndFinalCalculation,
  renderFullAndFinalDocument,
} from "@/lib/fullAndFinalDocument";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";
import { isSuperAdmin } from "@/rbac/service";
import { NextRequest, NextResponse } from "next/server";

const viewPermissions = [
  PERMISSION_KEYS.GENERATE_FNF_SETTLEMENT,
  PERMISSION_KEYS.PAYSLIP_INITIATE,
  PERMISSION_KEYS.PAYSLIP_DISBURSED,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function actorId(
  user:
    | { empid?: string; id?: number | string; email?: string }
    | undefined
): string {
  return user?.empid || user?.email || (user?.id ? String(user.id) : "system");
}

function stringArray(value: Prisma.JsonValue): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function jsonObject(value: Prisma.JsonValue): Prisma.JsonObject {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value;
  }
  throw new Error("Stored settlement details are invalid.");
}

function numberValue(value: Prisma.JsonValue | undefined): number {
  return typeof value === "number" ? value : Number(value || 0);
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, viewPermissions);
  if ("error" in auth) return auth.error;

  const empid = new URL(req.url).searchParams.get("empid")?.trim();
  if (!empid) {
    return NextResponse.json(
      { error: "Employee ID is required." },
      { status: 400 }
    );
  }

  try {
    const settlement = await prisma.fnf_settlement.findUnique({
      where: { empid },
      include: { employee: { select: { name: true, email: true } } },
    });

    if (settlement) {
      return NextResponse.json({
        settlement: {
          uid: settlement.uid,
          empid: settlement.empid,
          status: settlement.status,
          data: settlement.settlement_data,
          documentHtml: settlement.document_html,
          rejectionNote: settlement.rejection_note,
          generatedBy: settlement.generated_by,
          generatedAt: settlement.generated_at,
          initiatedBy: settlement.initiated_by,
          initiatedAt: settlement.initiated_at,
          disbursedBy: settlement.disbursed_by,
          disbursedAt: settlement.disbursed_at,
          rejectedBy: settlement.rejected_by,
          rejectedAt: settlement.rejected_at,
        },
      });
    }

    const preview = await calculateFullAndFinalSettlement(empid);
    return NextResponse.json({ preview });
  } catch (error) {
    if (error instanceof FullAndFinalCalculationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Failed to load full and final settlement:", error);
    return NextResponse.json(
      { error: "Failed to load the full and final settlement." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req, [
    PERMISSION_KEYS.GENERATE_FNF_SETTLEMENT,
    PERMISSION_KEYS.PAYSLIP_INITIATE,
  ]);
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
  if (!empid) {
    return NextResponse.json(
      { error: "Employee ID is required." },
      { status: 400 }
    );
  }

  let existing: {
    id: number;
    uid: string;
    status: string;
    initiated_by: string | null;
  } | null;
  try {
    existing = await prisma.fnf_settlement.findUnique({
      where: { empid },
      select: { id: true, uid: true, status: true, initiated_by: true },
    });
  } catch (error) {
    console.error("Failed to load existing full and final settlement:", error);
    return NextResponse.json(
      { error: "Failed to load the existing full and final settlement." },
      { status: 500 }
    );
  }
  const canGenerateSettlement =
    isSuperAdmin(auth.user) ||
    !!auth.permissions?.has(PERMISSION_KEYS.GENERATE_FNF_SETTLEMENT);
  const isOriginalInitiator =
    existing?.status === "REJECTED" &&
    existing.initiated_by === actorId(auth.user);
  if (!canGenerateSettlement && !isOriginalInitiator) {
    return NextResponse.json(
      { error: "Only the settlement initiator can correct a rejected settlement." },
      { status: 403 }
    );
  }

  let overtimeRateOverride: number | undefined;
  if (body.overtimeRatePerHour !== undefined) {
    overtimeRateOverride = Number(body.overtimeRatePerHour);
    if (
      !Number.isFinite(overtimeRateOverride) ||
      overtimeRateOverride < 0 ||
      overtimeRateOverride > 1_000_000
    ) {
      return NextResponse.json(
        { error: "Overtime hourly rate must be a valid non-negative amount." },
        { status: 400 }
      );
    }
  }

  let leaveCashoutPercentage = 100;
  if (body.leaveCashoutPercentage !== undefined) {
    leaveCashoutPercentage = Number(body.leaveCashoutPercentage);
    if (
      !Number.isFinite(leaveCashoutPercentage) ||
      leaveCashoutPercentage < 0 ||
      leaveCashoutPercentage > 100
    ) {
      return NextResponse.json(
        { error: "Leave cash-out percentage must be between 0 and 100." },
        { status: 400 }
      );
    }
  }

  try {
    const calculation = await calculateFullAndFinalSettlement(
      empid,
      overtimeRateOverride,
      leaveCashoutPercentage
    );
    if (calculation.calculation.hasUnpricedOvertime) {
      return NextResponse.json(
        {
          error:
            "Overtime hours were recorded, but no hourly rate is available. Enter an overtime rate before generating the settlement.",
        },
        { status: 400 }
      );
    }

    const settlementData = JSON.parse(
      JSON.stringify(calculation)
    ) as Prisma.InputJsonValue;
    const includedPayrollUids = calculation.includedPayrollUids;
    const generatedBy = actorId(auth.user);
    if (existing && !["GENERATED", "REJECTED"].includes(existing.status)) {
      return NextResponse.json(
        {
          error: `This settlement is ${existing.status.toLowerCase()} and cannot be regenerated.`,
        },
        { status: 409 }
      );
    }

    const data = {
      company_id: calculation.companyId,
      status: "GENERATED" as const,
      exit_date: new Date(calculation.employee.exitDate),
      salary_payable: calculation.calculation.salaryPayable,
      past_salary_arrears: calculation.calculation.pastSalaryArrears,
      overtime_hours: calculation.calculation.overtimeHours,
      overtime_rate_perhour: calculation.calculation.overtimeRatePerHour,
      overtime_amount: calculation.calculation.overtimeAmount,
      gross_amount: calculation.calculation.grossEarnings,
      total_deduction: calculation.calculation.deductions,
      net_amount: calculation.calculation.netAmountPayable,
      settlement_data: settlementData,
      document_html: null,
      included_payroll_uids: includedPayrollUids as Prisma.InputJsonValue,
      rejection_note: null,
      generated_by: generatedBy,
      generated_at: new Date(),
      initiated_by: null,
      initiated_at: null,
      disbursed_by: null,
      disbursed_at: null,
      rejected_by: null,
      rejected_at: null,
    };

    let saved;
    if (existing) {
      const updated = await prisma.fnf_settlement.updateMany({
        where: {
          id: existing.id,
          status: { in: ["GENERATED", "REJECTED"] },
        },
        data,
      });
      if (updated.count !== 1) {
        return NextResponse.json(
          { error: "The settlement changed while being regenerated. Reload and try again." },
          { status: 409 }
        );
      }
      saved = await prisma.fnf_settlement.findUniqueOrThrow({
        where: { id: existing.id },
      });
    } else {
      saved = await prisma.fnf_settlement.create({
        data: {
          ...data,
          empid,
        },
      });
    }

    return NextResponse.json(
      {
        success: true,
        message: "Full and final settlement generated.",
        settlement: {
          uid: saved.uid,
          empid: saved.empid,
          status: saved.status,
          data: saved.settlement_data,
          documentHtml: saved.document_html,
          rejectionNote: saved.rejection_note,
          generatedBy: saved.generated_by,
          generatedAt: saved.generated_at,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof FullAndFinalCalculationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "A settlement was generated concurrently. Reload to review it." },
        { status: 409 }
      );
    }
    console.error("Failed to generate full and final settlement:", error);
    return NextResponse.json(
      { error: "Failed to generate the full and final settlement." },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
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

  const uid = typeof body.uid === "string" ? body.uid.trim() : "";
  const status = body.status;
  if (!uid || !["INITIATED", "DISBURSED", "REJECTED"].includes(String(status))) {
    return NextResponse.json(
      { error: "Settlement UID and a supported status are required." },
      { status: 400 }
    );
  }

  const permission =
    status === "INITIATED"
      ? PERMISSION_KEYS.PAYSLIP_INITIATE
      : PERMISSION_KEYS.PAYSLIP_DISBURSED;
  const auth = await checkAuth(req, permission);
  if ("error" in auth) return auth.error;

  const settlement = await prisma.fnf_settlement.findUnique({
    where: { uid },
  });
  if (!settlement) {
    return NextResponse.json(
      { error: "Full and final settlement was not found." },
      { status: 404 }
    );
  }

  if (status === "INITIATED") {
    if (settlement.status !== "GENERATED") {
      return NextResponse.json(
        { error: `Only a generated settlement can be initiated; current status is ${settlement.status}.` },
        { status: 409 }
      );
    }

    const updated = await prisma.fnf_settlement.updateMany({
      where: { uid, status: "GENERATED" },
      data: {
        status: "INITIATED",
        initiated_by: actorId(auth.user),
        initiated_at: new Date(),
        rejection_note: null,
      },
    });
    if (updated.count !== 1) {
      return NextResponse.json(
        { error: "The settlement changed before it could be initiated. Reload and try again." },
        { status: 409 }
      );
    }
  } else if (status === "REJECTED") {
    const note =
      typeof body.rejectionNote === "string" ? body.rejectionNote.trim() : "";
    if (!note || note.length > 2000) {
      return NextResponse.json(
        { error: "A rejection note of 1–2000 characters is required." },
        { status: 400 }
      );
    }
    if (settlement.status !== "INITIATED") {
      return NextResponse.json(
        { error: "Only an initiated settlement can be rejected." },
        { status: 409 }
      );
    }

    const updated = await prisma.fnf_settlement.updateMany({
      where: { uid, status: "INITIATED" },
      data: {
        status: "REJECTED",
        rejection_note: note,
        rejected_by: actorId(auth.user),
        rejected_at: new Date(),
      },
    });
    if (updated.count !== 1) {
      return NextResponse.json(
        { error: "The settlement changed before it could be rejected. Reload and try again." },
        { status: 409 }
      );
    }
  } else {
    if (settlement.status !== "INITIATED") {
      return NextResponse.json(
        { error: "Only an initiated settlement can be disbursed." },
        { status: 409 }
      );
    }

    const payrollUids = stringArray(settlement.included_payroll_uids);
    const settlementSnapshot = jsonObject(settlement.settlement_data);
    if (!isFullAndFinalCalculation(settlementSnapshot)) {
      return NextResponse.json(
        { error: "The saved settlement data is incomplete. Regenerate it before disbursement." },
        { status: 409 }
      );
    }
    const calculation = jsonObject(settlementSnapshot.calculation);
    const exitMonthPayrollUids = stringArray(
      (settlementSnapshot.exitMonthPayrollUids as Prisma.JsonValue | undefined) ??
        []
    );
    const timestamp = new Date();
    const documentHtml = renderFullAndFinalDocument(
      settlementSnapshot,
      settlement.generated_at.toISOString().slice(0, 10),
      actorId(auth.user)
    );
    const payrollStatusesToDisburse: Prisma.EnumpayslipStatusFilter["in"] = [
      "PENDING",
      "DRAFT",
      "GENERATED",
      "INITIATED",
      "REJECTED",
    ];

    try {
      await prisma.$transaction(async (tx) => {
        const unpaidPayrolls = payrollUids.length
          ? await tx.payroll.findMany({
              where: {
                uid: { in: payrollUids },
                status: { in: payrollStatusesToDisburse },
                OR: [
                  { callback_status: null },
                  { callback_status: { notIn: ["REQUESTED", "APPROVED"] } },
                ],
              },
              select: { uid: true },
            })
          : [];

        if (unpaidPayrolls.length !== payrollUids.length) {
          throw new Error(
            "One or more included payroll records were paid or changed after this settlement was generated. Reject and regenerate the settlement."
          );
        }

        if (payrollUids.length > 0) {
          const updatedPayrolls = await tx.payroll.updateMany({
            where: {
              uid: { in: payrollUids },
              status: { in: payrollStatusesToDisburse },
              OR: [
                { callback_status: null },
                { callback_status: { notIn: ["REQUESTED", "APPROVED"] } },
              ],
            },
            data: {
              status: "DISBURSED",
              salary_payment_date: timestamp,
              generated_at: timestamp,
              rejection_note: null,
            },
          });
          if (updatedPayrolls.count !== payrollUids.length) {
            throw new Error(
              "included payroll records changed during disbursement. Reload and review the settlement."
            );
          }
        }

        if (exitMonthPayrollUids.length > 0) {
          const amount = roundMoney(
            numberValue(calculation.salaryPayable as Prisma.JsonValue | undefined) +
              numberValue(calculation.overtimeAmount as Prisma.JsonValue | undefined)
          );
          await tx.payroll.updateMany({
            where: {
              uid: { in: exitMonthPayrollUids },
              status: "DISBURSED",
            },
            data: {
              total_working_days: numberValue(
                calculation.totalWorkingDays as Prisma.JsonValue | undefined
              ),
              days_worked: Math.round(
                numberValue(
                  calculation.daysWorked as Prisma.JsonValue | undefined
                )
              ),
              days_absent: Math.round(
                numberValue(
                  calculation.daysAbsent as Prisma.JsonValue | undefined
                )
              ),
              overtime_hours: Math.round(
                numberValue(
                  calculation.overtimeHours as Prisma.JsonValue | undefined
                )
              ),
              overtime_rate_perhour: numberValue(
                calculation.overtimeRatePerHour as Prisma.JsonValue | undefined
              ),
              bonus_amount: 0,
              total_payable_amount: amount,
            },
          });
        }

        const updatedSettlement = await tx.fnf_settlement.updateMany({
          where: { uid, status: "INITIATED" },
          data: {
            status: "DISBURSED",
            disbursed_by: actorId(auth.user),
            disbursed_at: timestamp,
            document_html: documentHtml,
            rejection_note: null,
          },
        });
        if (updatedSettlement.count !== 1) {
          throw new Error(
            "The settlement changed before it could be disbursed. Reload and try again."
          );
        }
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes("included payroll") ||
          error.message.includes("One or more included") ||
          error.message.includes("The settlement changed"))
      ) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      throw error;
    }
  }

  const updatedSettlement = await prisma.fnf_settlement.findUniqueOrThrow({
    where: { uid },
  });
  return NextResponse.json({
    success: true,
    message: `Full and final settlement ${String(status).toLowerCase()} successfully.`,
    settlement: {
      uid: updatedSettlement.uid,
      empid: updatedSettlement.empid,
      status: updatedSettlement.status,
      data: updatedSettlement.settlement_data,
      documentHtml: updatedSettlement.document_html,
      rejectionNote: updatedSettlement.rejection_note,
      generatedBy: updatedSettlement.generated_by,
      generatedAt: updatedSettlement.generated_at,
      initiatedBy: updatedSettlement.initiated_by,
      initiatedAt: updatedSettlement.initiated_at,
      disbursedBy: updatedSettlement.disbursed_by,
      disbursedAt: updatedSettlement.disbursed_at,
      rejectedBy: updatedSettlement.rejected_by,
      rejectedAt: updatedSettlement.rejected_at,
    },
  });
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
