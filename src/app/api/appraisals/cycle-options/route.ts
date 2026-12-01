
import { NextRequest, NextResponse } from "next/server";
import { employees_employee_type } from "@prisma/client";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { getEmployeeDirectoryRoleScope } from "@/lib/roleBasedAccess";
import type { DecodedToken } from "@/lib/jwtTypes";
import prisma from "@/lib/prisma";
import jwt from "jsonwebtoken";
import cookie from "cookie";

export async function GET(req: NextRequest) {
  const auth = await checkAuth(
    req,
    PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES
  );

  if (auth.error) return auth.error;

  const companyId = auth.user?.companyId;

  if (!companyId) {
    return NextResponse.json(
      { error: "Company context is required." },
      { status: 403 }
    );
  }

  try {
    // Get logged-in user from JWT
    const cookies = cookie.parse(req.headers.get("cookie") || "");
    const { token } = cookies;

    if (!token) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET!
    ) as DecodedToken;

    // Get employee hierarchy scope
    const roleScope = await getEmployeeDirectoryRoleScope(decoded);

    if (!roleScope.currentUser) {
      return NextResponse.json(
        { error: "User not found." },
        { status: 404 }
      );
    }

    const visibleRoleIds = roleScope.visibleRoleIds;

    // Fetch appraisal cycle options
    const [templates, employees, positions, roleRows] =
      await Promise.all([
        prisma.appraisal_template.findMany({
          where: {
            company_id: companyId,
            status: "ACTIVE",
          },
          select: {
            id: true,
            name: true,
            code: true,
          },
          orderBy: { name: "asc" },
        }),

        // Only employees belonging to logged-in user's hierarchy
        visibleRoleIds.length > 0
          ? prisma.users.findMany({
              where: {
                company_id: companyId,
                is_active: "ACTIVE",
                roleId: {
                  in: visibleRoleIds,
                },
              },
              select: {
                empid: true,
                name: true,
                email: true,
                position: true,
                is_active: true,
                employee_type: true,
                roleId: true,
                rbacRole: {
                  select: {
                    id: true,
                    name: true,
                    type: true,
                    parentId: true,
                  },
                },
                status: true,
              },
              orderBy: { name: "asc" },
            })
          : Promise.resolve([]),

        prisma.positions.findMany({
          select: {
            position_name: true,
            department_id: true,
            department: {
              select: {
                id: true,
                name: true,
              },
            },
          },
          orderBy: { position_name: "asc" },
        }),

        prisma.role.findMany({
          where: {
            status: "ACTIVE",
            OR: [
              { companyId },
              { companyId: null },
            ],
          },
          select: {
            id: true,
            name: true,
            type: true,
            parentId: true,
          },
          orderBy: { name: "asc" },
        }),
      ]);

    // Unique departments
    const departmentById = new Map<
      number,
      { id: number; name: string }
    >();

    for (const position of positions) {
      if (position.department) {
        departmentById.set(
          position.department.id,
          position.department
        );
      }
    }

    const departments = [...departmentById.values()].sort(
      (a, b) => a.name.localeCompare(b.name)
    );

    // Build managerCandidatesByEmployee:
    // For each employee, their manager reviewer candidates are users
    // whose roleId equals the parentId of the employee's role (direct parent role).
    const parentRoleIds = [
      ...new Set(
        employees
          .map((e) => e.rbacRole?.parentId)
          .filter((id): id is number => id != null)
      ),
    ];

    const managerUsers =
      parentRoleIds.length > 0
        ? await prisma.users.findMany({
            where: {
              company_id: companyId,
              is_active: "ACTIVE",
              roleId: { in: parentRoleIds },
            },
            select: {
              empid: true,
              name: true,
              email: true,
              position: true,
              employee_type: true,
              roleId: true,
              rbacRole: {
                select: { id: true, name: true, type: true },
              },
            },
            orderBy: { name: "asc" },
          })
        : [];

    // Group manager users by their roleId for fast lookup
    const managersByRoleId = new Map<number, typeof managerUsers>();
    for (const mu of managerUsers) {
      if (mu.roleId == null) continue;
      if (!managersByRoleId.has(mu.roleId)) managersByRoleId.set(mu.roleId, []);
      managersByRoleId.get(mu.roleId)!.push(mu);
    }

    const managerCandidatesByEmployee: Record<string, typeof managerUsers> = {};
    for (const employee of employees) {
      const parentId = employee.rbacRole?.parentId;
      managerCandidatesByEmployee[employee.empid] =
        parentId != null ? (managersByRoleId.get(parentId) ?? []) : [];
    }

    return NextResponse.json({
      success: true,
      data: {
        templates,
        employees,
        managerCandidatesByEmployee,
        positions: [
          ...new Map(
            positions.map((position) => [
              position.position_name,
              {
                name: position.position_name,
                departmentId: position.department_id,
              },
            ])
          ).values(),
        ],
        departments,
        employeeTypes: Object.values(employees_employee_type),
        roles: roleRows.filter((role) =>
          visibleRoleIds.includes(role.id)
        ),
      },
    });
  } catch (error) {
    console.error(
      "Failed to load appraisal cycle options:",
      error
    );

    return NextResponse.json(
      { error: "Failed to load appraisal cycle options." },
      { status: 500 }
    );
  }
}
