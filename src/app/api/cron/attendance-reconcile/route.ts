import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  attendance_attendance_status,
  Status,
  FinancialYearStatus,
  PayrollStatus,
} from "@prisma/client";

// ─── Date helpers ─────────────────────────────────────────────
function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
}

function todayIST(): Date {
  const now = new Date();
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30
  const istTime = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(istTime.getUTCFullYear(), istTime.getUTCMonth(), istTime.getUTCDate())
  );
}
// ─── Config loader ────────────────────────────────────────────
interface AttendanceConfig {
  halfDayHours: number; // from attendance_cut_off
  fullDayHours: number; // from overtime_cut_off (kept for reference)
}

async function loadConfigForDay(
  companyId: string,
  targetDate: Date
): Promise<AttendanceConfig | null> {
  const fy = await prisma.financial_year.findFirst({
    where: {
      company_id: companyId,
      status: FinancialYearStatus.ACTIVE,
      start_date: { lte: targetDate },
      end_date: { gte: targetDate },
    },
    select: { uid: true },
  });

  if (!fy) return null;

  const config = await prisma.payroll_configuration.findFirst({
    where: {
      company_id: companyId,
      financial_year_id: fy.uid,
      status: PayrollStatus.ACTIVE,
    },
    select: {
      attendance_cut_off: true,
      overtime_cut_off: true,
    },
  });

  if (!config) return null;

  const halfDayHours = Number(config.attendance_cut_off);
  const fullDayHours =
    config.overtime_cut_off !== null
      ? Number(config.overtime_cut_off)
      : halfDayHours;

  return { halfDayHours, fullDayHours };
}

