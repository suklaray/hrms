import {
  AppraisalAcknowledgmentStatus,
  AppraisalAssessmentStatus,
  AppraisalAssessmentType,
  AppraisalApprovalDecision,
  AppraisalApprovalStage,
  AppraisalCycleStatus,
  AppraisalCycleEligibilityType,
  AppraisalCycleType,
  employees_employee_type,
  AppraisalEvidenceSource,
  AppraisalOutcome,
  AppraisalPayrollImplementationStatus,
  AppraisalPipStatus,
  AppraisalReturnTarget,
  AppraisalWorkflowStatus,
  Prisma,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  notifyAppraisalPermissionHolders,
  notifyAppraisalStage,
  notifyAppraisalUser,
} from "@/lib/appraisals/notifications";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

type Transaction = Prisma.TransactionClient;

export class AppraisalServiceError extends Error {
  constructor(
    message: string,
    readonly code:
      | "NOT_FOUND"
      | "INVALID_STATE"
      | "INVALID_INPUT"
      | "FORBIDDEN"
      | "CONFLICT"
  ) {
    super(message);
    this.name = "AppraisalServiceError";
  }
}

export function validateAppraisalKpiWeights(
  weights: Array<number | string | Prisma.Decimal>
): void {
  if (weights.length === 0) {
    throw new AppraisalServiceError(
      "An appraisal template must contain at least one KPI.",
      "INVALID_INPUT"
    );
  }

  const numericWeights = weights.map(Number);
  if (
    numericWeights.some(
      (weight) =>
        !Number.isFinite(weight) ||
        weight <= 0 ||
        weight > 100 ||
        Math.abs(weight * 100 - Math.round(weight * 100)) > 1e-8
    )
  ) {
    throw new AppraisalServiceError(
      "Each KPI weight must be greater than 0, no more than 100, and have at most two decimal places.",
      "INVALID_INPUT"
    );
  }

  const total = numericWeights.reduce((sum, weight) => sum + weight, 0);
  if (Math.round(total * 100) !== 10000) {
    throw new AppraisalServiceError(
      "KPI weights must total exactly 100.",
      "INVALID_INPUT"
    );
  }
}

type AppraisalTemplateDefinition = {
  companyId: string;
  actorEmpid: string;
  ratingScaleId: number;
  name: string;
  code: string;
  description?: string | null;
  sections: Array<{
    name: string;
    code: string;
    description?: string | null;
    sequence?: number;
    kpis: Array<{
      name: string;
      code: string;
      description?: string | null;
      evaluationCriteria?: string | null;
      weight: number;
      isRequired?: boolean;
      sequence?: number;
    }>;
  }>;
  eligibility?: Array<{
    criterion: AppraisalCycleEligibilityType;
    value: string;
  }>;
};

function validateTemplateDefinition(
  input: AppraisalTemplateDefinition,
  requireWeights = false
) {
  const name = input.name.trim();
  const code = input.code.trim();
  if (!name || !code || input.sections.length === 0) {
    throw new AppraisalServiceError(
      "A template requires a name, code, and at least one section.",
      "INVALID_INPUT"
    );
  }
  const kpis = input.sections.flatMap((section) => section.kpis);
  if (
    input.sections.some(
      (section) =>
        !section.name.trim() ||
        !section.code.trim() ||
        section.kpis.length === 0
    ) ||
    new Set(input.sections.map((section) => section.code.trim())).size !==
    input.sections.length ||
    kpis.some((kpi) => !kpi.name.trim() || !kpi.code.trim()) ||
    new Set(kpis.map((kpi) => kpi.code.trim())).size !== kpis.length
  ) {
    throw new AppraisalServiceError(
      "Template sections and KPI codes must be unique, and every section and KPI must have a name.",
      "INVALID_INPUT"
    );
  }
  if (
    kpis.some(
      (kpi) =>
        !Number.isFinite(kpi.weight) ||
        kpi.weight <= 0 ||
        kpi.weight > 100 ||
        Math.abs(kpi.weight * 100 - Math.round(kpi.weight * 100)) > 1e-8
    )
  ) {
    throw new AppraisalServiceError(
      "Each KPI weight must be greater than 0, no more than 100, and have at most two decimal places.",
      "INVALID_INPUT"
    );
  }
  if (requireWeights) {
    validateAppraisalKpiWeights(kpis.map((kpi) => kpi.weight));
  }
  const eligibility = (input.eligibility ?? []).map((rule) => ({
    criterion: rule.criterion,
    value: rule.value.trim(),
  }));
  if (
    eligibility.some((rule) => !rule.value) ||
    new Set(
      eligibility.map((rule) => `${rule.criterion}:${rule.value}`)
    ).size !== eligibility.length
  ) {
    throw new AppraisalServiceError(
      "Template applicability rules must be non-empty and unique.",
      "INVALID_INPUT"
    );
  }
  // ROLE criterion values are RBAC role names — no enum validation needed
  if (
    eligibility.some(
      (rule) =>
        rule.criterion === AppraisalCycleEligibilityType.EMPLOYEE_TYPE &&
        parseEmployeeType(rule.value) === null
    )
  ) {
    throw new AppraisalServiceError(
      "Template applicability contains an unsupported employee type.",
      "INVALID_INPUT"
    );
  }
  return { name, code, eligibility };
}

function templateSectionsCreateData(
  sections: AppraisalTemplateDefinition["sections"]
) {
  return sections.map((section, sectionSequence) => ({
    name: section.name.trim(),
    code: section.code.trim(),
    description: section.description?.trim() || null,
    sequence: section.sequence ?? sectionSequence,
    kpis: {
      create: section.kpis.map((kpi, kpiSequence) => ({
        name: kpi.name.trim(),
        code: kpi.code.trim(),
        description: kpi.description?.trim() || null,
        evaluation_criteria: kpi.evaluationCriteria?.trim() || null,
        weight: new Prisma.Decimal(kpi.weight),
        is_required: kpi.isRequired ?? true,
        sequence: kpi.sequence ?? kpiSequence,
      })),
    },
  }));
}

function templateEligibilityCreateData(
  eligibility: NonNullable<AppraisalTemplateDefinition["eligibility"]>
) {
  return eligibility.map((rule) => ({
    criterion: rule.criterion,
    value: rule.value.trim(),
  }));
}

async function assertTemplateEligibilityOptions(
  tx: Transaction,
  companyId: string,
  eligibility: NonNullable<AppraisalTemplateDefinition["eligibility"]>
) {
  const departmentRules = eligibility.filter(
    (rule) => rule.criterion === AppraisalCycleEligibilityType.DEPARTMENT
  );
  const departmentIds = departmentRules.map((rule) => Number(rule.value));
  if (departmentIds.some((id) => !Number.isInteger(id) || id < 1)) {
    throw new AppraisalServiceError(
      "Template applicability contains an invalid department.",
      "INVALID_INPUT"
    );
  }
  if (departmentIds.length) {
    const departments = await tx.departments.findMany({
      where: { id: { in: departmentIds } },
      select: { id: true },
    });
    if (departments.length !== new Set(departmentIds).size) {
      throw new AppraisalServiceError(
        "A selected template department does not exist.",
        "INVALID_INPUT"
      );
    }
  }

  const designations = eligibility
    .filter((rule) => rule.criterion === AppraisalCycleEligibilityType.DESIGNATION)
    .map((rule) => rule.value);
  if (designations.length) {
    const positions = await tx.positions.findMany({
      where: { position_name: { in: designations } },
      select: { position_name: true },
    });
    const existing = new Set(positions.map((position) => position.position_name));
    if (designations.some((designation) => !existing.has(designation))) {
      throw new AppraisalServiceError(
        "A selected template designation does not exist.",
        "INVALID_INPUT"
      );
    }
  }

  const employeeIds = eligibility
    .filter((rule) => rule.criterion === AppraisalCycleEligibilityType.EMPLOYEE)
    .map((rule) => rule.value);
  if (employeeIds.length) {
    const employees = await tx.users.findMany({
      where: {
        empid: { in: employeeIds },
        company_id: companyId,
        is_active: "ACTIVE",
      },
      select: { empid: true, status: true },
    });
    const activeIds = new Set(
      employees
        .filter((employee) => employee.status?.toLowerCase() === "active")
        .map((employee) => employee.empid)
    );
    if (employeeIds.some((employeeId) => !activeIds.has(employeeId))) {
      throw new AppraisalServiceError(
        "Template applicability contains an inactive or out-of-company employee.",
        "INVALID_INPUT"
      );
    }
  }
}

function validateDateRange(start: Date, end: Date, label: string) {
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    end < start
  ) {
    throw new AppraisalServiceError(
      `${label} must be a valid date range.`,
      "INVALID_INPUT"
    );
  }
}

function parseEmployeeType(value: string): employees_employee_type | null {
  switch (value) {
    case "Full_time":
      return employees_employee_type.Full_time;
    case "Intern":
      return employees_employee_type.Intern;
    case "Contractor":
      return employees_employee_type.Contractor;
    default:
      return null;
  }
}
function parseManagerAssignmentsLoose(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new AppraisalServiceError("Manager assignments must be an object.", "INVALID_INPUT");
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== "string") continue;
    const emp = k.trim();
    const mgr = v.trim();
    if (emp && mgr) out[emp] = mgr;
  }
  return out;
}
async function assertCompanyActor(
  tx: Transaction,
  companyId: string,
  actorEmpid: string
) {
  const actor = await tx.users.findUnique({
    where: { empid: actorEmpid },
    select: { company_id: true },
  });
  if (!actor || actor.company_id !== companyId) {
    throw new AppraisalServiceError(
      "The actor must belong to the target company.",
      "FORBIDDEN"
    );
  }
}

async function isHigherRoleInTx(
  tx: Transaction,
  lowerEmpid: string,
  higherEmpid: string
): Promise<boolean> {
  if (lowerEmpid === higherEmpid) return false;

  const [lower, higher] = await Promise.all([
    tx.users.findUnique({
      where: { empid: lowerEmpid },
      select: { roleId: true },
    }),
    tx.users.findUnique({
      where: { empid: higherEmpid },
      select: { roleId: true },
    }),
  ]);

  if (!lower?.roleId || !higher?.roleId) return false;
  if (lower.roleId === higher.roleId) return false;

  // Walk upward from the previous reviewer's role.
  let current: number | null = lower.roleId;
  const seen = new Set<number>();

  while (current !== null && !seen.has(current)) {
    seen.add(current);

    const role = await tx.role.findUnique({
      where: { id: current },
      select: { parentId: true },
    });

    current = role?.parentId ?? null;

    if (current === higher.roleId) return true;
  }

  return false;
}

async function writeAuditLog(
  tx: Transaction,
  input: {
    appraisalId: number;
    actorEmpid: string;
    action: string;
    oldStatus?: AppraisalWorkflowStatus | null;
    newStatus?: AppraisalWorkflowStatus | null;
    details?: Prisma.InputJsonValue;
  }
) {
  await tx.appraisal_audit_log.create({
    data: {
      appraisal_id: input.appraisalId,
      actor_empid: input.actorEmpid,
      action: input.action,
      old_status: input.oldStatus ?? null,
      new_status: input.newStatus ?? null,
      details: input.details,
    },
  });
}
type ResolvedEmployee = {
  empid: string;
  name: string;
  position: string | null;
  role: string | null;
  roleId: number | null;
  status: string | null;
  is_active: string | null;
  employee_type: employees_employee_type | null;
};

