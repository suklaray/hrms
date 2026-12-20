import { NextRequest, NextResponse } from "next/server";
import { format } from "date-fns";
import jwt from "jsonwebtoken";
import prisma from "@/lib/prisma";
import cookie from "cookie";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

type DayRow = {
  date: string;
  isoDate: string;
  day_type: "Weekend" | "Weekday";
  is_weekend: boolean;
  attendance_status:
  | "Present"
  | "Absent"
  | "AutoCheckout"
  | "Holiday"
  | "Weekend";
  check_in: Date | null;
  last_check_in: Date | null;
  check_out: Date | null;
  total_hours: string;
  login_status: "Logged In" | "Logged Out" | "Not Logged In";
  event: {
    id: number;
    title: string;
    description: string | null;
    event_type: string;
    applies: boolean;
  } | null;
  regularization: any | null;
};

// ─── Date Helpers ─────────────────────────────────────────────

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toUTCDate(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  );
}

function addDays(d: Date, n: number): Date {
  const result = new Date(d);
  result.setUTCDate(result.getUTCDate() + n);
  return result;
}

function todayIST(): Date {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  return toUTCDate(istNow);
}

function istDateKey(d: Date): string {
  const istDate = new Date(d.getTime() + IST_OFFSET_MS);
  return istDate.toISOString().split("T")[0];
}

function isValidCheckout(dt: unknown): boolean {
  if (!dt) return false;

  const d = new Date(dt as string | number | Date);

  return !Number.isNaN(d.getTime()) && d.getFullYear() > 1971;
}

