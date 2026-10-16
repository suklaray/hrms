import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthenticatedUser } from "@/lib/authMiddleware";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

export async function POST(req: NextRequest, context?: { params?: Promise<any> }) {
  const { user: decoded, errorResponse } = await getAuthenticatedUser(req);
  if (errorResponse) return errorResponse;
  if (!decoded) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const empid = decoded.empid;

    const canCheckout = await checkPermission(decoded, PERMISSION_KEYS.ATTENDANCE_MY);
    if (!canCheckout) {
      return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
    }

    const checkoutTime = new Date();
    const latestCheckin = await prisma.attendance.findFirst({
      where: { empid, check_out: null },
      orderBy: { check_in: "desc" },
    });

    if (!latestCheckin) {
      return NextResponse.json({ error: "No active check-in found" }, { status: 400 });
    }

    
    const checkInTime = new Date(latestCheckin.check_in!);
    const totalHours =
      (checkoutTime.getTime() - checkInTime.getTime()) / (1000 * 60 * 60);

    // ─── Fetch user's company ───────────────────────────────
    const userRow = await prisma.users.findUnique({
      where: { empid },
      select: { company_id: true },
    });

    if (!userRow?.company_id) {
      return NextResponse.json({ error: "Employee has no company" }, { status: 400 });
    }

    // ─── Fetch threshold from ACTIVE config (not hardcoded) ─
    const today = new Date();
    const config = await prisma.payroll_configuration.findFirst({
      where: {
        company_id: userRow.company_id,
        status: "ACTIVE",
        financial_year: {
          status: "ACTIVE",
          start_date: { lte: today },
          end_date: { gte: today },
        },
      },
      select: { attendance_cut_off: true },
    });

    const thresholdHours = Number(config?.attendance_cut_off ?? 4);
    const attendanceStatus = totalHours >= thresholdHours ? "Present" : "Absent";

    await prisma.$transaction([
      prisma.users.update({ where: { empid }, data: { status: "Logged Out" } }),
      prisma.attendance.update({
        where: { id: latestCheckin.id },
        data: { check_out: checkoutTime, total_hours: totalHours, attendance_status: attendanceStatus },
      }),
    ]);

    return NextResponse.json({ message: "Check-out successful" }, { status: 200 });
  } catch (err: any) {
    console.error("Checkout failed:", err);
    return NextResponse.json(
      { error: "Check-out failed", details: err.message },
      { status: 500 }
    );
  }
}