async function resolveEligibleEmployees(
  tx: Transaction,
  cycle: {
    company_id: string;
    eligibility: Array<{ criterion: AppraisalCycleEligibilityType; value: string }>;
    template: {
      eligibility: Array<{ criterion: AppraisalCycleEligibilityType; value: string }>;
    };
  }
): Promise<ResolvedEmployee[]> {
  const userLevelRules = cycle.eligibility.filter(
    (r) => r.criterion !== AppraisalCycleEligibilityType.DEPARTMENT
  );
  const departmentIds = cycle.eligibility
    .filter((r) => r.criterion === AppraisalCycleEligibilityType.DEPARTMENT)
    .map((r) => Number(r.value));

  const departmentPositions = departmentIds.length
    ? await tx.positions.findMany({
        where: { department_id: { in: departmentIds } },
        select: { position_name: true },
      })
    : [];
  const departmentPositionNames = departmentPositions.map((p) => p.position_name);

  const roleNames = userLevelRules
    .filter((r) => r.criterion === AppraisalCycleEligibilityType.ROLE)
    .map((r) => r.value);
  const roleIdsByName = new Map(
    (
      await tx.role.findMany({
        where: { name: { in: roleNames } },
        select: { id: true, name: true },
      })
    ).map((r) => [r.name, r.id] as const)
  );

  const or: Prisma.usersWhereInput[] = [];
  for (const rule of userLevelRules) {
    if (rule.criterion === AppraisalCycleEligibilityType.EMPLOYEE) {
      or.push({ empid: rule.value });
    } else if (rule.criterion === AppraisalCycleEligibilityType.DESIGNATION) {
      or.push({ position: rule.value });
    } else if (rule.criterion === AppraisalCycleEligibilityType.EMPLOYEE_TYPE) {
      const t = parseEmployeeType(rule.value);
      if (t) or.push({ employee_type: t });
    } else if (rule.criterion === AppraisalCycleEligibilityType.ROLE) {
      const id = roleIdsByName.get(rule.value);
      if (id !== undefined) or.push({ roleId: id });
    }
  }
  if (departmentPositionNames.length) {
    or.push({ position: { in: departmentPositionNames } });
  }
  if (!or.length) return [];

  const employees = await tx.users.findMany({
    where: {
      AND: [
        { company_id: cycle.company_id, is_active: "ACTIVE" },
        { OR: or },
      ],
    },
    select: {
      empid: true,
      name: true,
      position: true,
      role: true,
      roleId: true,
      status: true,
      is_active: true,
      employee_type: true,
    },
  });

  if (!cycle.template.eligibility.length) return employees;

  const positions = await tx.positions.findMany({
    where: {
      position_name: {
        in: employees.map((e) => e.position).filter((p): p is string => Boolean(p)),
      },
    },
    select: { position_name: true, department_id: true },
  });
  const departmentsByPosition = new Map<string, Set<number | null>>();
  for (const position of positions) {
    const values = departmentsByPosition.get(position.position_name) ?? new Set<number | null>();
    values.add(position.department_id);
    departmentsByPosition.set(position.position_name, values);
  }

  const rbacRolesByName = new Map(
    (
      await tx.role.findMany({
        where: {
          name: {
            in: cycle.template.eligibility
              .filter((r) => r.criterion === AppraisalCycleEligibilityType.ROLE)
              .map((r) => r.value),
          },
        },
        select: { id: true, name: true },
      })
    ).map((r) => [r.name, r.id] as const)
  );

  const matchesTemplateEligibility = (employee: ResolvedEmployee) =>
    cycle.template.eligibility.some((rule) => {
      switch (rule.criterion) {
        case AppraisalCycleEligibilityType.EMPLOYEE:
          return employee.empid === rule.value;
        case AppraisalCycleEligibilityType.DEPARTMENT: {
          const ids = employee.position && departmentsByPosition.get(employee.position);
          return Boolean(ids?.size === 1 && ids.has(Number(rule.value)));
        }
        case AppraisalCycleEligibilityType.DESIGNATION:
          return employee.position === rule.value;
        case AppraisalCycleEligibilityType.EMPLOYEE_TYPE:
          return employee.employee_type === parseEmployeeType(rule.value);
        case AppraisalCycleEligibilityType.ROLE: {
          const id = rbacRolesByName.get(rule.value);
          return id !== undefined && employee.roleId === id;
        }
        default:
          return false;
      }
    });

  return employees.filter(matchesTemplateEligibility);
}

async function validateManagerAssignments(
  tx: Transaction,
  companyId: string,
  employees: ResolvedEmployee[],
  assignments: Map<string, string>
): Promise<void> {
  const missing = employees.filter((e) => !assignments.get(e.empid));
  if (missing.length) {
    throw new AppraisalServiceError(
      `Assign a manager reviewer to every eligible employee. ${missing.length} still need assignment.`,
      "INVALID_INPUT"
    );
  }
  if (employees.some((e) => assignments.get(e.empid) === e.empid)) {
    throw new AppraisalServiceError(
      "An employee cannot be assigned as their own manager reviewer.",
      "INVALID_INPUT"
    );
  }
  const managerIds = [...new Set(employees.map((e) => assignments.get(e.empid)!))];
  const managers = await tx.users.findMany({
    where: { empid: { in: managerIds }, company_id: companyId, is_active: "ACTIVE" },
    select: { empid: true },
  });
  const valid = new Set(managers.map((m) => m.empid));
  const bad = managerIds.filter((id) => !valid.has(id));
  if (bad.length) {
    throw new AppraisalServiceError(
      `These manager reviewers are inactive or out of company: ${bad.join(", ")}`,
      "INVALID_INPUT"
    );
  }
}

async function assertNoOverlappingAppraisals(
  tx: Transaction,
  cycle: { id: number; company_id: string; review_start: Date; review_end: Date },
  employeeIds: string[]
): Promise<void> {
  const conflicts = await tx.appraisal.findMany({
    where: {
      company_id: cycle.company_id,
      employee_id: { in: employeeIds },
      cycle_id: { not: cycle.id },
      cycle: {
        status: { not: AppraisalCycleStatus.CANCELLED },
        review_start: { lte: cycle.review_end },
        review_end: { gte: cycle.review_start },
      },
    },
    select: { employee_id: true, cycle: { select: { name: true } } },
  });
  if (conflicts.length) {
    const names = [...new Set(conflicts.map((c) => c.cycle.name))];
    throw new AppraisalServiceError(
      `Some eligible employees already have overlapping appraisals in: ${names.join(", ")}.`,
      "CONFLICT"
    );
  }
}

async function assertCyclePublishable(
  tx: Transaction,
  cycle: {
    company_id: string;
    eligibility: Array<unknown>;
    self_assessment_deadline: Date | null;
    manager_review_deadline: Date | null;
    template: {
      status: string;
      company_id: string;
      ratingScale: { company_id: string; bands: Array<unknown> };
      sections: Array<{ kpis: Array<{ weight: Prisma.Decimal }> }>;  
    };
  }
): Promise<void> {
  if (!cycle.self_assessment_deadline || !cycle.manager_review_deadline) {
    throw new AppraisalServiceError(
      "Set both assessment deadlines before submitting or publishing.",
      "INVALID_INPUT"
    );
  }
  if (
    cycle.template.status !== "ACTIVE" ||
    cycle.template.company_id !== cycle.company_id ||
    cycle.template.ratingScale.company_id !== cycle.company_id ||
    cycle.template.ratingScale.bands.length === 0
  ) {
    throw new AppraisalServiceError(
      "The cycle needs an active same-company template with a configured rating scale.",
      "INVALID_STATE"
    );
  }
  if (cycle.eligibility.length === 0) {
    throw new AppraisalServiceError(
      "Select at least one eligible employee or group.",
      "INVALID_INPUT"
    );
  }
  validateAppraisalKpiWeights(
    cycle.template.sections.flatMap((s) => s.kpis.map((k) => k.weight))
  );
}

async function replaceCycleAssignments(
  tx: Transaction,
  cycleId: number,
  assignedBy: string,
  managerAssignments: Record<string, string> | undefined
): Promise<void> {
  await tx.appraisal_cycle_assignment.deleteMany({ where: { cycle_id: cycleId } });
  const entries = Object.entries(managerAssignments ?? {})
    .map(([emp, mgr]) => [emp.trim(), mgr.trim()] as const)
    .filter(([emp, mgr]) => emp && mgr);
  if (!entries.length) return;
  await tx.appraisal_cycle_assignment.createMany({
    data: entries.map(([employee_id, manager_id]) => ({
      cycle_id: cycleId,
      employee_id,
      manager_id,
      assigned_by: assignedBy,
    })),
    skipDuplicates: true,
  });
}
export async function createAppraisalRatingScale(input: {
  companyId: string;
  actorEmpid: string;
  name: string;
  code: string;
  description?: string | null;
  bands: Array<{
    value: number;
    label: string;
    description?: string | null;
  }>;
}) {
  const code = input.code.trim();
  const name = input.name.trim();
  const values = input.bands.map((band) => band.value);
  if (!name || !code || input.bands.length === 0) {
    throw new AppraisalServiceError(
      "A rating scale name, code, and at least one band are required.",
      "INVALID_INPUT"
    );
  }
  if (
    new Set(values).size !== values.length ||
    input.bands.some(
      (band) =>
        !Number.isFinite(band.value) ||
        band.value <= 0 ||
        band.value > 100 ||
        !band.label.trim()
    )
  ) {
    throw new AppraisalServiceError(
      "Rating bands require unique numeric values and non-empty labels.",
      "INVALID_INPUT"
    );
  }

  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const duplicate = await tx.appraisal_rating_scale.findFirst({
      where: { company_id: input.companyId, code },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppraisalServiceError(
        "A rating scale with this code already exists.",
        "CONFLICT"
      );
    }
    return tx.appraisal_rating_scale.create({
      data: {
        company_id: input.companyId,
        name,
        code,
        description: input.description?.trim() || null,
        bands: {
          create: input.bands.map((band) => ({
            rating_value: new Prisma.Decimal(band.value),
            label: band.label.trim(),
            description: band.description?.trim() || null,
          })),
        },
      },
      include: { bands: true },
    });
  });
}

export async function createAppraisalTemplate(input: AppraisalTemplateDefinition) {
  const { name, code, eligibility } = validateTemplateDefinition(input);
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    await assertTemplateEligibilityOptions(tx, input.companyId, eligibility);
    const ratingScale = await tx.appraisal_rating_scale.findFirst({
      where: {
        id: input.ratingScaleId,
        company_id: input.companyId,
      },
      include: { bands: true },
    });
    if (!ratingScale) {
      throw new AppraisalServiceError(
        "The rating scale was not found in this company.",
        "NOT_FOUND"
      );
    }
    if (ratingScale.bands.length === 0) {
      throw new AppraisalServiceError(
        "The rating scale must contain at least one band.",
        "INVALID_INPUT"
      );
    }

    const latestVersion = await tx.appraisal_template.findFirst({
      where: { company_id: input.companyId, code },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const template = await tx.appraisal_template.create({
      data: {
        company_id: input.companyId,
        rating_scale_id: ratingScale.id,
        name,
        code,
        version: (latestVersion?.version ?? 0) + 1,
        description: input.description?.trim() || null,
        created_by: input.actorEmpid,
        sections: { create: templateSectionsCreateData(input.sections) },
        eligibility: {
          create: templateEligibilityCreateData(eligibility),
        },
      },
      include: {
        sections: { include: { kpis: true } },
        ratingScale: { include: { bands: true } },
      },
    });
    return template;
  });
}