function formatHours(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));

  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  return `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

function getLoginStatus(
  sessions: Array<{ check_in: Date | null; check_out: Date | null }>
): "Logged In" | "Logged Out" | "Not Logged In" {
  if (sessions.length === 0) {
    return "Not Logged In";
  }

  const hasCheckIn = sessions.some((s) => s.check_in !== null);

  if (!hasCheckIn) {
    return "Not Logged In";
  }

  const allCheckedOut = sessions
    .filter((s) => s.check_in !== null)
    .every((s) => isValidCheckout(s.check_out));

  return allCheckedOut ? "Logged Out" : "Logged In";
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ empid: string }> }
) {
  // ─── Route parameters ───────────────────────────────────────

  const params = await context.params;
  const empid = params?.empid;

  const searchParams = req.nextUrl.searchParams;
  const monthParam = searchParams.get("month");
  const yearParam = searchParams.get("year");

  if (!empid) {
    return NextResponse.json(
      { error: "empid is required" },
      { status: 400 }
    );
  }

  // ─── Authentication ─────────────────────────────────────────

  const cookies = cookie.parse(req.headers.get("cookie") || "");
  const token = cookies.token || req.cookies.get("token")?.value;

  if (!token) {
    return NextResponse.json(
      { message: "Unauthorized" },
      { status: 401 }
    );
  }

  let decoded: any;
  try {
    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured");
    }

    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return NextResponse.json(
      { message: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const hasAccess = await checkPermission(
      decoded,
      PERMISSION_KEYS.ATTENDANCE_VIEW
    );

    if (!hasAccess) {
      return NextResponse.json(
        { message: "Forbidden" },
        { status: 403 }
      );
    }

    const canReviewRegularization = await checkPermission(
      decoded,
      PERMISSION_KEYS.ATTENDANCE_REGULARIZE_APPROVE
    );

    // ─── Determine selected month and year ────────────────────

    const todayUTC = todayIST();
    const todayKey = todayUTC.toISOString().split("T")[0];

    const istNow = new Date(Date.now() + IST_OFFSET_MS);

    const requestedMonth = monthParam
      ? Number.parseInt(monthParam, 10)
      : istNow.getUTCMonth() + 1;

    const requestedYear = yearParam
      ? Number.parseInt(yearParam, 10)
      : istNow.getUTCFullYear();

    if (
      !Number.isInteger(requestedMonth) ||
      requestedMonth < 1 ||
      requestedMonth > 12 ||
      !Number.isInteger(requestedYear) ||
      requestedYear < 1971 ||
      requestedYear > 9999
    ) {
      return NextResponse.json(
        { error: "Invalid month or year" },
        { status: 400 }
      );
    }

    const selectedMonth = requestedMonth - 1;
    const selectedYear = requestedYear;

    const monthStart = new Date(
      Date.UTC(selectedYear, selectedMonth, 1)
    );

    const monthEnd = new Date(
      Date.UTC(selectedYear, selectedMonth + 1, 0)
    );

    const isCurrentMonth =
      selectedYear === istNow.getUTCFullYear() &&
      selectedMonth === istNow.getUTCMonth();

    // Include the entire final day, regardless of its time.
    const effectiveEnd = isCurrentMonth ? todayUTC : monthEnd;

    // Exclusive upper boundary: midnight after the final day.
    const endExclusive = addDays(effectiveEnd, 1);

    // ─── 1. Fetch employee ────────────────────────────────────

    const user = await prisma.users.findUnique({
      where: { empid },
      select: {
        name: true,
        email: true,
        company_id: true,
        date_of_joining: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Employee not found" },
        { status: 404 }
      );
    }

    if (!user.company_id) {
      return NextResponse.json(
        { error: "Employee is not associated with any company" },
        { status: 400 }
      );
    }

    const companyId = user.company_id;

    if (!user.date_of_joining) {
      return NextResponse.json(
        { error: "Employee joining date is not configured" },
        { status: 400 }
      );
    }

    const joiningDate = new Date(user.date_of_joining);

    if (Number.isNaN(joiningDate.getTime())) {
      return NextResponse.json(
        { error: "Invalid employee joining date" },
        { status: 400 }
      );
    }

    // Normalize joining date to midnight UTC.
    const joiningDateStart = new Date(
      Date.UTC(
        joiningDate.getUTCFullYear(),
        joiningDate.getUTCMonth(),
        joiningDate.getUTCDate()
      )
    );

    // Use whichever date is later:
    // employee joining date or selected month's first day.
    const effectiveStart =
      joiningDateStart > monthStart
        ? joiningDateStart
        : monthStart;

    // ─── 2. Fetch attendance cutoff configuration ─────────────

    const config = await prisma.payroll_configuration.findFirst({
      where: {
        company_id: companyId,
        status: "ACTIVE",
        financial_year: {
          status: "ACTIVE",
          start_date: { lte: monthStart },
          end_date: { gte: monthEnd },
        },
      },
      select: {
        attendance_cut_off: true,
      },
    });

    const thresholdSeconds =
      Number(config?.attendance_cut_off ?? 4) * 3600;

    // ─── 3. Fetch calendar days ───────────────────────────────

    const calendarRows = await prisma.calendar.findMany({
      where: {
        company_id: companyId,
        calendar_date: {
          date: {
            gte: effectiveStart,
            lt: endExclusive,
          },
        },
      },
      include: {
        calendar_date: true,
        event: {
          include: {
            visibility: {
              select: { empid: true },
            },
          },
        },
      },
      orderBy: {
        calendar_date: {
          date: "desc",
        },
      },
    });

    // ─── 4. Fetch attendance records ──────────────────────────
    // IMPORTANT: lt endExclusive includes all timestamps on the
    // final day, including today's records after midnight.

    const attendanceRows = await prisma.attendance.findMany({
      where: {
        empid,
        date: {
          gte: monthStart,
          lt: endExclusive,
        },
      },
      orderBy: {
        check_in: "asc",
      },
    });

    // ─── 5. Group attendance by date ──────────────────────────

    const attendanceByDate = new Map<
      string,
      typeof attendanceRows
    >();

    for (const row of attendanceRows) {
      if (!row.date) continue;

      const key = istDateKey(new Date(row.date));

      if (!attendanceByDate.has(key)) {
        attendanceByDate.set(key, []);
      }

      attendanceByDate.get(key)!.push(row);
    }

    // ─── 6. Fetch regularization requests ─────────────────────

    const regularizations = canReviewRegularization
      ? await prisma.attendance_regularization.findMany({
        where: {
          empid,
          attendance_date: {
            gte: monthStart,
            lt: endExclusive,
          },
        },
        select: {
          id: true,
          attendance_date: true,
          check_in_time: true,
          requested_checkout: true,
          reason: true,
          status: true,
          rejection_reason: true,
          created_at: true,
        },
      })
      : [];

    const regByDate = new Map<string, any>();

    for (const r of regularizations) {
      const key = istDateKey(new Date(r.attendance_date));

      regByDate.set(key, {
        ...r,
        check_in_time: r.check_in_time
          ? format(r.check_in_time, "HH:mm")
          : null,
        requested_checkout: r.requested_checkout
          ? format(r.requested_checkout, "HH:mm")
          : null,
      });
    }

    // ─── 7. Build daily attendance response ───────────────────

    const days: DayRow[] = [];

    // Capture the current instant once for consistent calculations.
    const now = new Date();

    for (const cal of calendarRows) {
      const calDate = new Date(cal.calendar_date.date);
      const isoDate = istDateKey(calDate);
      const uiDate = format(new Date(isoDate), "dd-MM-yyyy");

      const sessions = attendanceByDate.get(isoDate) ?? [];
      const isWeekend = cal.calendar_date.is_weekend;

      // Determine applicable event/holiday.
      const ev = cal.event;

      const eventApplies =
        !!ev &&
        (ev.visible_to === "all" ||
          (ev.visibility?.length ?? 0) === 0 ||
          (ev.visibility ?? []).some(
            (v) => v.empid === empid
          ));

      const isHoliday =
        Boolean(eventApplies) &&
        ev?.event_type?.toLowerCase() === "holiday";

      // Check-ins and check-outs.
      const validCheckIns = sessions
        .filter((s) => s.check_in !== null)
        .map((s) => new Date(s.check_in!));

      const validCheckOuts = sessions
        .filter((s) => isValidCheckout(s.check_out))
        .map((s) => new Date(s.check_out!));

      const firstCheckIn = validCheckIns.length
        ? new Date(
          Math.min(
            ...validCheckIns.map((d) => d.getTime())
          )
        )
        : null;

      const lastCheckIn = validCheckIns.length
        ? new Date(
          Math.max(
            ...validCheckIns.map((d) => d.getTime())
          )
        )
        : null;

      const lastCheckOut = validCheckOuts.length
        ? new Date(
          Math.max(
            ...validCheckOuts.map((d) => d.getTime())
          )
        )
        : null;

      const login_status = getLoginStatus(sessions);

      // ─── Calculate total working seconds ────────────────────

      let totalSeconds = 0;

      for (const s of sessions) {
        if (!s.check_in) continue;

        const checkInMs = new Date(s.check_in).getTime();

        const hasCheckout = isValidCheckout(s.check_out);

        if (hasCheckout) {
          const checkOutMs = new Date(s.check_out!).getTime();

          if (checkOutMs >= checkInMs) {
            if (
              s.total_hours !== null &&
              s.total_hours !== undefined
            ) {
              totalSeconds += Math.max(
                0,
                Number(s.total_hours) * 3600
              );
            } else {
              totalSeconds +=
                (checkOutMs - checkInMs) / 1000;
            }
          }
        } else {
          // An open session accumulates time until now.
          // Do not modify the database checkout value.
          totalSeconds += Math.max(
            0,
            (now.getTime() - checkInMs) / 1000
          );
        }
      }

      // ─── Determine attendance status ────────────────────────

      let attendance_status: DayRow["attendance_status"];

      if (sessions.length > 0) {
        const hasAutoCheckout = sessions.some(
          (s) => s.attendance_status === "AutoCheckout"
        );

        const hasOpenSession = sessions.some(
          (s) =>
            s.check_in !== null &&
            !isValidCheckout(s.check_out)
        );

        if (hasAutoCheckout) {
          attendance_status = "AutoCheckout";
        } else if (hasOpenSession) {
          // Do not mark an employee absent while their session
          // is still open, even if the cutoff is not reached.
          attendance_status = "Present";
        } else if (totalSeconds >= thresholdSeconds) {
          attendance_status = "Present";
        } else if (isHoliday) {
          attendance_status = "Holiday";
        } else {
          attendance_status = "Absent";
        }
      } else if (isHoliday) {
        attendance_status = "Holiday";
      } else if (isWeekend) {
        attendance_status = "Weekend";
      } else {
        attendance_status = "Absent";
      }

      // ─── Push daily row ─────────────────────────────────────

      days.push({
        date: uiDate,
        isoDate,
        day_type: isWeekend ? "Weekend" : "Weekday",
        is_weekend: isWeekend,
        attendance_status,
        check_in: firstCheckIn,
        last_check_in: lastCheckIn,
        check_out: lastCheckOut,

        total_hours:
          totalSeconds === 0 && isoDate !== todayKey
            ? "--"
            : formatHours(totalSeconds),

        login_status,

        event: ev
          ? {
            id: ev.id,
            title: ev.title,
            description: ev.description,
            event_type: ev.event_type,
            applies: eventApplies,
          }
          : null,

        regularization: regByDate.get(isoDate) ?? null,
      });
    }

    // ─── 8. Summary statistics ────────────────────────────────

    const presentDays = days.filter(
      (d) =>
        d.attendance_status === "Present" ||
        d.attendance_status === "AutoCheckout"
    ).length;

    const absentDays = days.filter(
      (d) => d.attendance_status === "Absent"
    ).length;

    return NextResponse.json(
      {
        employee: {
          name: user.name,
          email: user.email,
          empid,
          daysPresent: presentDays,
          daysAbsent: absentDays,
          totalDays: days.length,
        },
        attendance: days,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Attendance Error:", error);

    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}
