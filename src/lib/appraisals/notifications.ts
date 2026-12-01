import { Prisma } from "@prisma/client";
import { sendNotificationToUser } from "@/lib/notificationEmitter";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";

type Transaction = Prisma.TransactionClient;

type AppraisalNotification = {
  eventKey: string;
  recipientEmpid: string;
  title: string;
  message: string;
  url?: string;
};

export async function notifyAppraisalUser(
  tx: Transaction,
  notification: AppraisalNotification
) {
  const marker = `"eventKey":"${notification.eventKey}"`;
  const existing = await tx.notifications.findFirst({
    where: {
      recipient_type: "user",
      recipient_id: notification.recipientEmpid,
      type: "appraisal",
      metadata: { contains: marker },
    },
    select: { id: true },
  });
  if (existing) return existing.id;

  const metadata = JSON.stringify({
    eventKey: notification.eventKey,
    url: notification.url ?? "/appraisals/dashboard",
  });
  const record = await tx.notifications.create({
    data: {
      recipient_type: "user",
      recipient_id: notification.recipientEmpid,
      title: notification.title,
      message: notification.message,
      type: "appraisal",
      metadata,
    },
  });
  sendNotificationToUser(notification.recipientEmpid, {
    id: record.id,
    type: "appraisal",
    status: "new",
    title: record.title,
    message: record.message,
    url: notification.url ?? "/appraisals/dashboard",
    timestamp: record.created_at.toISOString(),
  });
  return record.id;
}

export async function notifyAppraisalPermissionHolders(
  tx: Transaction,
  input: Omit<AppraisalNotification, "recipientEmpid"> & {
    companyId: string;
    permission: string | string[];
    positionNames?: string[];
  }
) {
  const permissions = Array.isArray(input.permission)
    ? input.permission
    : [input.permission];
  const roles = await tx.role.findMany({
    where: {
      status: "ACTIVE",
      OR: [{ companyId: input.companyId }, { companyId: null }],
      AND: [
        {
          OR: [
            { type: "SUPER_ADMIN" },
            {
              permissions: {
                some: {
                  permission: {
                    is: {
                      key: { in: permissions },
                      isActive: true,
                    },
                  },
                },
              },
            },
          ],
        },
      ],
    },
    select: { id: true },
  });
  const roleIds = roles.map((role) => role.id);
  const recipients = await tx.users.findMany({
    where: {
      company_id: input.companyId,
      is_active: "ACTIVE",
      status: { not: "Inactive" },
      ...(roleIds.length
        ? { roleId: { in: roleIds } }
        : { roleId: -1 }),
      ...(input.positionNames
        ? { position: { in: input.positionNames } }
        : {}),
    },
    select: { empid: true },
  });
  for (const recipient of recipients) {
    if (!recipient.empid) continue;
    await notifyAppraisalUser(tx, {
      ...input,
      recipientEmpid: recipient.empid,
    });
  }
}

export async function notifyAppraisalStage(
  tx: Transaction,
  input: {
    appraisalId: number;
    companyId: string;
    stage: "DEPARTMENT_HEAD" | "HR" | "FINAL";
    employeeName: string;
    employeePosition: string | null;
    cycleName: string;
    eventKey: string;
  }
) {
  const permission =
    input.stage === "DEPARTMENT_HEAD"
      ? PERMISSION_KEYS.APPRAISAL_REVIEW_DEPARTMENT
      : input.stage === "HR"
        ? PERMISSION_KEYS.APPRAISAL_REVIEW_HR
        : [
            PERMISSION_KEYS.APPRAISAL_FINAL_APPROVE,
            PERMISSION_KEYS.APPRAISAL_APPROVE,
          ];
  let positionNames: string[] | undefined;
  if (input.stage === "DEPARTMENT_HEAD" && input.employeePosition) {
    const employeePositions = await tx.positions.findMany({
      where: { position_name: input.employeePosition },
      select: { department_id: true },
    });
    const departmentIds = [
      ...new Set(
        employeePositions
          .map((position) => position.department_id)
          .filter((id): id is number => id !== null)
      ),
    ];
    if (departmentIds.length === 1) {
      const positions = await tx.positions.findMany({
        where: { department_id: departmentIds[0] },
        select: { position_name: true },
      });
      positionNames = [...new Set(positions.map((position) => position.position_name))];
    } else {
      positionNames = [];
    }
  }
  await notifyAppraisalPermissionHolders(tx, {
    companyId: input.companyId,
    permission,
    positionNames,
    eventKey: input.eventKey,
    title: "Appraisal approval pending",
    message: `${input.employeeName}'s ${input.cycleName} appraisal is ready for ${input.stage.replace(/_/g, " ").toLowerCase()} review.`,
    url: `/appraisals/approvals?appraisalId=${input.appraisalId}`,
  });
}