export async function updateAppraisalTemplate(
  input: AppraisalTemplateDefinition & { templateId: number }
) {
  const { name, code, eligibility } = validateTemplateDefinition(input);
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    await assertTemplateEligibilityOptions(tx, input.companyId, eligibility);
    const existing = await tx.appraisal_template.findFirst({
      where: { id: input.templateId, company_id: input.companyId },
      include: { _count: { select: { cycles: true, appraisals: true } } },
    });
    if (!existing) {
      throw new AppraisalServiceError("Appraisal template not found.", "NOT_FOUND");
    }

    const ratingScale = await tx.appraisal_rating_scale.findFirst({
      where: { id: input.ratingScaleId, company_id: input.companyId },
      select: { id: true },
    });
    if (!ratingScale) {
      throw new AppraisalServiceError(
        "The rating scale was not found in this company.",
        "NOT_FOUND"
      );
    }

    if (existing.status === "DRAFT" && existing._count.appraisals === 0) {
      const sections = await tx.appraisal_template_section.findMany({
        where: { template_id: existing.id },
        select: { id: true },
      });
      if (sections.length) {
        await tx.appraisal_kpi.deleteMany({
          where: { section_id: { in: sections.map((section) => section.id) } },
        });
        await tx.appraisal_template_section.deleteMany({
          where: { id: { in: sections.map((section) => section.id) } },
        });
      }
      await tx.appraisal_template_eligibility.deleteMany({
        where: { template_id: existing.id },
      });
      return tx.appraisal_template.update({
        where: { id: existing.id },
        data: {
          rating_scale_id: ratingScale.id,
          name,
          code,
          description: input.description?.trim() || null,
          sections: { create: templateSectionsCreateData(input.sections) },
          eligibility: { create: templateEligibilityCreateData(eligibility) },
        },
        include: {
          sections: { include: { kpis: true } },
          ratingScale: { include: { bands: true } },
          eligibility: true,
        },
      });
    }

    const latestVersion = await tx.appraisal_template.findFirst({
      where: { company_id: input.companyId, code },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    return tx.appraisal_template.create({
      data: {
        company_id: input.companyId,
        rating_scale_id: ratingScale.id,
        name,
        code,
        version: (latestVersion?.version ?? 0) + 1,
        description: input.description?.trim() || null,
        created_by: input.actorEmpid,
        sections: { create: templateSectionsCreateData(input.sections) },
        eligibility: { create: templateEligibilityCreateData(eligibility) },
      },
      include: {
        sections: { include: { kpis: true } },
        ratingScale: { include: { bands: true } },
        eligibility: true,
      },
    });
  });
}

export async function activateAppraisalTemplate(input: {
  templateId: number;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    const template = await tx.appraisal_template.findUnique({
      where: { id: input.templateId },
      include: {
        sections: { include: { kpis: true } },
        ratingScale: { include: { bands: true } },
      },
    });
    if (!template) {
      throw new AppraisalServiceError(
        "Appraisal template not found.",
        "NOT_FOUND"
      );
    }
    await assertCompanyActor(tx, template.company_id, input.actorEmpid);
    if (template.status !== "DRAFT") {
      throw new AppraisalServiceError(
        "Only a draft template can be activated.",
        "INVALID_STATE"
      );
    }
    validateAppraisalKpiWeights(
      template.sections.flatMap((section) =>
        section.kpis.map((kpi) => kpi.weight)
      )
    );
    if (
      template.ratingScale.company_id !== template.company_id ||
      template.ratingScale.bands.length === 0
    ) {
      throw new AppraisalServiceError(
        "The template needs a same-company rating scale with rating bands.",
        "INVALID_STATE"
      );
    }
    const update = await tx.appraisal_template.updateMany({
      where: { id: template.id, status: "DRAFT" },
      data: { status: "ACTIVE" },
    });
    if (update.count !== 1) {
      throw new AppraisalServiceError(
        "The template changed while being activated.",
        "CONFLICT"
      );
    }
    return tx.appraisal_template.findUniqueOrThrow({
      where: { id: template.id },
    });
  });
}

export async function createAppraisalCycle(input: {
  companyId: string;
  actorEmpid: string;
  templateId: number;
  name: string;
  description?: string | null;
  cycleType?: AppraisalCycleType;
  reviewStart: Date;
  reviewEnd: Date;
  opensAt?: Date | null;
  closesAt?: Date | null;
  selfAssessmentDeadline?: Date | null;
  managerReviewDeadline?: Date | null;
  requiresDepartmentHeadReview?: boolean;
  eligibility?: Array<{ criterion: AppraisalCycleEligibilityType; value: string }>;
  managerAssignments?: Record<string, string>;
}) {
  const name = input.name.trim();
  if (!name) {
    throw new AppraisalServiceError("An appraisal cycle name is required.", "INVALID_INPUT");
  }
  validateDateRange(input.reviewStart, input.reviewEnd, "Review period");
  if (
    (input.selfAssessmentDeadline && input.selfAssessmentDeadline < input.reviewStart) ||
    (input.managerReviewDeadline && input.managerReviewDeadline < input.reviewStart) ||
    (input.selfAssessmentDeadline && input.managerReviewDeadline &&
      input.managerReviewDeadline < input.selfAssessmentDeadline)
  ) {
    throw new AppraisalServiceError(
      "Assessment deadlines cannot precede the appraisal start date, and manager review cannot precede self-assessment.",
      "INVALID_INPUT"
    );
  }
  if (input.opensAt && input.closesAt) {
    validateDateRange(input.opensAt, input.closesAt, "Appraisal window");
  }
  const eligibility = normalizeCycleEligibility(input.eligibility ?? []);

  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const template = await tx.appraisal_template.findFirst({
      where: { id: input.templateId, company_id: input.companyId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!template) {
      throw new AppraisalServiceError(
        "An active template in this company is required.",
        "INVALID_STATE"
      );
    }
    const cycle = await tx.appraisal_cycle.create({
      data: {
        company_id: input.companyId,
        template_id: template.id,
        name,
        description: input.description?.trim() || null,
        cycle_type: input.cycleType ?? AppraisalCycleType.ANNUAL,
        review_start: input.reviewStart,
        review_end: input.reviewEnd,
        opens_at: input.opensAt ?? null,
        closes_at: input.closesAt ?? null,
        self_assessment_deadline: input.selfAssessmentDeadline ?? null,
        manager_review_deadline: input.managerReviewDeadline ?? null,
        requires_department_head_review: input.requiresDepartmentHeadReview ?? false,
        created_by: input.actorEmpid,
      },
    });
    if (eligibility.length) {
      await tx.appraisal_cycle_eligibility.createMany({
        data: eligibility.map((rule) => ({ cycle_id: cycle.id, ...rule })),
      });
    }
    await replaceCycleAssignments(tx, cycle.id, input.actorEmpid, input.managerAssignments);
    return cycle;
  });
}

function normalizeCycleEligibility(
  rules: Array<{ criterion: AppraisalCycleEligibilityType; value: string }>
) {
  const normalized = rules.map((rule) => ({
    criterion: rule.criterion,
    value: rule.value.trim(),
  }));
  if (normalized.some((rule) => !rule.value)) {
    throw new AppraisalServiceError(
      "Eligibility values cannot be empty.",
      "INVALID_INPUT"
    );
  }
  if (
    new Set(normalized.map((rule) => `${rule.criterion}:${rule.value}`)).size !==
    normalized.length
  ) {
    throw new AppraisalServiceError(
      "Duplicate eligibility rules are not allowed.",
      "INVALID_INPUT"
    );
  }
  return normalized;
}

export async function updateDraftAppraisalCycle(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
  templateId: number;
  name: string;
  description?: string | null;
  cycleType: AppraisalCycleType;
  reviewStart: Date;
  reviewEnd: Date;
  opensAt?: Date | null;
  closesAt?: Date | null;
  selfAssessmentDeadline?: Date | null;
  managerReviewDeadline?: Date | null;
  requiresDepartmentHeadReview?: boolean;
  eligibility: Array<{ criterion: AppraisalCycleEligibilityType; value: string }>;
  managerAssignments?: Record<string, string>;
}) {
  const name = input.name.trim();
  if (!name) {
    throw new AppraisalServiceError("An appraisal cycle name is required.", "INVALID_INPUT");
  }
  validateDateRange(input.reviewStart, input.reviewEnd, "Review period");
  if (
    (input.selfAssessmentDeadline && input.selfAssessmentDeadline < input.reviewStart) ||
    (input.managerReviewDeadline && input.managerReviewDeadline < input.reviewStart) ||
    (input.selfAssessmentDeadline && input.managerReviewDeadline &&
      input.managerReviewDeadline < input.selfAssessmentDeadline)
  ) {
    throw new AppraisalServiceError(
      "Assessment deadlines cannot precede the appraisal start date, and manager review cannot precede self-assessment.",
      "INVALID_INPUT"
    );
  }
  if (input.opensAt && input.closesAt) {
    validateDateRange(input.opensAt, input.closesAt, "Appraisal window");
  }
  const eligibility = normalizeCycleEligibility(input.eligibility);

  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
      include: { _count: { select: { appraisals: true } } },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    if (cycle.status !== AppraisalCycleStatus.DRAFT || cycle._count.appraisals) {
      throw new AppraisalServiceError(
        "Only a draft cycle without appraisal records can be edited.",
        "INVALID_STATE"
      );
    }
    const template = await tx.appraisal_template.findFirst({
      where: { id: input.templateId, company_id: input.companyId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!template) {
      throw new AppraisalServiceError(
        "An active template in this company is required.",
        "INVALID_STATE"
      );
    }
    await tx.appraisal_cycle_eligibility.deleteMany({ where: { cycle_id: cycle.id } });
    if (eligibility.length) {
      await tx.appraisal_cycle_eligibility.createMany({
        data: eligibility.map((rule) => ({ cycle_id: cycle.id, ...rule })),
      });
    }
    await replaceCycleAssignments(tx, cycle.id, input.actorEmpid, input.managerAssignments);
    return tx.appraisal_cycle.update({
      where: { id: cycle.id },
      data: {
        template_id: template.id,
        name,
        description: input.description?.trim() || null,
        cycle_type: input.cycleType,
        review_start: input.reviewStart,
        review_end: input.reviewEnd,
        opens_at: input.opensAt ?? null,
        closes_at: input.closesAt ?? null,
        self_assessment_deadline: input.selfAssessmentDeadline ?? null,
        manager_review_deadline: input.managerReviewDeadline ?? null,
        requires_department_head_review: input.requiresDepartmentHeadReview ?? false,
      },
    });
  });
}


