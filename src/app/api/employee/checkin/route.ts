import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/authMiddleware";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { getPendingRegularization } from "@/lib/checkPendingRegularization";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function todayIST(): Date {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  return toUTCDate(istNow);
}
export async function POST(req: NextRequest, context?: { params?: Promise<any> }) {
  const { user: decoded, errorResponse } = await getAuthenticatedUser(req);
  if (errorResponse) return errorResponse;
  if (!decoded) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const empid = decoded.empid;

    const canCheckin = await checkPermission(decoded, PERMISSION_KEYS.ATTENDANCE_MY);
    if (!canCheckin) {
      return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
    }

    const pendingAttendance = await getPendingRegularization(empid);
    if (pendingAttendance) {
      return NextResponse.json(
        {
          error: "Please submit yesterday's attendance regularization before checking in.",
        },
        { status: 400 }
      );
    }
    const today = todayIST();
   const userRow = await prisma.users.findUnique({
      where: { empid },
      select: { company_id: true },
    });

    // ─── Look up the calendar row for today ─────────────────
    let calendarId: number | null = null;

    if (userRow?.company_id) {
      const calendarRow = await prisma.calendar.findFirst({
        where: {
          company_id: userRow.company_id,
          calendar_date: { date: today },
        },
        select: { id: true },
      });
      calendarId = calendarRow?.id ?? null;
    }

    await prisma.$transaction([
      prisma.users.update({ where: { empid }, data: { status: "Logged In" } }),
      prisma.attendance.create({
        data: { empid, check_in: new Date(), date: today, attendance_status: "Absent",calendar_id: calendarId,  },
      }),
    ]);

    return NextResponse.json({ message: "Check-in successful" }, { status: 200 });
  } catch (err: any) {
    console.error("Check-in failed:", err);
    return NextResponse.json({ error: "Check-in failed", details: err.message }, { status: 500 });
  }
}
