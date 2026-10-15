import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  FinancialYearStatus,
  PayrollPeriodStatus,
  PayrollStatus,
  payslipStatus,
} from "@prisma/client";

// ─── Date helpers (UTC to match @db.Date) ─────────────────────────
function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function todayUTC(): Date {
  return toUTCDate(new Date());
}

// ─── Handler ──────────────────────────────────────────────────────
async function handleFinancialYearLookback(req: NextRequest) {
  // ===== CRON SECRET BYPASS =====
  const cronSecret = req.headers.get("x-cron-secret");
  const isCronCall =
    !!cronSecret && cronSecret === process.env.CRON_SECRET;

  if (!isCronCall) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  // ===== END CRON SECRET BYPASS =====

  const report = {
    companiesScanned: 0,
    fysClosed: 0,
    fysWithoutConfig: 0,
    configsDeactivated: 0,
    periodsCompleted: 0,
    periodsClosed: 0,
    periodsUnprocessed: 0,
    fysLockedRepair: 0,
    errors: 0,
  };

  const today = todayUTC();
  console.log(`[FY Lookback] Running for ${today.toISOString().slice(0, 10)}`);

  try {
    // ────────────────────────────────────────────────────────────
    // 0. LOCK REPAIR — CLOSED FYs that were never locked.
    //    Single query. Independent of end_date.
    //    Covers: manually closed FYs, migrations, historical bugs.
    // ────────────────────────────────────────────────────────────
    const lockRepair = await prisma.financial_year.updateMany({
      where: {
        status: FinancialYearStatus.CLOSED,
        lock: false,
      },
      data: { lock: true },
    });

    report.fysLockedRepair = lockRepair.count;

    if (lockRepair.count > 0) {
      console.log(
        `  Lock repair: ${lockRepair.count} CLOSED FY(s) were not locked — locked now.`
      );
    }
    // ────────────────────────────────────────────────────────────
    // 1. Find all PAST FYs that are NOT yet CLOSED.
    //    Includes DRAFT and ACTIVE (self-healing).
    // ────────────────────────────────────────────────────────────
    const pastFYs = await prisma.financial_year.findMany({
      where: {
        end_date: { lt: today },
        status: { not: FinancialYearStatus.CLOSED },
      },
      select: {
        id: true,
        uid: true,
        name: true,
        company_id: true,
        start_date: true,
        end_date: true,
        status: true,
        lock: true,
      },
    });

    if (pastFYs.length === 0) {
      return NextResponse.json(
        {
          success: true,
          message: "No past FYs to reconcile",
          ...report,
        },
        { status: 200 }
      );
    }

    const companies = new Set(pastFYs.map((f) => f.company_id));
    report.companiesScanned = companies.size;

    // ────────────────────────────────────────────────────────────
    // 2. Process each past FY independently in a transaction.
    // ────────────────────────────────────────────────────────────
    for (const fy of pastFYs) {
      try {
        await prisma.$transaction(async (tx) => {
          // 2a. Fetch payroll_configurations for this FY
          const configs = await tx.payroll_configuration.findMany({
            where: { financial_year_id: fy.uid },
            select: { uid: true, status: true },
          });

          // 2b. Deactivate all configs (whatever their current status)
          if (configs.length > 0) {
            const deactivated = await tx.payroll_configuration.updateMany({
              where: {
                financial_year_id: fy.uid,
                status: { not: PayrollStatus.INACTIVE },
              },
              data: { status: PayrollStatus.INACTIVE },
            });
            report.configsDeactivated += deactivated.count;
          } else {
            // No config exists → still close & lock the FY
            report.fysWithoutConfig++;
            console.log(`FY ${fy.name} has no payroll_configuration.`);
          }

          // 2c. Fetch all payroll_periods of this FY with their payrolls
          const periods = await tx.payroll_period.findMany({
            where: { financial_year_id: fy.uid },
            select: {
              id: true,
              uid: true,
              period_name: true,
              status: true,
              payrolls: {
                select: { id: true, status: true },
              },
            },
          });

          // 2d. Recompute each period's status
          for (const period of periods) {
            const payrolls = period.payrolls;

            let newStatus: PayrollPeriodStatus;
            let reason: string;

            if (payrolls.length === 0) {
              // No payrolls generated for this period
              newStatus = PayrollPeriodStatus.UNPROCESSED;
              reason = "NO_PAYROLLS";
              report.periodsUnprocessed++;
            } else if (
              payrolls.every((p) => p.status === payslipStatus.DISBURSED)
            ) {
              newStatus = PayrollPeriodStatus.COMPLETED;
              reason = "ALL_DISBURSED";
              report.periodsCompleted++;
            } else if (
              payrolls.some((p) => p.status === payslipStatus.REJECTED)
            ) {
              newStatus = PayrollPeriodStatus.CLOSED;
              reason = "HAS_REJECTED";
              report.periodsClosed++;
            } else {
              newStatus = PayrollPeriodStatus.UNPROCESSED;
              reason = "MIXED_OR_PENDING";
              report.periodsUnprocessed++;
            }

            // Only update if the status actually changes
            if (period.status !== newStatus) {
              await tx.payroll_period.update({
                where: { id: period.id },
                data: { status: newStatus },
              });
              console.log(
                ` Period "${period.period_name}" → ${newStatus} (${reason})`
              );
            }

            // Audit log per period
            await tx.audit_logs.create({
              data: {
                module: "payroll_period",
                action: "LOOKBACK_STATUS_SET",
                targetId: period.uid,
                description: `Period "${period.period_name}" set to ${newStatus} during FY lookback (${reason}).`,
                oldStatus: period.status,
                newStatus,
              },
            });
          }

          // 2e. Close and lock the financial year
          await tx.financial_year.update({
            where: { id: fy.id },
            data: {
              status: FinancialYearStatus.CLOSED,
              lock: true,
            },
          });

          report.fysClosed++;

          // 2f. Audit log for FY closure
          await tx.audit_logs.create({
            data: {
              module: "financial_year",
              action: "LOOKBACK_CLOSE",
              targetId: fy.uid,
              description: `FY "${fy.name}" auto-closed & locked during lookback. Configs deactivated: ${configs.length}. Periods updated: ${periods.length}.`,
              oldStatus: fy.status,
              newStatus: FinancialYearStatus.CLOSED,
            },
          });

          console.log(
            `  FY ${fy.name} closed & locked (configs: ${configs.length}, periods: ${periods.length})`
          );
        });
      } catch (err) {
        report.errors++;
        console.error(`  Failed to process FY ${fy.name} (${fy.uid}):`, err);
        // Continue with next FY — one failure shouldn't block others
      }
    }

    console.log("[FY Lookback] Summary:", report);

    return NextResponse.json(
      {
        success: report.errors === 0,
        ...report,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Financial year lookback cron error:", error);
    return NextResponse.json(
      { success: false, message: "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleFinancialYearLookback(req);
}
