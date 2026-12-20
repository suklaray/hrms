import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import jwt from "jsonwebtoken";
import { getAccessibleRoles } from "@/lib/roleBasedAccess";
import { checkPermission, isSuperAdmin } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

export async function GET(req: NextRequest, context?: { params?: Promise<any> }) {
  try {
    // ── Auth (same as before) ────────────────────────────────────────
    const token = req.cookies.get("token")?.value;
    if (!token) return NextResponse.json({ message: "Access denied" }, { status: 401 });

    const decoded = jwt.verify(token, process.env.JWT_SECRET) as any;
    if (!decoded) return NextResponse.json({ message: "Access denied" }, { status: 401 });

    const view = req.nextUrl.searchParams.get("view");
    if (view !== "pending" && view !== "history") {
      return NextResponse.json({ message: "A valid leave request view is required" }, { status: 400 });
    }

    const requiredPermission =
      view === "pending"
        ? PERMISSION_KEYS.LEAVE_VIEW_PENDING
        : PERMISSION_KEYS.LEAVE_VIEW_HISTORY;
    const hasAccess = await checkPermission(decoded, requiredPermission);
    if (!hasAccess) {
      return NextResponse.json({ message: 'Unauthorized: insufficient permissions' }, { status: 403 });
    }

    // ── Hierarchy scope (mirrors the employee page) ─────────────────
    const currentUser = await prisma.users.findUnique({
      where: { empid: decoded.empid || decoded.id },
      select: {
        empid: true,
        role: true,
        name: true,
        rbacRole: { select: { id: true, name: true, status: true } },
      },
    });

    const allowedRoleNames =
      currentUser && !isSuperAdmin(currentUser)
        ? await getAccessibleRoles(currentUser)
        : null; // null = unrestricted (super admin)

    // ── Leave requests, scoped by allowed rbacRole names ────────────
    const leaveRequests = await prisma.leave_requests.findMany({
      where: {
        ...(view === "pending" ? { status: "Pending" } : {}),
        ...(allowedRoleNames && allowedRoleNames.length > 0
          ? {
              users: {
                rbacRole: { name: { in: allowedRoleNames }, status: "ACTIVE" },
              },
            }
          : {}),
      },
      include: {
        users: {
          select: {
            status: true,
            role: true,
            email: true,
            rbacRole: { select: { name: true } }, // for debugging/UI if needed
          },
        },
      },
      orderBy: { applied_at: "desc" },
    });

    // Filter out inactive employees (unchanged)
    const filteredLeaveRequests = leaveRequests.filter(
      (r) => r.users && r.users.status !== "Inactive"
    );

    // ── Replace N+1 pending counts with a single groupBy ────────────
    const empids = [...new Set(filteredLeaveRequests.map((r) => r.empid))];
    const pendingGroups = await prisma.leave_requests.groupBy({
      by: ["empid"],
      where: { empid: { in: empids }, status: "Pending" },
      _count: { _all: true },
    });
    const pendingCountMap = new Map(
      pendingGroups.map((g) => [g.empid, g._count._all])
    );

    const leaveRequestsWithCount = filteredLeaveRequests.map((leave) => ({
      ...leave,
      pendingCount: pendingCountMap.get(leave.empid) ?? 0,
    }));

    return NextResponse.json({ success: true, data: leaveRequestsWithCount }, { status: 200 });
  } catch (error) {
    console.error("Error fetching leave requests:", error);
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 });
  }
}