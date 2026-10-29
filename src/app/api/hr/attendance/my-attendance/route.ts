import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import prisma from "@/lib/prisma";
import { format } from "date-fns";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { DecodedToken } from "@/types";

// ─── IST helpers ──────────────────────────────────────────────
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function todayIST(): Date {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  return toUTCDate(istNow);
}

function istDateKey(d: Date): string {
  const istDate = new Date(d.getTime() + IST_OFFSET_MS);
  return istDate.toISOString().split("T")[0];
}

function formatHoursFromDecimal(hours: any): string {
  if (hours === null || hours === undefined) return "--";
  const totalSeconds = Number(hours) * 3600;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  return `${h.toString().padStart(2, "0")}:${m
    .toString()
    .padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

const isValidCheckout = (dt: any) => {
  if (!dt) return false;
  const d = new Date(dt);
  return !isNaN(d.getTime()) && d.getFullYear() > 1971;
};

const getLoginStatus = (sessions: any[]) => {
  if (sessions.length === 0) return "Not Logged In";
  const hasCheckIn = sessions.some((s) => s.check_in);
  const hasValidCheckOut = sessions.every((s) => isValidCheckout(s.check_out));
  if (hasCheckIn && hasValidCheckOut) return "Logged Out";
  if (hasCheckIn) return "Logged In";
  return "Not Logged In";
};

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get("token")?.value;
    if (!token) {
      return NextResponse.json({ message: "Access denied" }, { status: 401 });
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET as string
    ) as DecodedToken;
    if (!decoded?.empid) {
      return NextResponse.json({ message: "Access denied" }, { status: 403 });
    }

    const hasAccess = await checkPermission(decoded, PERMISSION_KEYS.ATTENDANCE_MY);
    if (!hasAccess) {
      return NextResponse.json(
        { message: "Unauthorized: insufficient permissions" },
        { status: 403 }
      );
    }

    const empid = decoded.empid;
    const searchParams = req.nextUrl.searchParams;
    const month = searchParams.get("month");
    const year = searchParams.get("year");

    // ─── IST-anchored today ─────────────────────────────────
    const todayUTC = todayIST();
    const todayKey = todayUTC.toISOString().split("T")[0];

    const istNow = new Date(Date.now() + IST_OFFSET_MS);
    const selectedMonth = month ? parseInt(month) - 1 : istNow.getUTCMonth();
    const selectedYear = year ? parseInt(year) : istNow.getUTCFullYear();

    const monthStart = new Date(Date.UTC(selectedYear, selectedMonth, 1));
    const monthEnd = new Date(Date.UTC(selectedYear, selectedMonth + 1, 0));

    const isCurrentMonth =
      selectedYear === istNow.getUTCFullYear() &&
      selectedMonth === istNow.getUTCMonth();

    const effectiveEnd = isCurrentMonth ? todayUTC : monthEnd;

    // ─── Fetch user ─────────────────────────────────────────
    const user = await prisma.users.findUnique({
      where: { empid },
      select: {
        empid: true,
        name: true,
        email: true,
        role: true,
        position: true,
        company_id: true,
        date_of_joining: true,
      },
    });
    if (!user) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }
    if (!user.company_id) {
      return NextResponse.json(
        { message: "User is not associated with any company" },
        { status: 400 }
      );
    }
    const companyId = user.company_id;
    if (!user.date_of_joining) {
      return NextResponse.json(
        { message: "Employee joining date is not configured" },
        { status: 400 }
      );
    }

    const joiningDate = new Date(user.date_of_joining);

    if (Number.isNaN(joiningDate.getTime())) {
      return NextResponse.json(
        { message: "Invalid employee joining date" },
        { status: 400 }
      );
    }

    // Normalize the joining date to midnight UTC.
    const joiningDateStart = new Date(
      Date.UTC(
        joiningDate.getUTCFullYear(),
        joiningDate.getUTCMonth(),
        joiningDate.getUTCDate()
      )
    );

    // Do not include any dates before the employee joined.
    const effectiveStart =
      joiningDateStart > monthStart ? joiningDateStart : monthStart;
    // ─── Calendar rows for the month ────────────────────────
    const calendarRows = await prisma.calendar.findMany({
      where: {
        company_id: companyId,
        calendar_date: { date: { gte: effectiveStart, lte: effectiveEnd } },
      },
      include: {
        calendar_date: true,
        event: {
          include: { visibility: { select: { empid: true } } },
        },
      },
      orderBy: { calendar_date: { date: "desc" } },
    });

    // ─── Attendance by DATE ─────────────────────────────────
    const attendanceRows = await prisma.attendance.findMany({
      where: { empid, date: { gte: effectiveStart, lte: effectiveEnd } },
      orderBy: { check_in: "asc" },
    });

    const attendanceByDate = new Map<string, typeof attendanceRows>();
    for (const row of attendanceRows) {
      if (!row.date) continue;
      const key = istDateKey(new Date(row.date));
      if (!attendanceByDate.has(key)) attendanceByDate.set(key, []);
      attendanceByDate.get(key)!.push(row);
    }

    // ─── Regularizations ────────────────────────────────────
    const regularizations = await prisma.attendance_regularization.findMany({
      where: { empid, attendance_date: { gte: effectiveStart, lte: effectiveEnd } },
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
    });

    const regByDate = new Map<string, any>();
    for (const r of regularizations) {
      const key = istDateKey(new Date(r.attendance_date));
      regByDate.set(key, {
        ...r,
        check_in_time: r.check_in_time ? format(r.check_in_time, "HH:mm") : null,
        requested_checkout: r.requested_checkout
          ? format(r.requested_checkout, "HH:mm")
          : null,
      });
    }

    // ─── Build one row per calendar day ─────────────────────
    const days = [];

    for (const cal of calendarRows) {
      const calDate = new Date(cal.calendar_date.date);
      const isoDate = istDateKey(calDate);
      const uiDate = format(new Date(isoDate), "dd-MM-yyyy");
      const sessions = attendanceByDate.get(isoDate) ?? [];
      const isWeekend = cal.calendar_date.is_weekend;
      const isToday = isoDate === todayKey;

      // ─── Times ──────────────────────────────────────────
      const validCheckIns = sessions
        .filter((s) => s.check_in !== null)
        .map((s) => new Date(s.check_in!));
      const validCheckOuts = sessions
        .filter((s) => isValidCheckout(s.check_out))
        .map((s) => new Date(s.check_out!));

      const firstCheckIn = validCheckIns.length
        ? new Date(Math.min(...validCheckIns.map((d) => d.getTime())))
        : null;
      const lastCheckIn = validCheckIns.length
        ? new Date(Math.max(...validCheckIns.map((d) => d.getTime())))
        : null;
      const lastCheckOut = validCheckOuts.length
        ? new Date(Math.max(...validCheckOuts.map((d) => d.getTime())))
        : null;

      // ─── Hours — from DB only ───────────────────────────
      let totalHoursDecimal = 0;
      for (const s of sessions) {
        if (s.total_hours !== null && s.total_hours !== undefined) {
          totalHoursDecimal += Number(s.total_hours);
        }
      }

      // ─── Live timer fields ──────────────────────────────
      const openSession = sessions.find(
        (s) => s.check_in && !isValidCheckout(s.check_out)
      );

      let closedSeconds = 0;
      for (const s of sessions) {
        if (s.check_in && isValidCheckout(s.check_out)) {
          closedSeconds +=
            (new Date(s.check_out!).getTime() -
              new Date(s.check_in).getTime()) /
            1000;
        }
      }

      const isLoggedIn = isToday && !!openSession;
      const login_status = getLoginStatus(sessions);

      // ─── Event + visibility ─────────────────────────────
      const ev = cal.event;
      const eventApplies =
        !!ev &&
        (ev.visible_to === "all" ||
          (ev.visibility?.length ?? 0) === 0 ||
          (ev.visibility ?? []).some((v) => v.empid === empid));

      const isHoliday =
        eventApplies && ev?.event_type?.toLowerCase() === "holiday";

      // ─── Attendance status — read from DB ───────────────
      let attendance_status: string;
      if (sessions.length > 0) {
        const dbStatus = sessions[0].attendance_status;
        if (dbStatus === "Present") attendance_status = "Present";
        else if (dbStatus === "AutoCheckout") attendance_status = "AutoCheckout";
        else if (dbStatus === "Absent")
          attendance_status = isHoliday ? "Holiday" : "Absent";
        else attendance_status = "Absent";
      } else {
        if (isHoliday) attendance_status = "Holiday";
        else if (isWeekend) attendance_status = "Weekend";
        else attendance_status = "Absent";
      }

      days.push({
        date: uiDate,
        isoDate,
        day_type: isWeekend ? "Weekend" : "Weekday",
        is_weekend: isWeekend,
        attendance_status,
        first_check_in: firstCheckIn,
        last_check_in: lastCheckIn,
        check_out: lastCheckOut,

        total_hours:
          sessions.length === 0
            ? "--"
            : formatHoursFromDecimal(totalHoursDecimal),

        // ─── Live timer fields ──────────────────────────
        currentCheckInTime: openSession?.check_in ?? null,
        completedSeconds: closedSeconds,
        isLoggedIn,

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

    // ─── Stats ──────────────────────────────────────────────
    const presentDays = days.filter(
      (d) =>
        d.attendance_status === "Present" ||
        d.attendance_status === "AutoCheckout"
    ).length;
    const absentDays = days.filter((d) => d.attendance_status === "Absent").length;
    const workingDays = days.filter(
      (d) => !d.is_weekend && d.attendance_status !== "Holiday"
    ).length;

    return NextResponse.json(
      {
        user: {
          empid: user.empid,
          name: user.name,
          email: user.email,
          role: user.role,
          position: user.position,
        },
        attendance: days,
        stats: {
          workingDays,
          daysPresent: presentDays,
          daysAbsent: absentDays,
          totalDays: days.length,
          attendanceRate:
            days.length > 0
              ? Number(((presentDays / days.length) * 100).toFixed(1))
              : 0,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error fetching attendance:", error);
    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    );
  }
}