export async function publishAppraisalCycle(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
      include: {
        eligibility: true,
        assignments: true,
        template: {
          include: {
            sections: { include: { kpis: true } },
            ratingScale: { include: { bands: true } },
            eligibility: true,
          },
        },
      },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    await assertCompanyActor(tx, cycle.company_id, input.actorEmpid);
    if (cycle.status !== AppraisalCycleStatus.OPEN) {
      throw new AppraisalServiceError(
        "Only an approved (OPEN) cycle can be published.",
        "INVALID_STATE"
      );
    }

    await assertCyclePublishable(tx, cycle);

    const eligible = await resolveEligibleEmployees(tx, cycle);
    if (!eligible.length) {
      throw new AppraisalServiceError(
        "No active employees match this cycle's eligibility rules.",
        "INVALID_INPUT"
      );
    }

    const assignmentMap = new Map(
      cycle.assignments.map((a) => [a.employee_id, a.manager_id])
    );
    await validateManagerAssignments(tx, cycle.company_id, eligible, assignmentMap);
    await assertNoOverlappingAppraisals(tx, cycle, eligible.map((e) => e.empid));

    for (const employee of eligible) {
      const managerEmpid = assignmentMap.get(employee.empid)!;
      const appraisal = await tx.appraisal.create({
        data: {
          company_id: cycle.company_id,
          cycle_id: cycle.id,
          template_id: cycle.template_id,
          employee_id: employee.empid,
          created_by: input.actorEmpid,
          employee_name_snapshot: employee.name,
          employee_position_snapshot: employee.position,
          employee_role_snapshot: employee.role,
          assessments: {
            create: [
              {
                assessment_type: AppraisalAssessmentType.SELF,
                reviewer_empid: employee.empid,
                assigned_by: input.actorEmpid,
              },
              {
                assessment_type: AppraisalAssessmentType.MANAGER,
                reviewer_empid: managerEmpid,
                assigned_by: input.actorEmpid,
              },
            ],
          },
        },
      });
      await writeAuditLog(tx, {
        appraisalId: appraisal.id,
        actorEmpid: input.actorEmpid,
        action: "CYCLE_PUBLISHED",
        details: { cycleId: cycle.id },
      });
      await notifyAppraisalUser(tx, {
        eventKey: `self-assessment-pending:${appraisal.id}`,
        recipientEmpid: employee.empid,
        title: "Self-assessment pending",
        message: `Your self-assessment for ${cycle.name} is ready. Submit it by the cycle deadline.`,
        url: "/employee/appraisals/self",
      });
    }

    const updated = await tx.appraisal_cycle.updateMany({
      where: { id: cycle.id, status: AppraisalCycleStatus.OPEN },
      data: { status: AppraisalCycleStatus.IN_PROGRESS },
    });
    if (updated.count !== 1) {
      throw new AppraisalServiceError("The cycle changed while being published.", "CONFLICT");
    }

    await notifyAppraisalPermissionHolders(tx, {
      companyId: input.companyId,
      permission: PERMISSION_KEYS.APPRAISAL_MANAGE_CYCLES,
      eventKey: `cycle-published:${cycle.id}`,
      title: "Appraisal cycle published",
      message: `${cycle.name} has been published to ${eligible.length} eligible employees.`,
      url: "/appraisals/cycles",
    });

    return tx.appraisal_cycle.findUniqueOrThrow({
      where: { id: cycle.id },
      include: { _count: { select: { appraisals: true } } },
    });
  });
}

export async function submitCycleForApproval(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
      include: {
        eligibility: true,
        assignments: true,
        template: {
          include: {
            sections: { include: { kpis: true } },
            ratingScale: { include: { bands: true } },
            eligibility: true,
          },
        },
      },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    if (cycle.status !== AppraisalCycleStatus.DRAFT) {
      throw new AppraisalServiceError(
        "Only a draft cycle can be submitted for approval.",
        "INVALID_STATE"
      );
    }

    await assertCyclePublishable(tx, cycle);

    const eligible = await resolveEligibleEmployees(tx, cycle);
    if (!eligible.length) {
      throw new AppraisalServiceError(
        "No active employees match this cycle's eligibility rules.",
        "INVALID_INPUT"
      );
    }

    const assignmentMap = new Map(
      cycle.assignments.map((a) => [a.employee_id, a.manager_id])
    );
    await validateManagerAssignments(tx, cycle.company_id, eligible, assignmentMap);

    return tx.appraisal_cycle.update({
      where: { id: cycle.id },
      data: { status: AppraisalCycleStatus.PENDING_APPROVAL, rejection_reason: null },
    });
  });
}
export async function approveCycle(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
    });
    if (!cycle) throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    if (cycle.status !== AppraisalCycleStatus.PENDING_APPROVAL) {
      throw new AppraisalServiceError(
        "Only a cycle pending approval can be approved.",
        "INVALID_STATE"
      );
    }
    return tx.appraisal_cycle.update({
      where: { id: cycle.id },
      data: {
        status: AppraisalCycleStatus.OPEN,  
        rejection_reason: null,
      },
    });
  });
}

export async function rejectCycle(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
  reason: string;
}) {
  if (!input.reason.trim()) {
    throw new AppraisalServiceError("A rejection reason is required.", "INVALID_INPUT");
  }
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
    });
    if (!cycle) throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    if (cycle.status !== AppraisalCycleStatus.PENDING_APPROVAL) {
      throw new AppraisalServiceError("Only a cycle pending approval can be rejected.", "INVALID_STATE");
    }
    return tx.appraisal_cycle.update({
      where: { id: cycle.id },
      data: { status: AppraisalCycleStatus.DRAFT, rejection_reason: input.reason.trim() },
    });
  });
}

