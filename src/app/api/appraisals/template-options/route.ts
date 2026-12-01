import { NextRequest, NextResponse } from "next/server";
import {
  employees_employee_type,
  users_role,
} from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req, PERMISSION_KEYS.APPRAISAL_MANAGE_TEMPLATES);
  if (auth.error) return auth.error;
  const companyId = auth.user?.companyId;
  if (!companyId) {
    return NextResponse.json({ error: "Company context is required." }, { status: 403 });
  }
  try {
    const [departments, positions] = await Promise.all([
      prisma.departments.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      prisma.positions.findMany({
        select: { position_name: true, department_id: true },
        orderBy: { position_name: "asc" },
      }),
    ]);
    return NextResponse.json({
      success: true,
      data: {
        departments,
        designations: [...new Set(positions.map((position) => position.position_name))],
        employeeTypes: Object.values(employees_employee_type),
        roles: Object.values(users_role),
      },
    });
  } catch (error) {
    console.error("Failed to load appraisal template options:", error);
    return NextResponse.json(
      { error: "Failed to load appraisal template options." },
      { status: 500 }
    );
  }
}
