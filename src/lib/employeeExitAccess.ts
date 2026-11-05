type RoleHierarchyEntry = {
  id: number;
  parentId: number | null;
};

export function isRoleAncestor(
  ancestorRoleId: number | null | undefined,
  childRoleId: number | null | undefined,
  roles: RoleHierarchyEntry[]
) {
  if (ancestorRoleId == null || childRoleId == null || ancestorRoleId === childRoleId) {
    return false;
  }

  const rolesById = new Map(roles.map((role) => [role.id, role]));
  const visited = new Set<number>([childRoleId]);
  let parentId = rolesById.get(childRoleId)?.parentId ?? null;

  while (parentId != null && !visited.has(parentId)) {
    if (parentId === ancestorRoleId) return true;
    visited.add(parentId);
    parentId = rolesById.get(parentId)?.parentId ?? null;
  }

  return false;
}

export function canReviewEmployeeExit(
  reviewerId: string,
  requesterId: string,
  reviewerRoleId: number | null | undefined,
  requesterRoleId: number | null | undefined,
  roles: RoleHierarchyEntry[]
) {
  return (
    reviewerId !== requesterId &&
    isRoleAncestor(reviewerRoleId, requesterRoleId, roles)
  );
}
