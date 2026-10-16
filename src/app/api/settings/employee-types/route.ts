import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { getAssignableRolesForUser, ensureSuperAdminRole } from "@/lib/rbac";

export async function GET(req: NextRequest, context?: { params?: Promise<any> }) {
  // Allow the request if the user has ANY of these permissions
  const auth = await checkAuth(req, [
    PERMISSION_KEYS.SETTINGS_ROLE_VIEW,
    PERMISSION_KEYS.RBAC_ROLE_ASSIGN,
    PERMISSION_KEYS.EMPLOYEE_CREATE,
  ]);
  if (auth.error) return auth.error;

  const user = auth.user!;
  const canViewRoles =
    auth.permissions?.has(PERMISSION_KEYS.SETTINGS_ROLE_VIEW) ?? false;

  // If the user can't fully view roles, return only what they can assign
  if (!canViewRoles) {
    const assignableRoles = await getAssignableRolesForUser(user);
    return NextResponse.json(
      { roles: assignableRoles, assignableRoles },
      { status: 200 }
    );
  }

  const roles = await prisma.role.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { users: true } },
      parent: {
        select: { id: true, name: true },
      },
    },
  });

  const assignableRoles = await getAssignableRolesForUser(user);

  return NextResponse.json({ roles, assignableRoles }, { status: 200 });
}

export async function POST(req: NextRequest, context?: { params?: Promise<any> }) {
  // Require SETTINGS_ROLE_CREATE to hit this endpoint at all
  const auth = await checkAuth(req, [PERMISSION_KEYS.SETTINGS_ROLE_CREATE]);
  if (auth.error) return auth.error;

  const user = auth.user!;

  const body = await req.json().catch(() => ({}));
  const {
    name,
    description,
    status = "active",
    parentId,
    permissionIds = [],
  } = body;

  // If permissions are being assigned, require the extra permission
  if (
    Array.isArray(permissionIds) &&
    permissionIds.length > 0 &&
    !(auth.permissions?.has(PERMISSION_KEYS.RBAC_ROLE_PERMISSION_ASSIGN) ?? false)
  ) {
    return NextResponse.json(
      { error: "Insufficient permissions to assign role permissions" },
      { status: 403 }
    );
  }

  if (!name?.trim()) {
    return NextResponse.json(
      { error: "Employee type name is required" },
      { status: 400 }
    );
  }

  const company = await prisma.company.findFirst({
    select: { uid: true },
  });

  if (!company) {
    return NextResponse.json({ error: "Company not found" }, { status: 404 });
  }

  const existing = await prisma.role.findUnique({
    where: { name: name.trim() },
  });
  if (existing) {
    return NextResponse.json(
      { error: "An employee type with this name already exists" },
      { status: 400 }
    );
  }

  let resolvedParentId = parentId ? parseInt(parentId, 10) : null;
  if (!resolvedParentId) {
    const superAdminRole = await ensureSuperAdminRole(prisma);
    if (superAdminRole && superAdminRole.name !== name.trim()) {
      resolvedParentId = superAdminRole.id;
    }
  }

  const normalizedStatus =
    String(status).toUpperCase() === "INACTIVE"
      ? "INACTIVE"
      : String(status).toUpperCase() === "ARCHIVED"
      ? "ARCHIVED"
      : "ACTIVE";

  const role = await prisma.role.create({
    data: {
      name: name.trim(),
      description: description?.trim() || null,
      status: normalizedStatus as any,
      type: "CUSTOM",
      companyId: company.uid,
      parentId: resolvedParentId,
      permissions: {
        create: permissionIds.map((id: number) => ({ permissionId: id })),
      },
    },
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { users: true } },
    },
  });

  return NextResponse.json({ role }, { status: 201 });
}