export async function closeAppraisalCycle(input: {
  cycleId: number;
  companyId: string;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    await assertCompanyActor(tx, input.companyId, input.actorEmpid);
    const cycle = await tx.appraisal_cycle.findFirst({
      where: { id: input.cycleId, company_id: input.companyId },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    if (
      cycle.status !== AppraisalCycleStatus.OPEN &&
      cycle.status !== AppraisalCycleStatus.IN_PROGRESS
    ) {
      throw new AppraisalServiceError(
        "Only a published cycle can be closed.",
        "INVALID_STATE"
      );
    }
    return tx.appraisal_cycle.update({
      where: { id: cycle.id },
      data: { status: AppraisalCycleStatus.CLOSED },
      include: { _count: { select: { appraisals: true } } },
    });
  });
}

export async function openAppraisalCycle(input: {
  cycleId: number;
  actorEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    const cycle = await tx.appraisal_cycle.findUnique({
      where: { id: input.cycleId },
      include: {
        template: {
          include: {
            sections: { include: { kpis: true } },
            ratingScale: { include: { bands: true } },
          },
        },
      },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    await assertCompanyActor(tx, cycle.company_id, input.actorEmpid);
    if (
      cycle.status !== AppraisalCycleStatus.DRAFT ||
      cycle.template.status !== "ACTIVE" ||
      cycle.template.company_id !== cycle.company_id ||
      cycle.template.ratingScale.company_id !== cycle.company_id
    ) {
      throw new AppraisalServiceError(
        "Only a draft cycle using an active same-company template can be opened.",
        "INVALID_STATE"
      );
    }
    validateAppraisalKpiWeights(
      cycle.template.sections.flatMap((section) =>
        section.kpis.map((kpi) => kpi.weight)
      )
    );
    if (cycle.template.ratingScale.bands.length === 0) {
      throw new AppraisalServiceError(
        "The cycle's rating scale has no configured bands.",
        "INVALID_STATE"
      );
    }

    const update = await tx.appraisal_cycle.updateMany({
      where: { id: cycle.id, status: AppraisalCycleStatus.DRAFT },
      data: { status: AppraisalCycleStatus.OPEN },
    });
    if (update.count !== 1) {
      throw new AppraisalServiceError(
        "The cycle changed while being opened.",
        "CONFLICT"
      );
    }
    return tx.appraisal_cycle.findUniqueOrThrow({
      where: { id: cycle.id },
    });
  });
}

export async function createEmployeeAppraisal(input: {
  cycleId: number;
  employeeEmpid: string;
  managerEmpid: string;
  createdByEmpid: string;
}) {
  if (input.employeeEmpid === input.managerEmpid) {
    throw new AppraisalServiceError(
      "An employee cannot be assigned as their own manager reviewer.",
      "INVALID_INPUT"
    );
  }

  return prisma.$transaction(async (tx) => {
    const cycle = await tx.appraisal_cycle.findUnique({
      where: { id: input.cycleId },
      include: {
        template: {
          include: {
            sections: { include: { kpis: true } },
            ratingScale: { include: { bands: true } },
          },
        },
      },
    });
    if (!cycle) {
      throw new AppraisalServiceError("Appraisal cycle not found.", "NOT_FOUND");
    }
    if (
      cycle.status !== AppraisalCycleStatus.OPEN &&
      cycle.status !== AppraisalCycleStatus.IN_PROGRESS
    ) {
      throw new AppraisalServiceError(
        "Appraisals can only be created for an open cycle.",
        "INVALID_STATE"
      );
    }
    const now = new Date();
    if (
      (cycle.opens_at && now < cycle.opens_at) ||
      (cycle.closes_at && now > cycle.closes_at)
    ) {
      throw new AppraisalServiceError(
        "The appraisal cycle is outside its submission window.",
        "INVALID_STATE"
      );
    }
    if (cycle.template.status !== "ACTIVE") {
      throw new AppraisalServiceError(
        "The cycle's appraisal template is not active.",
        "INVALID_STATE"
      );
    }
    if (
      cycle.template.company_id !== cycle.company_id ||
      cycle.template.ratingScale.company_id !== cycle.company_id
    ) {
      throw new AppraisalServiceError(
        "The cycle, template, and rating scale must belong to the same company.",
        "INVALID_STATE"
      );
    }

    const kpis = cycle.template.sections.flatMap((section) => section.kpis);
    validateAppraisalKpiWeights(kpis.map((kpi) => kpi.weight));
    if (cycle.template.ratingScale.bands.length === 0) {
      throw new AppraisalServiceError(
        "The appraisal template has no configured rating bands.",
        "INVALID_INPUT"
      );
    }

    const employeeIds = [
      input.employeeEmpid,
      input.managerEmpid,
      input.createdByEmpid,
    ];
    const users = await tx.users.findMany({
      where: { empid: { in: [...new Set(employeeIds)] } },
      select: {
        empid: true,
        name: true,
        position: true,
        company_id: true,
        role: true,
        is_active: true,
        status: true,
      },
    });
    const userByEmpid = new Map(users.map((user) => [user.empid, user]));
    const employee = userByEmpid.get(input.employeeEmpid);
    const manager = userByEmpid.get(input.managerEmpid);
    const creator = userByEmpid.get(input.createdByEmpid);

    if (!employee || !manager || !creator) {
      throw new AppraisalServiceError(
        "The employee, manager reviewer, or creator does not exist.",
        "NOT_FOUND"
      );
    }
    if (
      employee.company_id !== cycle.company_id ||
      manager.company_id !== cycle.company_id ||
      creator.company_id !== cycle.company_id
    ) {
      throw new AppraisalServiceError(
        "The employee, reviewer, creator, and cycle must belong to the same company.",
        "FORBIDDEN"
      );
    }
    if (
      employee.is_active !== "ACTIVE" ||
      manager.is_active !== "ACTIVE" ||
      employee.status?.toLowerCase() === "inactive" ||
      manager.status?.toLowerCase() === "inactive"
    ) {
      throw new AppraisalServiceError(
        "The employee and manager reviewer must be active.",
        "INVALID_STATE"
      );
    }

    const appraisal = await tx.appraisal.create({
      data: {
        company_id: cycle.company_id,
        cycle_id: cycle.id,
        template_id: cycle.template_id,
        employee_id: employee.empid,
        created_by: creator.empid,
        employee_name_snapshot: employee.name,
        employee_position_snapshot: employee.position,
        employee_role_snapshot: employee.role,
        status: AppraisalWorkflowStatus.SELF_ASSESSMENT,
        acknowledgment_status: AppraisalAcknowledgmentStatus.PENDING,
        payroll_implementation_status:
          AppraisalPayrollImplementationStatus.NOT_REQUIRED,
        assessments: {
          create: [
            {
              assessment_type: AppraisalAssessmentType.SELF,
              reviewer_empid: employee.empid,
              assigned_by: creator.empid,
            },
            {
              assessment_type: AppraisalAssessmentType.MANAGER,
              reviewer_empid: manager.empid,
              assigned_by: creator.empid,
            },
          ],
        },
      },
    });

    await writeAuditLog(tx, {
      appraisalId: appraisal.id,
      actorEmpid: creator.empid,
      action: "CREATED",
      newStatus: AppraisalWorkflowStatus.SELF_ASSESSMENT,
      details: {
        cycleId: cycle.id,
        templateId: cycle.template_id,
        managerEmpid: manager.empid,
      },
    });

    return appraisal;
  });
}

export async function saveAppraisalAssessment(input: {
  appraisalId: number;
  reviewerEmpid: string;
  companyId: string;
  overallComment?: string | null;
  achievements?: string | null;
  completedGoals?: string | null;
  strengths?: string | null;
  improvementAreas?: string | null;
  developmentRecommendations?: string | null;
  promotionRecommendation?: string | null;
  salaryIncrementRecommendation?: string | null;
  ratings: Array<{
    kpiId: number;
    rating: number;
    comment?: string | null;
  }>;
  submit?: boolean;
}) {
  if (new Set(input.ratings.map((rating) => rating.kpiId)).size !== input.ratings.length) {
    throw new AppraisalServiceError(
      "A KPI may only be rated once in an assessment.",
      "INVALID_INPUT"
    );
  }

  return prisma.$transaction(async (tx) => {
    const assessment = await tx.appraisal_assessment.findFirst({
      where: {
        appraisal_id: input.appraisalId,
        reviewer_empid: input.reviewerEmpid,
        appraisal: { company_id: input.companyId },
      },
      include: {
        appraisal: {
          include: {
            cycle: true,
            template: {
              include: {
                sections: { include: { kpis: true } },
                ratingScale: { include: { bands: true } },
              },
            },
          },
        },
        ratings: true,
      },
    });
    if (!assessment) {
      throw new AppraisalServiceError(
        "The appraisal assessment assignment was not found.",
        "NOT_FOUND"
      );
    }
    if (
      assessment.assessment_type === AppraisalAssessmentType.MANAGER &&
      assessment.appraisal.employee_id === input.reviewerEmpid
    ) {
      throw new AppraisalServiceError(
        "An employee cannot evaluate or approve their own appraisal.",
        "FORBIDDEN"
      );
    }
    if (
      assessment.assessment_type === AppraisalAssessmentType.SELF &&
      assessment.appraisal.employee_id === input.reviewerEmpid &&
      assessment.appraisal.status === AppraisalWorkflowStatus.RETURNED &&
      assessment.appraisal.returned_to === AppraisalReturnTarget.EMPLOYEE &&
      assessment.status === AppraisalAssessmentStatus.SUBMITTED
    ) {
      const now = new Date();
      const selfDeadline = assessment.appraisal.cycle.self_assessment_deadline;
      if (selfDeadline) {
        const deadlineEnd = new Date(selfDeadline);
        deadlineEnd.setUTCHours(23, 59, 59, 999);
        if (now > deadlineEnd) {
          throw new AppraisalServiceError(
            "The self-assessment deadline has passed.",
            "INVALID_STATE"
          );
        }
      }
      await tx.appraisal_assessment.update({
        where: { id: assessment.id },
        data: {
          status: AppraisalAssessmentStatus.DRAFT,
          submitted_at: null,
          overall_rating: null,
        },
      });
      const reopened = await tx.appraisal.updateMany({
        where: {
          id: assessment.appraisal_id,
          employee_id: input.reviewerEmpid,
          status: AppraisalWorkflowStatus.RETURNED,
          returned_to: AppraisalReturnTarget.EMPLOYEE,
        },
        data: {
          status: AppraisalWorkflowStatus.SELF_ASSESSMENT,
          current_approval_stage: null,
          returned_to: null,
        },
      });
      if (reopened.count !== 1) {
        throw new AppraisalServiceError(
          "The appraisal changed while the returned self-assessment was being reopened.",
          "CONFLICT"
        );
      }
      await writeAuditLog(tx, {
        appraisalId: assessment.appraisal_id,
        actorEmpid: input.reviewerEmpid,
        action: "SELF_ASSESSMENT_REOPENED",
        oldStatus: AppraisalWorkflowStatus.RETURNED,
        newStatus: AppraisalWorkflowStatus.SELF_ASSESSMENT,
        details: { assessmentId: assessment.id },
      });
      assessment.status = AppraisalAssessmentStatus.DRAFT;
      assessment.appraisal.status = AppraisalWorkflowStatus.SELF_ASSESSMENT;
      assessment.appraisal.returned_to = null;
      assessment.appraisal.current_approval_stage = null;
      const managerAssessment = await tx.appraisal_assessment.findFirst({
        where: {
          appraisal_id: assessment.appraisal_id,
          assessment_type: AppraisalAssessmentType.MANAGER,
        },
        select: { id: true },
      });
      if (managerAssessment) {
        await tx.appraisal_kpi_rating.deleteMany({
          where: { assessment_id: managerAssessment.id },
        });
        await tx.appraisal_assessment.update({
          where: { id: managerAssessment.id },
          data: {
            status: AppraisalAssessmentStatus.DRAFT,
            submitted_at: null,
            overall_rating: null,
            overall_comment: null,
            strengths: null,
            improvement_areas: null,
            development_recommendations: null,
            promotion_recommendation: null,
            salary_increment_recommendation: null,
          },
        });
      }
    }
    if (
      assessment.assessment_type === AppraisalAssessmentType.MANAGER &&
      assessment.appraisal.status === AppraisalWorkflowStatus.RETURNED &&
      assessment.appraisal.returned_to === AppraisalReturnTarget.MANAGER &&
      assessment.status === AppraisalAssessmentStatus.SUBMITTED
    ) {
      const now = new Date();
      const managerDeadline = assessment.appraisal.cycle.manager_review_deadline;
      if (managerDeadline) {
        const deadlineEnd = new Date(managerDeadline);
        deadlineEnd.setUTCHours(23, 59, 59, 999);
        if (now > deadlineEnd) {
          throw new AppraisalServiceError(
            "The manager-review deadline has passed.",
            "INVALID_STATE"
          );
        }
      }
      await tx.appraisal_assessment.update({
        where: { id: assessment.id },
        data: {
          status: AppraisalAssessmentStatus.DRAFT,
          submitted_at: null,
          overall_rating: null,
        },
      });
      const reopened = await tx.appraisal.updateMany({
        where: {
          id: assessment.appraisal_id,
          company_id: input.companyId,
          status: AppraisalWorkflowStatus.RETURNED,
          returned_to: AppraisalReturnTarget.MANAGER,
        },
        data: {
          status: AppraisalWorkflowStatus.MANAGER_ASSESSMENT,
          current_approval_stage: null,
          returned_to: null,
        },
      });
      if (reopened.count !== 1) {
        throw new AppraisalServiceError(
          "The appraisal changed while the returned manager evaluation was being reopened.",
          "CONFLICT"
        );
      }
      await writeAuditLog(tx, {
        appraisalId: assessment.appraisal_id,
        actorEmpid: input.reviewerEmpid,
        action: "MANAGER_ASSESSMENT_REOPENED",
        oldStatus: AppraisalWorkflowStatus.RETURNED,
        newStatus: AppraisalWorkflowStatus.MANAGER_ASSESSMENT,
        details: { assessmentId: assessment.id },
      });
      assessment.status = AppraisalAssessmentStatus.DRAFT;
      assessment.appraisal.status = AppraisalWorkflowStatus.MANAGER_ASSESSMENT;
      assessment.appraisal.returned_to = null;
      assessment.appraisal.current_approval_stage = null;
    }
    if (
      assessment.appraisal.cycle.status !== AppraisalCycleStatus.OPEN &&
      assessment.appraisal.cycle.status !== AppraisalCycleStatus.IN_PROGRESS
    ) {
      throw new AppraisalServiceError(
        "Assessments cannot be changed after the appraisal cycle is closed.",
        "INVALID_STATE"
      );
    }
    if (assessment.status !== AppraisalAssessmentStatus.DRAFT) {
      throw new AppraisalServiceError(
        "A submitted assessment cannot be changed.",
        "INVALID_STATE"
      );
    }

    const expectedStatus =
      assessment.assessment_type === AppraisalAssessmentType.SELF
        ? AppraisalWorkflowStatus.SELF_ASSESSMENT
        : AppraisalWorkflowStatus.MANAGER_ASSESSMENT;
    if (assessment.appraisal.status !== expectedStatus) {
      throw new AppraisalServiceError(
        "The appraisal is not at this assessment stage.",
        "INVALID_STATE"
      );
    }
    const deadline =
      assessment.assessment_type === AppraisalAssessmentType.SELF
        ? assessment.appraisal.cycle.self_assessment_deadline
        : assessment.appraisal.cycle.manager_review_deadline;
    if (deadline) {
      const deadlineEnd = new Date(deadline);
      deadlineEnd.setUTCHours(23, 59, 59, 999);
      if (new Date() > deadlineEnd) {
        throw new AppraisalServiceError(
          "The assessment deadline has passed.",
          "INVALID_STATE"
        );
      }
    }

    const templateKpis = assessment.appraisal.template.sections.flatMap(
      (section) => section.kpis
    );
    validateAppraisalKpiWeights(templateKpis.map((kpi) => kpi.weight));
    const kpiById = new Map(templateKpis.map((kpi) => [kpi.id, kpi]));
    const bands = assessment.appraisal.template.ratingScale.bands;
    const bandByValue = new Map(
      bands.map((band) => [Number(band.rating_value), band])
    );

    for (const rating of input.ratings) {
      const kpi = kpiById.get(rating.kpiId);
      if (!kpi) {
        throw new AppraisalServiceError(
          "A rated KPI does not belong to this appraisal template.",
          "INVALID_INPUT"
        );
      }
      if (!Number.isFinite(rating.rating) || !bandByValue.has(rating.rating)) {
        throw new AppraisalServiceError(
          "Each rating must match a configured rating band.",
          "INVALID_INPUT"
        );
      }
      const band = bandByValue.get(rating.rating)!;
      const existing = assessment.ratings.find(
        (saved) => saved.kpi_id === rating.kpiId
      );
      const data = {
        kpi_name_snapshot: kpi.name,
        weight_snapshot: kpi.weight,
        rating: new Prisma.Decimal(rating.rating),
        rating_label_snapshot: band.label,
        comment: rating.comment?.trim() || null,
      };

      if (existing) {
        await tx.appraisal_kpi_rating.update({
          where: { id: existing.id },
          data,
        });
      } else {
        await tx.appraisal_kpi_rating.create({
          data: {
            assessment_id: assessment.id,
            kpi_id: kpi.id,
            ...data,
          },
        });
      }
    }

    const submittedKpiIds = input.ratings.map((rating) => rating.kpiId);
    await tx.appraisal_kpi_rating.deleteMany({
      where: {
        assessment_id: assessment.id,
        ...(submittedKpiIds.length
          ? { kpi_id: { notIn: submittedKpiIds } }
          : {}),
      },
    });

    const savedRatings = await tx.appraisal_kpi_rating.findMany({
      where: { assessment_id: assessment.id },
      include: { kpi: true },
    });
    if (input.submit) {
      const savedKpiIds = new Set(savedRatings.map((rating) => rating.kpi_id));
      const missingRequired = templateKpis.find(
        (kpi) => kpi.is_required && !savedKpiIds.has(kpi.id)
      );
      if (missingRequired) {
        throw new AppraisalServiceError(
          `A rating is required for KPI "${missingRequired.name}".`,
          "INVALID_INPUT"
        );
      }
      if (assessment.assessment_type === AppraisalAssessmentType.MANAGER) {
        if (!input.overallComment?.trim()) {
          throw new AppraisalServiceError(
            "Overall manager feedback is required before submission.",
            "INVALID_INPUT"
          );
        }
        const missingComment = savedRatings.find(
          (rating) =>
            rating.kpi.is_required && !rating.comment?.trim()
        );
        if (missingComment) {
          throw new AppraisalServiceError(
            `A manager comment is required for KPI "${missingComment.kpi_name_snapshot}".`,
            "INVALID_INPUT"
          );
        }
      }
    }

    const overallRating =
      savedRatings.length > 0
        ? new Prisma.Decimal(
          (
            savedRatings.reduce(
              (sum, rating) =>
                sum +
                Number(rating.rating) * Number(rating.weight_snapshot),
              0
            ) / 100
          ).toFixed(2)
        )
        : null;

    const updatedAssessment = await tx.appraisal_assessment.update({
      where: { id: assessment.id },
      data: {
        overall_comment: input.overallComment?.trim() || null,
        ...(assessment.assessment_type === AppraisalAssessmentType.SELF
          ? {
            achievements: input.achievements?.trim() || null,
            completed_goals: input.completedGoals?.trim() || null,
          }
          : {}),
        ...(assessment.assessment_type === AppraisalAssessmentType.MANAGER
          ? {
            strengths: input.strengths?.trim() || null,
            improvement_areas: input.improvementAreas?.trim() || null,
            development_recommendations:
              input.developmentRecommendations?.trim() || null,
            promotion_recommendation:
              input.promotionRecommendation?.trim() || null,
            salary_increment_recommendation:
              input.salaryIncrementRecommendation?.trim() || null,
          }
          : {}),
        ...(input.submit
          ? {
            status: AppraisalAssessmentStatus.SUBMITTED,
            submitted_at: new Date(),
            overall_rating: overallRating,
          }
          : {}),
      },
    });

    if (input.submit) {
      const nextStatus =
        assessment.assessment_type === AppraisalAssessmentType.SELF
          ? AppraisalWorkflowStatus.MANAGER_ASSESSMENT
          : AppraisalWorkflowStatus.PENDING_APPROVAL;
      const transition = await tx.appraisal.updateMany({
        where: {
          id: assessment.appraisal_id,
          status: expectedStatus,
        },
        data: {
          status: nextStatus,
          ...(assessment.assessment_type === AppraisalAssessmentType.MANAGER
            ? {
              current_approval_stage: AppraisalApprovalStage.HR,
            }
            : { current_approval_stage: null }),
          returned_to: null,
        },
      });
      if (transition.count !== 1) {
        throw new AppraisalServiceError(
          "The appraisal changed while the assessment was being submitted.",
          "CONFLICT"
        );
      }
      await writeAuditLog(tx, {
        appraisalId: assessment.appraisal_id,
        actorEmpid: input.reviewerEmpid,
        action: `${assessment.assessment_type}_ASSESSMENT_SUBMITTED`,
        oldStatus: expectedStatus,
        newStatus: nextStatus,
        details: {
          assessmentId: assessment.id,
          overallRating: overallRating?.toString() ?? null,
        },
      });
      if (assessment.assessment_type === AppraisalAssessmentType.SELF) {
        const managerAssessment = await tx.appraisal_assessment.findFirst({
          where: {
            appraisal_id: assessment.appraisal_id,
            assessment_type: AppraisalAssessmentType.MANAGER,
          },
          select: {
            reviewer_empid: true,
            appraisal: {
              select: {
                employee_name_snapshot: true,
                cycle: { select: { name: true } },
              },
            },
          },
        });
        if (managerAssessment) {
          await notifyAppraisalUser(tx, {
            eventKey: `manager-evaluation-pending:${assessment.appraisal_id}:${updatedAssessment.submitted_at?.getTime() ?? Date.now()}`,
            recipientEmpid: managerAssessment.reviewer_empid,
            title: "Manager evaluation pending",
            message: `${managerAssessment.appraisal.employee_name_snapshot}'s self-assessment for ${managerAssessment.appraisal.cycle.name} is ready for your review.`,
            url: "/appraisals/manager",
          });
        }
      } else {
        await notifyAppraisalStage(tx, {
          appraisalId: assessment.appraisal_id,
          companyId: input.companyId,
          stage: AppraisalApprovalStage.HR,
          employeeName: assessment.appraisal.employee_name_snapshot,
          employeePosition: assessment.appraisal.employee_position_snapshot,
          cycleName: assessment.appraisal.cycle.name,
          eventKey: `approval-pending:${assessment.appraisal_id}:HR:${updatedAssessment.submitted_at?.getTime() ?? Date.now()}`,
        });
      }
    } else {
      await writeAuditLog(tx, {
        appraisalId: assessment.appraisal_id,
        actorEmpid: input.reviewerEmpid,
        action: `${assessment.assessment_type}_ASSESSMENT_SAVED`,
        oldStatus: expectedStatus,
        newStatus: expectedStatus,
        details: { assessmentId: assessment.id, ratedKpiCount: savedRatings.length },
      });
    }

    return updatedAssessment;
  });
}

export async function recordAppraisalApproval(input: {
  appraisalId: number;
  actorEmpid: string;
  companyId: string;
  actorPermission: string;
  decision: AppraisalApprovalDecision;
  comment?: string | null;
  returnTo?: AppraisalReturnTarget;
  outcome?: AppraisalOutcome;
  outcomeComment?: string | null;
  compensationRecommendation?: number | null;
  bypassHierarchyCheck?: boolean;
  pip?: {
    startDate: Date;
    endDate: Date;
    summary?: string | null;
    goals: Array<{ title: string; measure: string; dueDate: Date }>;
  };
}) {
  const stagePermission: Record<AppraisalApprovalStage, string> = {
    [AppraisalApprovalStage.DEPARTMENT_HEAD]: "appraisal.review_department",
    [AppraisalApprovalStage.HR]: "appraisal.review_hr",
    [AppraisalApprovalStage.FINAL]: "appraisal.final_approve",
  };
  const stageNumber: Record<AppraisalApprovalStage, number> = {
    [AppraisalApprovalStage.DEPARTMENT_HEAD]: 1,
    [AppraisalApprovalStage.HR]: 2,
    [AppraisalApprovalStage.FINAL]: 3,
  };
  if (
    (input.decision === AppraisalApprovalDecision.REJECTED ||
      input.decision === AppraisalApprovalDecision.RETURNED) &&
    !input.comment?.trim()
  ) {
    throw new AppraisalServiceError(
      "A reason is required when rejecting or returning an appraisal.",
      "INVALID_INPUT"
    );
  }
  if (
    (input.decision === AppraisalApprovalDecision.RETURNED && !input.returnTo) ||
    (input.decision !== AppraisalApprovalDecision.RETURNED &&
      input.returnTo !== undefined)
  ) {
    throw new AppraisalServiceError(
      "A correction target is required only when returning an appraisal.",
      "INVALID_INPUT"
    );
  }
  if (
    input.decision !== AppraisalApprovalDecision.APPROVED &&
    (input.outcome !== undefined ||
      (input.outcomeComment !== undefined && input.outcomeComment !== null) ||
      (input.compensationRecommendation !== undefined && input.compensationRecommendation !== null) ||
      input.pip !== undefined)
  ) {
    throw new AppraisalServiceError(
      "Outcome, compensation, and PIP fields are only valid for final approval.",
      "INVALID_INPUT"
    );
  }

  return prisma.$transaction(async (tx) => {
    const appraisal = await tx.appraisal.findUnique({
      where: { id: input.appraisalId },
      include: {
        cycle: true,
        assessments: {
          where: {
            assessment_type: {
              in: [AppraisalAssessmentType.MANAGER, AppraisalAssessmentType.SELF],
            },
          },
          include: { ratings: true },
        },
        template: { include: { ratingScale: { include: { bands: true } } } },
      },
    });
    if (!appraisal) {
      throw new AppraisalServiceError("Appraisal not found.", "NOT_FOUND");
    }
    if (
      appraisal.company_id !== input.companyId ||
      appraisal.status !== AppraisalWorkflowStatus.PENDING_APPROVAL ||
      !appraisal.current_approval_stage
    ) {
      throw new AppraisalServiceError(
        "The appraisal is not pending an approval stage in this company.",
        "INVALID_STATE"
      );
    }
    const stage = appraisal.current_approval_stage;
    if (input.actorPermission !== stagePermission[stage]) {
      throw new AppraisalServiceError(
        "The appraisal cannot bypass its current approval stage.",
        "FORBIDDEN"
      );
    }
    if (
      (input.decision === AppraisalApprovalDecision.FORWARDED &&
        stage === AppraisalApprovalStage.FINAL) ||
      (input.decision === AppraisalApprovalDecision.APPROVED &&
        stage !== AppraisalApprovalStage.FINAL)
    ) {
      throw new AppraisalServiceError(
        "Only the final approval stage can finalize an appraisal; earlier stages must forward it.",
        "INVALID_STATE"
      );
    }
    if (
      input.actorEmpid === appraisal.employee_id ||
      appraisal.assessments.some(
        (assessment) => assessment.reviewer_empid === input.actorEmpid
      )
    ) {
      throw new AppraisalServiceError(
        "An employee or manager reviewer cannot approve their own appraisal.",
        "FORBIDDEN"
      );
    }
    // --- Hierarchy validation (defence in depth) -------------------------
    if (stage === AppraisalApprovalStage.DEPARTMENT_HEAD) {
      throw new AppraisalServiceError(
        "Department Head approval stage is not enabled.",
        "FORBIDDEN"
      );
    }

    let previousReviewerEmpid: string | null = null;
    if (stage === AppraisalApprovalStage.HR) {
      const managerAssessment = appraisal.assessments
        .filter(
          (a) =>
            a.assessment_type === AppraisalAssessmentType.MANAGER &&
            a.status === AppraisalAssessmentStatus.SUBMITTED
        )
        .sort(
          (a, b) =>
            (b.submitted_at?.getTime() ?? b.createdAt.getTime()) -
            (a.submitted_at?.getTime() ?? a.createdAt.getTime())
        )[0];
      previousReviewerEmpid = managerAssessment?.reviewer_empid ?? null;
    } else if (stage === AppraisalApprovalStage.FINAL) {
      const hrApproval = await tx.appraisal_approval.findFirst({
        where: {
          appraisal_id: appraisal.id,
          stage_name: AppraisalApprovalStage.HR,
          decision: {
            in: [
              AppraisalApprovalDecision.FORWARDED,
              AppraisalApprovalDecision.APPROVED,
            ],
          },
        },
        orderBy: { acted_at: "desc" },
        select: { actor_empid: true },
      });
      previousReviewerEmpid = hrApproval?.actor_empid ?? null;
    }

    if (
      !input.bypassHierarchyCheck &&
      (
        !previousReviewerEmpid ||
        !(await isHigherRoleInTx(tx, previousReviewerEmpid, input.actorEmpid))
      )
    ) {
      throw new AppraisalServiceError(
        "You are not eligible to approve this appraisal. Approval must be completed by someone higher in the role hierarchy than the previous reviewer.",
        "FORBIDDEN"
      );
    }
    const actor = await tx.users.findUnique({
      where: { empid: input.actorEmpid },
      select: { company_id: true, position: true, is_active: true, status: true },
    });
    const employee = await tx.users.findUnique({
      where: { empid: appraisal.employee_id },
      select: { position: true },
    });
    if (
      !actor ||
      actor.company_id !== appraisal.company_id ||
      actor.is_active !== "ACTIVE" ||
      actor.status?.toLowerCase() === "inactive" ||
      !employee
    ) {
      throw new AppraisalServiceError(
        "The approver must belong to the appraisal's company.",
        "FORBIDDEN"
      );
    }
    // DEPARTMENT_HEAD stage is not used in the current workflow;
    // manager assessment always routes directly to HR.
    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      !input.outcome
    ) {
      throw new AppraisalServiceError(
        "A final outcome is required when approving an appraisal.",
        "INVALID_INPUT"
      );
    }

    const managerAssessment = appraisal.assessments.find(
      (assessment) =>
        assessment.assessment_type === AppraisalAssessmentType.MANAGER &&
        assessment.status === AppraisalAssessmentStatus.SUBMITTED
    );
    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      (!managerAssessment || managerAssessment.ratings.length === 0)
    ) {
      throw new AppraisalServiceError(
        "A submitted manager assessment with KPI ratings is required.",
        "INVALID_STATE"
      );
    }

    let finalRating: Prisma.Decimal | null = null;
    if (managerAssessment) {
      if (managerAssessment.ratings.length > 0) {
        finalRating = new Prisma.Decimal(
          (
            managerAssessment.ratings.reduce(
              (sum, rating) =>
                sum +
                Number(rating.rating) * Number(rating.weight_snapshot),
              0
            ) / 100
          ).toFixed(2)
        );
      }
    }

    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      input.compensationRecommendation != null &&
      (!Number.isFinite(input.compensationRecommendation) ||
        input.compensationRecommendation < 0)
    ) {
      throw new AppraisalServiceError(
        "A compensation recommendation must be a non-negative number.",
        "INVALID_INPUT"
      );
    }
    const requiresPayrollHandoff =
      input.decision === AppraisalApprovalDecision.APPROVED &&
      input.compensationRecommendation != null;

    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      finalRating === null
    ) {
      throw new AppraisalServiceError(
        "A final rating could not be calculated from the manager assessment.",
        "INVALID_STATE"
      );
    }

    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      input.outcome === AppraisalOutcome.PIP
    ) {
      if (!input.pip || input.pip.goals.length === 0) {
        throw new AppraisalServiceError(
          "A PIP outcome requires a plan period and at least one measurable goal.",
          "INVALID_INPUT"
        );
      }
      if (
        Number.isNaN(input.pip.startDate.getTime()) ||
        Number.isNaN(input.pip.endDate.getTime()) ||
        input.pip.endDate < input.pip.startDate ||
        input.pip.goals.some(
          (goal) =>
            !goal.title.trim() ||
            !goal.measure.trim() ||
            Number.isNaN(goal.dueDate.getTime()) ||
            goal.dueDate < input.pip!.startDate ||
            goal.dueDate > input.pip!.endDate
        )
      ) {
        throw new AppraisalServiceError(
          "PIP goal dates must fall within the plan period and goals must have a title and measure.",
          "INVALID_INPUT"
        );
      }
    }

    const nextStage =
      input.decision === AppraisalApprovalDecision.FORWARDED
        ? AppraisalApprovalStage.FINAL
        : stage;
    const nextStatus =
      input.decision === AppraisalApprovalDecision.APPROVED
        ? AppraisalWorkflowStatus.FINALIZED
        : input.decision === AppraisalApprovalDecision.REJECTED
          ? AppraisalWorkflowStatus.REJECTED
          : input.decision === AppraisalApprovalDecision.RETURNED
            ? AppraisalWorkflowStatus.RETURNED
            : AppraisalWorkflowStatus.PENDING_APPROVAL;
    const update = await tx.appraisal.updateMany({
      where: {
        id: appraisal.id,
        company_id: input.companyId,
        status: AppraisalWorkflowStatus.PENDING_APPROVAL,
        current_approval_stage: stage,
      },
      data: {
        status: nextStatus,
        current_approval_stage: nextStage,
        returned_to:
          input.decision === AppraisalApprovalDecision.RETURNED
            ? input.returnTo
            : null,
        ...(input.decision === AppraisalApprovalDecision.APPROVED
          ? {
            outcome: input.outcome,
            outcome_comment: input.outcomeComment?.trim() || null,
            final_rating: finalRating,
            compensation_recommendation:
              input.compensationRecommendation == null
                ? null
                : new Prisma.Decimal(input.compensationRecommendation),
            acknowledgment_status: AppraisalAcknowledgmentStatus.PENDING,
            payroll_implementation_status: requiresPayrollHandoff
              ? AppraisalPayrollImplementationStatus.PENDING
              : AppraisalPayrollImplementationStatus.NOT_REQUIRED,
            finalized_at: new Date(),
          }
          : {}),
      },
    });
    if (update.count !== 1) {
      throw new AppraisalServiceError(
        "The appraisal changed while the approval was being recorded.",
        "CONFLICT"
      );
    }

    const approval = await tx.appraisal_approval.create({
      data: {
        appraisal_id: appraisal.id,
        actor_empid: input.actorEmpid,
        decision: input.decision,
        stage: stageNumber[stage],
        stage_name: stage,
        returned_to:
          input.decision === AppraisalApprovalDecision.RETURNED
            ? input.returnTo
            : null,
        comment: input.comment?.trim() || null,
      },
    });

    if (
      input.decision === AppraisalApprovalDecision.APPROVED &&
      input.outcome === AppraisalOutcome.PIP &&
      input.pip
    ) {
      await tx.appraisal_pip.create({
        data: {
          appraisal_id: appraisal.id,
          created_by: input.actorEmpid,
          start_date: input.pip.startDate,
          end_date: input.pip.endDate,
          status: AppraisalPipStatus.ACTIVE,
          summary: input.pip.summary?.trim() || null,
          goals: {
            create: input.pip.goals.map((goal, sequence) => ({
              title: goal.title.trim(),
              measure: goal.measure.trim(),
              due_date: goal.dueDate,
              sequence,
            })),
          },
        },
      });
    }

    await writeAuditLog(tx, {
      appraisalId: appraisal.id,
      actorEmpid: input.actorEmpid,
      action: `APPROVAL_${stage}_${input.decision}`,
      oldStatus: AppraisalWorkflowStatus.PENDING_APPROVAL,
      newStatus: nextStatus,
      details: {
        approvalId: approval.id,
        stage,
        nextStage:
          input.decision === AppraisalApprovalDecision.FORWARDED
            ? nextStage
            : null,
        outcome: input.decision === AppraisalApprovalDecision.APPROVED
          ? input.outcome
          : null,
        finalRating: finalRating?.toString() ?? null,
      },
    });

    if (input.decision === AppraisalApprovalDecision.FORWARDED) {
      await notifyAppraisalStage(tx, {
        appraisalId: appraisal.id,
        companyId: appraisal.company_id,
        stage: nextStage,
        employeeName: appraisal.employee_name_snapshot,
        employeePosition: appraisal.employee_position_snapshot,
        cycleName: appraisal.cycle.name,
        eventKey: `approval-pending:${appraisal.id}:${nextStage}:${approval.id}`,
      });
    } else if (input.decision === AppraisalApprovalDecision.APPROVED) {
      await notifyAppraisalUser(tx, {
        eventKey: `final-result:${appraisal.id}`,
        recipientEmpid: appraisal.employee_id,
        title: "Final appraisal result released",
        message: `Your ${appraisal.cycle.name} appraisal has been finalized. Please review and acknowledge the result.`,
        url: "/employee/appraisals/self",
      });
      await notifyAppraisalUser(tx, {
        eventKey: `acknowledgment-pending:${appraisal.id}`,
        recipientEmpid: appraisal.employee_id,
        title: "Appraisal acknowledgment pending",
        message: `Please acknowledge your finalized ${appraisal.cycle.name} appraisal.`,
        url: "/employee/appraisals/self",
      });
    } else if (input.decision === AppraisalApprovalDecision.REJECTED) {
      await notifyAppraisalUser(tx, {
        eventKey: `appraisal-rejected:${appraisal.id}`,
        recipientEmpid: appraisal.employee_id,
        title: "Appraisal rejected",
        message: `Your ${appraisal.cycle.name} appraisal was rejected. Sign in to view the review history.`,
        url: "/employee/appraisals/self",
      });
    } else {
      const target = input.returnTo === AppraisalReturnTarget.EMPLOYEE
        ? AppraisalAssessmentType.SELF
        : AppraisalAssessmentType.MANAGER;
      const returnedAssignee = await tx.appraisal_assessment.findFirst({
        where: {
          appraisal_id: appraisal.id,
          assessment_type: target,
        },
        select: { reviewer_empid: true },
      });
      if (returnedAssignee) {
        await notifyAppraisalUser(tx, {
          eventKey: `appraisal-returned:${appraisal.id}:${target}:${approval.id}`,
          recipientEmpid: returnedAssignee.reviewer_empid,
          title: "Appraisal returned for correction",
          message: `The ${appraisal.cycle.name} appraisal was returned for correction. Review the approval history for the required changes.`,
          url: target === AppraisalAssessmentType.SELF
            ? "/employee/appraisals/self"
            : "/appraisals/manager",
        });
      }
    }

    return approval;
  });
}

