import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import type { DecodedToken } from "@/lib/jwtTypes";
import cookie from "cookie";
import prisma from "@/lib/prisma";
import { checkPermission } from "@/lib/rbac";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toUTCDate(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function todayIST(): Date {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  return toUTCDate(istNow);
}

export async function GET(req: NextRequest, context?: { params?: Promise<any> }) {
  try {
    const { token } = cookie.parse(req.headers.get('cookie') || "");
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as DecodedToken;
    if (!(await checkPermission(decoded, PERMISSION_KEYS.ATTENDANCE_MY))) {
      return NextResponse.json({ error: "Forbidden: insufficient permissions" }, { status: 403 });
    }
    
    let user = null;
    let attendance = null;
    let retries = 3;
    
    while (retries > 0) {
      try {
        await prisma.$connect();
        
        user = await prisma.users.findUnique({
          where: { empid: (decoded.empid || decoded.id) as string },
          select: { empid: true }
        });

        if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

        const today = todayIST();   // ← already UTC midnight of IST date

        attendance = await prisma.attendance.findFirst({
          where: {
            empid: user.empid,
            date: today,              // ← exact match, date-only
          },
          orderBy: { check_in: "desc" },  // ← latest session on that day
        });
        
        break;
      } catch (dbError) {
        retries--;
        if (retries === 0) throw dbError;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    const isWorking = !!(attendance?.check_in && !attendance?.check_out);
    const workStartTime = attendance?.check_in || null;

    return NextResponse.json({ isWorking, workStartTime }, { status: 200 });
  } catch (err) {
    console.error("Work status error:", err);
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  } finally {
    await prisma.$disconnect();
  }
}