// ─── Handler ──────────────────────────────────────────────────
async function handleAttendanceDaily(req: NextRequest) {
  // ===== CRON SECRET BYPASS =====
  const cronSecret = req.headers.get("x-cron-secret");
  const isCronCall = !!cronSecret && cronSecret === process.env.CRON_SECRET;
  if (!isCronCall) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  // ===== END CRON SECRET BYPASS =====

  const url = new URL(req.url);
  const dayParam = url.searchParams.get("date");
  const reconcileDate = dayParam
  ? toUTCDate(new Date(`${dayParam}T00:00:00Z`))
  : todayIST();

  const today = toUTCDate(new Date());

  const report = {
    sync: {
      eventsScanned: 0,
      eventIdsUpdated: 0,
      eventsCleared: 0,
      errors: 0,
    },
    link: {
      activeFYFound: false,
      activeFY: null as string | null,
      attendanceLinked: 0,
      errors: 0,
    },
    reconcile: {
      date: reconcileDate.toISOString().slice(0, 10),
      absentRowsScanned: 0,
      markedPresentByHours: 0,
      stayedAbsent: 0,
      configMissing: 0,
      errors: 0,
    },
    errors: 0,
  };

  console.log(`[Attendance Daily] Reconcile date: ${report.reconcile.date}`);

  // ════════════════════════════════════════════════════════════
  // PHASE 1 — Sync events to calendar (past + future)
  // ════════════════════════════════════════════════════════════
  try {
    const events = await prisma.calendar_events.findMany({
      select: { id: true, event_date: true },
    });
    report.sync.eventsScanned = events.length;

    // 1a. Set event_id on calendar rows where it differs
    for (const ev of events) {
      const day = toUTCDate(ev.event_date);
      const result = await prisma.calendar.updateMany({
        where: {
          calendar_date: { date: day },
          NOT: { event_id: ev.id },
        },
        data: { event_id: ev.id },
      });
      report.sync.eventIdsUpdated += result.count;
    }

    // 1b. Clear event_id ONLY for today and future dates where the event was deleted.
    //     Past dates keep their historical event link.
    const eventIds = events.map((e) => e.id);
    const cleared = await prisma.calendar.updateMany({
      where: {
        event_id: { not: null, notIn: eventIds },
        calendar_date: { date: { gte: today } },
      },
      data: { event_id: null },
    });
    report.sync.eventsCleared = cleared.count;

    console.log("[Phase 1] Sync summary:", report.sync);
  } catch (err) {
    report.sync.errors++;
    report.errors++;
    console.error("[Phase 1] Sync failed:", err);
  }

  // ════════════════════════════════════════════════════════════
  // PHASE 2 — Link attendance → calendar (ACTIVE FY ONLY)
  // ════════════════════════════════════════════════════════════
  try {
    const activeFY = await prisma.financial_year.findFirst({
      where: { status: FinancialYearStatus.ACTIVE },
      select: {
        uid: true,
        name: true,
        company_id: true,
        start_date: true,
        end_date: true,
      },
    });

    if (!activeFY) {
      console.log("[Phase 2] No active FY — skipping attendance link");
    } else {
      report.link.activeFYFound = true;
      report.link.activeFY = activeFY.name;

      const fyStart = toUTCDate(activeFY.start_date);
      const fyEndExclusive = addDays(toUTCDate(activeFY.end_date), 1);

      const linked = await prisma.$executeRaw`
        UPDATE attendance a
        JOIN calendar_date cd ON DATE(a.date) = cd.date
        JOIN calendar c
          ON c.calendar_date_id = cd.id
         AND c.financial_year_id = ${activeFY.uid}
         AND c.company_id = ${activeFY.company_id}
        SET a.calendar_id = c.id
        WHERE a.calendar_id IS NULL
          AND a.date >= ${fyStart}
          AND a.date < ${fyEndExclusive}
      `;
      report.link.attendanceLinked = Number(linked);
      console.log("[Phase 2] Link summary:", report.link);
    }
  } catch (err) {
    report.link.errors++;
    report.errors++;
    console.error("[Phase 2] Link failed:", err);
  }

  // ════════════════════════════════════════════════════════════
  // PHASE 3 — Reconcile yesterday's Absent rows (hours only)
  //          Holiday determination is deferred to read time.
  // ════════════════════════════════════════════════════════════
  const dayStart = reconcileDate;
  const dayEnd = addDays(reconcileDate, 1);

  try {
    const rows = await prisma.attendance.findMany({
      where: {
        date: { gte: dayStart, lt: dayEnd },
        attendance_status: attendance_attendance_status.Absent,
      },
      select: {
        id: true,
        empid: true,
        check_in: true,
        check_out: true,
        calendar_id: true,
        user: { select: { company_id: true } },
      },
    });

    report.reconcile.absentRowsScanned = rows.length;

    if (rows.length > 0) {
      // Fetch the calendar row for the day (to link calendar_id when missing)
      const calendarRow = await prisma.calendar.findFirst({
        where: { calendar_date: { date: reconcileDate } },
        select: { id: true },
      });

      const configCache = new Map<string, AttendanceConfig | null>();

      for (const row of rows) {
        try {
          const companyId = row.user?.company_id;

          if (!companyId) {
            report.reconcile.configMissing++;
            await prisma.attendance.update({
              where: { id: row.id },
              data: {
                status: Status.PROCESSED,
                calendar_id: row.calendar_id ?? calendarRow?.id ?? null,
              },
            });
            continue;
          }

          let config = configCache.get(companyId);
          if (config === undefined) {
            config = await loadConfigForDay(companyId, reconcileDate);
            configCache.set(companyId, config);
          }

          if (!config) {
            report.reconcile.configMissing++;
            await prisma.attendance.update({
              where: { id: row.id },
              data: {
                status: Status.PROCESSED,
                calendar_id: row.calendar_id ?? calendarRow?.id ?? null,
              },
            });
            continue;
          }

          // Hours check — threshold is attendance_cut_off (half-day margin)
          if (row.check_in && row.check_out) {
            const hours =
              (row.check_out.getTime() - row.check_in.getTime()) /
              (1000 * 60 * 60);

            if (hours >= config.halfDayHours) {
              await prisma.attendance.update({
                where: { id: row.id },
                data: {
                  attendance_status: attendance_attendance_status.Present,
                  status: Status.PROCESSED,
                  calendar_id: row.calendar_id ?? calendarRow?.id ?? null,
                },
              });
              report.reconcile.markedPresentByHours++;
              continue;
            }
          }

          // Stays Absent — holiday determination deferred to read time
          await prisma.attendance.update({
            where: { id: row.id },
            data: {
              status: Status.PROCESSED,
              calendar_id: row.calendar_id ?? calendarRow?.id ?? null,
            },
          });
          report.reconcile.stayedAbsent++;
        } catch (err) {
          report.reconcile.errors++;
          report.errors++;
          console.error(`  ❌ Failed for attendance id=${row.id}:`, err);
        }
      }
    }

    console.log("[Phase 3] Reconcile summary:", report.reconcile);
  } catch (err) {
    report.reconcile.errors++;
    report.errors++;
    console.error("[Phase 3] Reconcile failed:", err);
  }

  // ════════════════════════════════════════════════════════════
  // Audit log
  // ════════════════════════════════════════════════════════════
  try {
    await prisma.audit_logs.create({
      data: {
        module: "attendance",
        action: "DAILY_RUN",
        targetId: reconcileDate.toISOString().slice(0, 10),
        description: `Sync: ${report.sync.eventIdsUpdated} updated, ${report.sync.eventsCleared} cleared. Link: ${report.link.attendanceLinked} linked (FY ${report.link.activeFY ?? "none"}). Reconcile: ${report.reconcile.markedPresentByHours} by hours, ${report.reconcile.stayedAbsent} stayed absent.`,
      },
    });
  } catch (err) {
    console.error("Audit log failed:", err);
  }

  console.log("[Attendance Daily] Summary:", report);

  return NextResponse.json(
    { success: report.errors === 0, ...report },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  return handleAttendanceDaily(req);
}