export async function acknowledgeFinalAppraisal(input: {
  appraisalId: number;
  employeeEmpid: string;
  companyId: string;
  disputed: boolean;
  comment?: string | null;
}) {
  if (input.disputed && !input.comment?.trim()) {
    throw new AppraisalServiceError(
      "A comment is required when disputing the final appraisal.",
      "INVALID_INPUT"
    );
  }
  return prisma.$transaction(async (tx) => {
    const appraisal = await tx.appraisal.findFirst({
      where: {
        id: input.appraisalId,
        employee_id: input.employeeEmpid,
        company_id: input.companyId,
        status: AppraisalWorkflowStatus.FINALIZED,
      },
      select: {
        id: true,
        acknowledgment_status: true,
      },
    });
    if (!appraisal) {
      throw new AppraisalServiceError(
        "Finalized appraisal not found.",
        "NOT_FOUND"
      );
    }
    if (appraisal.acknowledgment_status !== AppraisalAcknowledgmentStatus.PENDING) {
      throw new AppraisalServiceError(
        "This final appraisal has already been acknowledged or disputed.",
        "INVALID_STATE"
      );
    }
    const status = input.disputed
      ? AppraisalAcknowledgmentStatus.DISPUTED
      : AppraisalAcknowledgmentStatus.ACKNOWLEDGED;
    const update = await tx.appraisal.updateMany({
      where: {
        id: appraisal.id,
        employee_id: input.employeeEmpid,
        company_id: input.companyId,
        status: AppraisalWorkflowStatus.FINALIZED,
        acknowledgment_status: AppraisalAcknowledgmentStatus.PENDING,
      },
      data: {
        acknowledgment_status: status,
        acknowledged_at: new Date(),
        acknowledgment_comment: input.comment?.trim() || null,
      },
    });
    if (update.count !== 1) {
      throw new AppraisalServiceError(
        "The appraisal acknowledgment changed while being recorded.",
        "CONFLICT"
      );
    }
    await writeAuditLog(tx, {
      appraisalId: appraisal.id,
      actorEmpid: input.employeeEmpid,
      action: input.disputed
        ? "EMPLOYEE_DISPUTED_FINAL_APPRAISAL"
        : "EMPLOYEE_ACKNOWLEDGED_FINAL_APPRAISAL",
      oldStatus: AppraisalWorkflowStatus.FINALIZED,
      newStatus: AppraisalWorkflowStatus.FINALIZED,
      details: { acknowledgmentStatus: status, comment: input.comment?.trim() || null },
    });
    return { status, acknowledgedAt: new Date() };
  });
}

