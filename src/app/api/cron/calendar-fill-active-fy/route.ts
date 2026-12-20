import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { FinancialYearStatus } from "@prisma/client";

// ─── Date helpers ─────────────────────────────────────────────
function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
}

const WEEKDAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday",
  "Thursday", "Friday", "Saturday",
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ISO 8601 week number
function getWeekOfYear(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}

// ─── Handler ──────────────────────────────────────────────────
async function handleCalendarFill(req: NextRequest) {
  // ===== CRON SECRET BYPASS =====
  const cronSecret = req.headers.get("x-cron-secret");
  const isCronCall = !!cronSecret && cronSecret === process.env.CRON_SECRET;
  if (!isCronCall) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  // ===== END CRON SECRET BYPASS =====

  const report = {
    fysScanned: 0,
    fysSkipped: 0,
    fysFilled: 0,
    monthsCreated: 0,
    datesCreated: 0,
    calendarRowsCreated: 0,
    attendanceLinked: 0,
    errors: 0,
  };

  console.log("[Calendar Fill] Starting");

  try {
    // ────────────────────────────────────────────────────────
    // 1. Fetch all ACTIVE financial years
    // ────────────────────────────────────────────────────────
    const activeFYs = await prisma.financial_year.findMany({
      where: { status: FinancialYearStatus.ACTIVE },
      select: {
        id: true,
        uid: true,
        name: true,
        company_id: true,
        start_date: true,
        end_date: true,
      },
    });

    report.fysScanned = activeFYs.length;

    if (activeFYs.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No active FYs found",
        ...report,
      });
    }

    // ────────────────────────────────────────────────────────
    // 2. Process each ACTIVE FY
    // ────────────────────────────────────────────────────────
    for (const fy of activeFYs) {
      try {
        const fyStart = toUTCDate(fy.start_date);
        const fyEnd = toUTCDate(fy.end_date);
        const fyEndExclusive = addDays(fyEnd, 1);

        // 2a. Skip if calendar fact rows already exist for this FY
        const existingCount = await prisma.calendar.count({
          where: { financial_year_id: fy.uid },
        });

        if (existingCount > 0) {
          report.fysSkipped++;
          console.log(`  ⏭️  FY ${fy.name} already filled (${existingCount} rows).`);
          continue;
        }

        // 2b. Fetch events in this FY range
        const events = await prisma.calendar_events.findMany({
          where: { event_date: { gte: fyStart, lt: fyEndExclusive } },
          select: { id: true, event_date: true, event_type: true },
        });

        const eventsByDate = new Map<string, { id: number; type: string }>();
        for (const ev of events) {
          const key = toUTCDate(ev.event_date).toISOString().slice(0, 10);
          eventsByDate.set(key, {
            id: ev.id,
            type: (ev.event_type ?? "").trim().toLowerCase(),
          });
        }

        // 2c. Build the list of dates in this FY
        const dates: Date[] = [];
        const cursor = new Date(fyStart);
        while (cursor <= fyEnd) {
          dates.push(toUTCDate(cursor));
          cursor.setUTCDate(cursor.getUTCDate() + 1);
        }

        // 2d. Ensure calendar_month rows exist
        const uniqueMonths = new Set<string>();
        for (const d of dates) {
          uniqueMonths.add(`${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`);
        }

        const monthIdMap = new Map<string, number>();
        for (const key of uniqueMonths) {
          const [y, m] = key.split("-").map(Number);
          const quarter = Math.floor((m - 1) / 3) + 1;

          const monthRow = await prisma.calendar_month.upsert({
            where: { month_quarter: { month: m, quarter } },
            update: {},
            create: {
              month: m,
              quarter,
            },
          });
          monthIdMap.set(key, monthRow.id);
        }
        report.monthsCreated += monthIdMap.size;

        // 2e. Ensure calendar_date rows exist
        const dateIdMap = new Map<string, number>();
        for (const d of dates) {
          const key = d.toISOString().slice(0, 10);
          const monthKey = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
          const monthId = monthIdMap.get(monthKey)!;

          const dateRow = await prisma.calendar_date.upsert({
            where: { date: d },
            update: {},
            create: {
              date: d,
              day: d.getUTCDate(),
              weekday: d.getUTCDay(),
              weekday_name: WEEKDAY_NAMES[d.getUTCDay()],
              week_of_year: getWeekOfYear(d),
              is_weekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
              calendar_month_id: monthId,
            },
          });
          dateIdMap.set(key, dateRow.id);
        }
        report.datesCreated += dateIdMap.size;

        // 2f. Build calendar fact rows
        const calendarRows = dates.map((d) => {
          const key = d.toISOString().slice(0, 10);
          const ev = eventsByDate.get(key);
          return {
            company_id: fy.company_id,
            calendar_date_id: dateIdMap.get(key)!,
            year: d.getUTCFullYear(),
            financial_year_id: fy.uid,
            event_id: ev?.id ?? null,
          };
        });

        // 2g. Bulk insert in chunks
        const CHUNK = 500;
        for (let i = 0; i < calendarRows.length; i += CHUNK) {
          const result = await prisma.calendar.createMany({
            data: calendarRows.slice(i, i + CHUNK),
            skipDuplicates: true,
          });
          report.calendarRowsCreated += result.count;
        }

        // 2h. Link existing attendance rows to the calendar
        const linked = await prisma.$executeRaw`
          UPDATE attendance a
          JOIN calendar_date cd ON DATE(a.date) = cd.date
          JOIN calendar c
            ON c.calendar_date_id = cd.id
           AND c.financial_year_id = ${fy.uid}    
           AND c.company_id = ${fy.company_id}    
          SET a.calendar_id = c.id
          WHERE a.calendar_id IS NULL
            AND a.date >= ${fyStart}              
            AND a.date < ${fyEndExclusive}        
        `;
        report.attendanceLinked += Number(linked);

        // 2i. Audit log
        await prisma.audit_logs.create({
          data: {
            module: "calendar",
            action: "FILL_FOR_FY",
            targetId: fy.uid,
            description: `Calendar generated for FY "${fy.name}" — ${calendarRows.length} days, ${linked} attendance rows linked.`,
          },
        });

        report.fysFilled++;
        console.log(
          `  ✅ FY ${fy.name}: ${calendarRows.length} calendar rows, ${linked} attendance linked.`
        );
      } catch (err) {
        report.errors++;
        console.error(`   Failed for FY ${fy.name} (${fy.uid}):`, err);
      }
    }

    console.log("[Calendar Fill] Summary:", report);

    return NextResponse.json(
      { success: report.errors === 0, ...report },
      { status: 200 }
    );
  } catch (error) {
    console.error("Calendar fill cron error:", error);
    return NextResponse.json(
      { success: false, message: "Internal Server Error" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleCalendarFill(req);
}