export async function resubmitReturnedManagerAssessment(input: {
  appraisalId: number;
  reviewerEmpid: string;
}) {
  return prisma.$transaction(async (tx) => {
    const appraisal = await tx.appraisal.findUnique({
      where: { id: input.appraisalId },
      include: {
        assessments: {
          where: {
            assessment_type: AppraisalAssessmentType.MANAGER,
            reviewer_empid: input.reviewerEmpid,
          },
        },
      },
    });
    if (!appraisal) {
      throw new AppraisalServiceError("Appraisal not found.", "NOT_FOUND");
    }
    if (appraisal.status !== AppraisalWorkflowStatus.RETURNED) {
      throw new AppraisalServiceError(
        "Only a returned appraisal can be resubmitted.",
        "INVALID_STATE"
      );
    }
    const assessment = appraisal.assessments[0];
    if (!assessment) {
      throw new AppraisalServiceError(
        "The manager assessment assignment was not found.",
        "NOT_FOUND"
      );
    }

    await tx.appraisal_assessment.update({
      where: { id: assessment.id },
      data: {
        status: AppraisalAssessmentStatus.DRAFT,
        submitted_at: null,
      },
    });
    const update = await tx.appraisal.updateMany({
      where: {
        id: appraisal.id,
        status: AppraisalWorkflowStatus.RETURNED,
      },
      data: { status: AppraisalWorkflowStatus.MANAGER_ASSESSMENT },
    });
    if (update.count !== 1) {
      throw new AppraisalServiceError(
        "The appraisal changed while being reopened.",
        "CONFLICT"
      );
    }

    await writeAuditLog(tx, {
      appraisalId: appraisal.id,
      actorEmpid: input.reviewerEmpid,
      action: "MANAGER_ASSESSMENT_REOPENED",
      oldStatus: AppraisalWorkflowStatus.RETURNED,
      newStatus: AppraisalWorkflowStatus.MANAGER_ASSESSMENT,
      details: { assessmentId: assessment.id },
    });

    return { status: AppraisalWorkflowStatus.MANAGER_ASSESSMENT };
  });
}

export async function addAppraisalEvidence(input: {
  appraisalId: number;
  addedByEmpid: string;
  source: AppraisalEvidenceSource;
  sourceRecordId?: string | null;
  title: string;
  description?: string | null;
  storageKey?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  metadata?: Prisma.InputJsonValue;
}) {
  if (!input.title.trim()) {
    throw new AppraisalServiceError(
      "Evidence title is required.",
      "INVALID_INPUT"
    );
  }

  return prisma.$transaction(async (tx) => {
    const appraisal = await tx.appraisal.findUnique({
      where: { id: input.appraisalId },
      include: {
        cycle: true,
        assessments: {
          where: { reviewer_empid: input.addedByEmpid },
          select: { id: true },
        },
      },
    });
    if (!appraisal) {
      throw new AppraisalServiceError("Appraisal not found.", "NOT_FOUND");
    }
    if (
      appraisal.employee_id !== input.addedByEmpid &&
      appraisal.created_by !== input.addedByEmpid &&
      appraisal.assessments.length === 0
    ) {
      throw new AppraisalServiceError(
        "The user is not associated with this appraisal.",
        "FORBIDDEN"
      );
    }
    if (
      appraisal.status === AppraisalWorkflowStatus.FINALIZED ||
      appraisal.status === AppraisalWorkflowStatus.CANCELLED ||
      appraisal.status === AppraisalWorkflowStatus.REJECTED
    ) {
      throw new AppraisalServiceError(
        "Evidence cannot be changed after appraisal finalization.",
        "INVALID_STATE"
      );
    }
    if (input.addedByEmpid === appraisal.employee_id) {
      if (
        appraisal.status !== AppraisalWorkflowStatus.SELF_ASSESSMENT &&
        appraisal.status !== AppraisalWorkflowStatus.RETURNED
      ) {
        throw new AppraisalServiceError(
          "Employee evidence can only be added during self-assessment or correction.",
          "INVALID_STATE"
        );
      }
      if (
        appraisal.cycle.status !== AppraisalCycleStatus.OPEN &&
        appraisal.cycle.status !== AppraisalCycleStatus.IN_PROGRESS
      ) {
        throw new AppraisalServiceError(
          "Evidence cannot be added after the appraisal cycle is closed.",
          "INVALID_STATE"
        );
      }
      if (appraisal.cycle.self_assessment_deadline) {
        const deadlineEnd = new Date(appraisal.cycle.self_assessment_deadline);
        deadlineEnd.setUTCHours(23, 59, 59, 999);
        if (new Date() > deadlineEnd) {
          throw new AppraisalServiceError(
            "The self-assessment deadline has passed.",
            "INVALID_STATE"
          );
        }
      }
    }

    const evidence = await tx.appraisal_evidence.create({
      data: {
        appraisal_id: appraisal.id,
        added_by: input.addedByEmpid,
        source: input.source,
        source_record_id: input.sourceRecordId?.trim() || null,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        storage_key: input.storageKey?.trim() || null,
        file_name: input.fileName?.trim() || null,
        mime_type: input.mimeType?.trim() || null,
        metadata: input.metadata,
      },
    });
    await writeAuditLog(tx, {
      appraisalId: appraisal.id,
      actorEmpid: input.addedByEmpid,
      action: "EVIDENCE_ADDED",
      oldStatus: appraisal.status,
      newStatus: appraisal.status,
      details: { evidenceId: evidence.id, source: input.source },
    });
    return evidence;
  });
}

// export async function updateAppraisalPayrollImplementation(input: {
//   appraisalId: number;
//   actorEmpid: string;
//   status:
//     | AppraisalPayrollImplementationStatus.APPROVED
//     | AppraisalPayrollImplementationStatus.REJECTED
//     | AppraisalPayrollImplementationStatus.IMPLEMENTED;
//   reference?: string | null;
// }) {
//   if (
//     input.status === AppraisalPayrollImplementationStatus.IMPLEMENTED &&
//     !input.reference?.trim()
//   ) {
//     throw new AppraisalServiceError(
//       "A payroll reference is required when implementation is completed.",
//       "INVALID_INPUT"
//     );
//   }

//   return prisma.$transaction(async (tx) => {
//     const appraisal = await tx.appraisal.findUnique({
//       where: { id: input.appraisalId },
//       select: {
//         id: true,
//         company_id: true,
//         employee_id: true,
//         status: true,
//         outcome: true,
//         payroll_implementation_status: true,
//         cycle: { select: { name: true } },
//       },
//     });
//     if (!appraisal) {
//       throw new AppraisalServiceError("Appraisal not found.", "NOT_FOUND");
//     }
//     if (
//       appraisal.status !== AppraisalWorkflowStatus.FINALIZED ||
//       appraisal.payroll_implementation_status ===
//         AppraisalPayrollImplementationStatus.NOT_REQUIRED ||
//       appraisal.payroll_implementation_status ===
//         AppraisalPayrollImplementationStatus.IMPLEMENTED
//     ) {
//       throw new AppraisalServiceError(
//         "This appraisal has no pending payroll handoff.",
//         "INVALID_STATE"
//       );
//     }
//     if (
//       input.status === AppraisalPayrollImplementationStatus.APPROVED &&
//       appraisal.payroll_implementation_status !==
//         AppraisalPayrollImplementationStatus.PENDING
//     ) {
//       throw new AppraisalServiceError(
//         "Only a pending payroll handoff can be approved.",
//         "INVALID_STATE"
//       );
//     }
//     if (
//       input.status === AppraisalPayrollImplementationStatus.REJECTED &&
//       appraisal.payroll_implementation_status !==
//         AppraisalPayrollImplementationStatus.PENDING
//     ) {
//       throw new AppraisalServiceError(
//         "Only a pending payroll handoff can be rejected.",
//         "INVALID_STATE"
//       );
//     }
//     if (
//       input.status === AppraisalPayrollImplementationStatus.IMPLEMENTED &&
//       appraisal.payroll_implementation_status !==
//         AppraisalPayrollImplementationStatus.APPROVED
//     ) {
//       throw new AppraisalServiceError(
//         "A payroll handoff must be approved before implementation.",
//         "INVALID_STATE"
//       );
//     }
//     const actor = await tx.users.findUnique({
//       where: { empid: input.actorEmpid },
//       select: { company_id: true },
//     });
//     if (!actor || actor.company_id !== appraisal.company_id) {
//       throw new AppraisalServiceError(
//         "The payroll reviewer must belong to the appraisal's company.",
//         "FORBIDDEN"
//       );
//     }

//     const update = await tx.appraisal.updateMany({
//       where: {
//         id: appraisal.id,
//         status: AppraisalWorkflowStatus.FINALIZED,
//         payroll_implementation_status:
//           appraisal.payroll_implementation_status,
//       },
//       data: {
//         payroll_implementation_status: input.status,
//         ...(input.reference?.trim()
//           ? { payroll_implementation_reference: input.reference.trim() }
//           : {}),
//       },
//     });
//     if (update.count !== 1) {
//       throw new AppraisalServiceError(
//         "The payroll handoff changed while being updated.",
//         "CONFLICT"
//       );
//     }

//     await writeAuditLog(tx, {
//       appraisalId: appraisal.id,
//       actorEmpid: input.actorEmpid,
//       action: `PAYROLL_HANDOFF_${input.status}`,
//       oldStatus: AppraisalWorkflowStatus.FINALIZED,
//       newStatus: AppraisalWorkflowStatus.FINALIZED,
//       details: {
//         previousPayrollStatus: appraisal.payroll_implementation_status,
//         outcome: appraisal.outcome,
//         reference: input.reference?.trim() || null,
//       },
//     });

//     if (input.status === AppraisalPayrollImplementationStatus.IMPLEMENTED) {
//       await notifyAppraisalUser(tx, {
//         eventKey: `payroll-implemented:${appraisal.id}`,
//         recipientEmpid: appraisal.employee_id,
//         title: "Appraisal payroll update completed",
//         message: `The approved payroll update for your ${appraisal.cycle.name} appraisal has been implemented.`,
//         url: "/employee/appraisals/self",
//       });
//     } else if (input.status === AppraisalPayrollImplementationStatus.REJECTED) {
//       await notifyAppraisalUser(tx, {
//         eventKey: `payroll-handoff-rejected:${appraisal.id}`,
//         recipientEmpid: appraisal.employee_id,
//         title: "Appraisal payroll handoff was not approved",
//         message: `The payroll handoff for your ${appraisal.cycle.name} appraisal was rejected. Contact HR for details.`,
//         url: "/employee/appraisals/self",
//       });
//     }

//     return { status: input.status };
//   });
// }
