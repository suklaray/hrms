import { classifyPayrollAttendanceDay, isPayrollWeekend } from "@/lib/payrollAttendance";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import prisma from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type AppraisalPerformanceContext = {
  attendance: {
    available: boolean;
    unavailableReason: string | null;
    totalWorkingDays: number | null;
    presentDays: number | null;
    absentDays: number | null;
    attendancePercentage: number | null;
    approvedRegularizations: number | null;
    lateArrivals: null;
    earlyDepartures: null;
    measuredThrough: string | null;
  };
  leave: {
    available: boolean;
    unavailableReason: string | null;
    approvedCount: number | null;
    pendingCount: number | null;
    rejectedCount: number | null;
    unpaidApprovedCount: number | null;
    requests: Array<{
      type: string;
      status: string;
      fromDate: string;
      toDate: string;
      unpaid: boolean | null;
    }>;
    balances: Array<{
      type: string;
      total: number;
      used: number | null;
      remaining: number | null;
    }>;
  };
  tasks: {
    available: boolean;
    unavailableReason: string | null;
    totalAssigned: number | null;
    completed: number | null;
    pending: number | null;
    inProgress: number | null;
    overdueNow: number | null;
    completedOnTime: null;
    reopened: null;
    qualityFeedbackAvailable: false;
    records: Array<{
      title: string;
      priority: string;
      status: string;
      deadline: string;
    }>;
  };
};

type AppraisalPerformanceRange = {
  appraisalId: number;
  employeeId: string;
  reviewStart: Date;
  reviewEnd: Date;
};

function utcDateKey(date: Date): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);
}

function dateFromKey(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

function addDays(date: Date, count: number): Date {
  return new Date(date.getTime() + count * DAY_MS);
}

function istDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function istStartOfDay(key: string): Date {
  return new Date(dateFromKey(key).getTime() - IST_OFFSET_MS);
}

function keysBetween(startKey: string, endKey: string): string[] {
  const days: string[] = [];
  for (
    let day = dateFromKey(startKey);
    utcDateKey(day) <= endKey;
    day = addDays(day, 1)
  ) {
    days.push(utcDateKey(day));
  }
  return days;
}

function emptyPerformanceContext(): AppraisalPerformanceContext {
  return {
    attendance: {
      available: false,
      unavailableReason: "Attendance data is not available under your current permissions.",
      totalWorkingDays: null,
      presentDays: null,
      absentDays: null,
      attendancePercentage: null,
      approvedRegularizations: null,
      lateArrivals: null,
      earlyDepartures: null,
      measuredThrough: null,
    },
    leave: {
      available: false,
      unavailableReason: "Leave data is not available under your current permissions.",
      approvedCount: null,
      pendingCount: null,
      rejectedCount: null,
      unpaidApprovedCount: null,
      requests: [],
      balances: [],
    },
    tasks: {
      available: false,
      unavailableReason: "Task data is not available under your current permissions.",
      totalAssigned: null,
      completed: null,
      pending: null,
      inProgress: null,
      overdueNow: null,
      completedOnTime: null,
      reopened: null,
      qualityFeedbackAvailable: false,
      records: [],
    },
  };
}

export async function getAppraisalPerformanceContexts(
  appraisals: AppraisalPerformanceRange[],
  companyId: string,
  permissions: Set<string>
): Promise<Map<number, AppraisalPerformanceContext>> {
  const contexts = new Map(
    appraisals.map((appraisal) => [
      appraisal.appraisalId,
      emptyPerformanceContext(),
    ])
  );
  if (appraisals.length === 0) return contexts;

  const canViewAttendance =
    permissions.has(PERMISSION_KEYS.ATTENDANCE_VIEW) ||
    permissions.has(PERMISSION_KEYS.ATTENDANCE_ANALYTICS);
  const canViewLeaveHistory =
    permissions.has(PERMISSION_KEYS.LEAVE_VIEW) ||
    permissions.has(PERMISSION_KEYS.LEAVE_VIEW_HISTORY);
  const canViewPendingLeave =
    permissions.has(PERMISSION_KEYS.LEAVE_VIEW) ||
    permissions.has(PERMISSION_KEYS.LEAVE_VIEW_PENDING);
  const canViewLeaveBalances = permissions.has(PERMISSION_KEYS.LEAVE_VIEW);
  const canViewTasks = permissions.has(PERMISSION_KEYS.TASK_VIEW);
  const employeeIds = [...new Set(appraisals.map((item) => item.employeeId))];
  const ranges = appraisals.map((appraisal) => ({
    ...appraisal,
    startKey: utcDateKey(appraisal.reviewStart),
    endKey: utcDateKey(appraisal.reviewEnd),
  }));
  const earliestKey = ranges.reduce(
    (earliest, range) => (range.startKey < earliest ? range.startKey : earliest),
    ranges[0].startKey
  );
  const latestKey = ranges.reduce(
    (latest, range) => (range.endKey > latest ? range.endKey : latest),
    ranges[0].endKey
  );
  const dateStart = dateFromKey(earliestKey);
  const dateEndExclusive = addDays(dateFromKey(latestKey), 1);
  const dateRanges = ranges.map((range) => ({
    start: dateFromKey(range.startKey),
    endExclusive: addDays(dateFromKey(range.endKey), 1),
    taskStart: istStartOfDay(range.startKey),
    taskEndExclusive: istStartOfDay(
      utcDateKey(addDays(dateFromKey(range.endKey), 1))
    ),
  }));
  const attendanceDateFilters = ranges.map((range, index) => ({
    empid: range.employeeId,
    user: { company_id: companyId },
    OR: [
      {
        date: {
          gte: dateRanges[index].start,
          lt: dateRanges[index].endExclusive,
        },
      },
      {
        check_in: {
          gte: dateRanges[index].start,
          lt: dateRanges[index].endExclusive,
        },
      },
    ],
  }));
  const leaveDateFilters = ranges.map((range, index) => ({
    empid: range.employeeId,
    users: { company_id: companyId },
    from_date: { lt: dateRanges[index].endExclusive },
    to_date: { gte: dateRanges[index].start },
  }));
  const taskDateFilters = ranges.map((range, index) => ({
    assigned_to: range.employeeId,
    assignee: { company_id: companyId },
    created_at: {
      gte: dateRanges[index].taskStart,
      lt: dateRanges[index].taskEndExclusive,
    },
  }));

  const [
    attendanceRows,
    regularizations,
    leaveRequests,
    leaveBalances,
    allApprovedLeaves,
    tasks,
    calendarEvents,
    financialYears,
  ] = await Promise.all([
    canViewAttendance
      ? prisma.attendance.findMany({
          where: {
            OR: attendanceDateFilters,
          },
          select: {
            empid: true,
            date: true,
            check_in: true,
            check_out: true,
            total_hours: true,
            attendance_status: true,
          },
        })
      : Promise.resolve([]),
    canViewAttendance
      ? prisma.attendance_regularization.findMany({
          where: {
            OR: ranges.map((range, index) => ({
              empid: range.employeeId,
              users: { company_id: companyId },
              attendance_date: {
                gte: dateRanges[index].start,
                lt: dateRanges[index].endExclusive,
              },
            })),
            status: "APPROVED",
          },
          select: { empid: true, attendance_date: true },
        })
      : Promise.resolve([]),
    canViewAttendance || canViewLeaveHistory || canViewPendingLeave
      ? prisma.leave_requests.findMany({
          where: {
            OR: leaveDateFilters,
          },
          select: {
            empid: true,
            leave_type: true,
            from_date: true,
            to_date: true,
            status: true,
            leave_types: { select: { paid: true } },
          },
        })
      : Promise.resolve([]),
    canViewLeaveBalances
      ? prisma.leave_types.findMany({
          select: { id: true, type_name: true, max_days: true },
        })
      : Promise.resolve([]),
    canViewLeaveBalances
      ? prisma.leave_requests.findMany({
          where: {
            empid: { in: employeeIds },
            status: 'Approved',
          },
          select: { empid: true, leave_type: true, from_date: true, to_date: true },
        })
      : Promise.resolve([]),
    canViewTasks
      ? prisma.tasks.findMany({
          where: {
            OR: taskDateFilters,
          },
          select: {
            assigned_to: true,
            title: true,
            priority: true,
            status: true,
            deadline: true,
            created_at: true,
          },
        })
      : Promise.resolve([]),
    canViewAttendance
      ? prisma.calendar_events.findMany({
          where: {
            OR: dateRanges.map((range) => ({
              event_date: { gte: range.start, lt: range.endExclusive },
            })),
          },
          select: { event_date: true, event_type: true },
        })
      : Promise.resolve([]),
    canViewAttendance
      ? prisma.financial_year.findMany({
          where: {
            company_id: companyId,
            status: "ACTIVE",
            start_date: { lte: dateEndExclusive },
            end_date: { gte: dateStart },
          },
          select: {
            start_date: true,
            end_date: true,
            payroll_configurations: {
              where: { status: "ACTIVE" },
              select: {
                working_days: true,
                attendance_cut_off: true,
                overtime_cut_off: true,
              },
            },
          },
          orderBy: { start_date: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const attendanceByEmployee = new Map<string, typeof attendanceRows>();
  for (const row of attendanceRows) {
    const records = attendanceByEmployee.get(row.empid) ?? [];
    records.push(row);
    attendanceByEmployee.set(row.empid, records);
  }
  const regularizationsByEmployee = new Map<string, typeof regularizations>();
  for (const row of regularizations) {
    const records = regularizationsByEmployee.get(row.empid) ?? [];
    records.push(row);
    regularizationsByEmployee.set(row.empid, records);
  }
  const leaveByEmployee = new Map<string, typeof leaveRequests>();
  for (const row of leaveRequests) {
    const records = leaveByEmployee.get(row.empid) ?? [];
    records.push(row);
    leaveByEmployee.set(row.empid, records);
  }
  const allApprovedLeavesByEmployee = new Map<string, typeof allApprovedLeaves>();
  for (const row of allApprovedLeaves) {
    const records = allApprovedLeavesByEmployee.get(row.empid) ?? [];
    records.push(row);
    allApprovedLeavesByEmployee.set(row.empid, records);
  }
  const tasksByEmployee = new Map<string, typeof tasks>();
  for (const row of tasks) {
    const records = tasksByEmployee.get(row.assigned_to) ?? [];
    records.push(row);
    tasksByEmployee.set(row.assigned_to, records);
  }
  const eventsByDate = new Map<string, string>();
  for (const event of calendarEvents) {
    const key = utcDateKey(event.event_date);
    const type = event.event_type.trim().toLowerCase();
    if (!eventsByDate.has(key) || type === "holiday") {
      eventsByDate.set(key, type);
    }
  }

  const now = new Date();
  const todayKey = istDateKey(now);
  for (const range of ranges) {
    const context = contexts.get(range.appraisalId)!;
    const employeeAttendance = attendanceByEmployee.get(range.employeeId) ?? [];
    const rowsByDate = new Map<string, typeof employeeAttendance>();
    for (const row of employeeAttendance) {
      const attendanceDate = row.date ?? row.check_in;
      if (!attendanceDate) continue;
      const key = utcDateKey(attendanceDate);
      if (key < range.startKey || key > range.endKey) continue;
      const rows = rowsByDate.get(key) ?? [];
      rows.push(row);
      rowsByDate.set(key, rows);
    }

    const rangeEndKey = range.endKey < todayKey ? range.endKey : todayKey;
    const elapsedDays = rangeEndKey >= range.startKey
      ? keysBetween(range.startKey, rangeEndKey)
      : [];
    const totalWorkingDays = elapsedDays.filter(
      (key) => !isPayrollWeekend(dateFromKey(key))
    ).length;
    const presentDays = elapsedDays.filter((key) =>
      (rowsByDate.get(key) ?? []).some(
        (row) =>
          row.attendance_status === "Present" ||
          row.attendance_status === "AutoCheckout"
      )
    ).length;

    const approvedLeaveForEmployee = (leaveByEmployee.get(range.employeeId) ?? [])
      .filter((leave) => {
        const status = leave.status ?? "Pending";
        const visible =
          status === "Pending"
            ? canViewPendingLeave
            : canViewLeaveHistory;
        return (
          visible &&
          utcDateKey(leave.from_date) <= range.endKey &&
          utcDateKey(leave.to_date) >= range.startKey
        );
      });

    const attendanceEligibleLeaves = (leaveByEmployee.get(range.employeeId) ?? [])
      .filter((leave) =>
        utcDateKey(leave.from_date) <= range.endKey &&
        utcDateKey(leave.to_date) >= range.startKey
      )
      .map((leave) => ({
        from_date: leave.from_date,
        to_date: leave.to_date,
        status: leave.status ?? "Pending",
        leave_types: leave.leave_types,
      }));

    let absentDays: number | null = 0;
    let attendanceConfigAvailable = true;
    for (const key of elapsedDays) {
      const day = dateFromKey(key);
      const attendanceForDay = rowsByDate.get(key) ?? [];
      if (isPayrollWeekend(day) && attendanceForDay.length === 0) {
        continue;
      }
      const financialYear = financialYears.find(
        (year) =>
          utcDateKey(year.start_date) <= key &&
          utcDateKey(year.end_date) >= key
      );
      const payrollConfiguration = financialYear?.payroll_configurations[0];
      if (!payrollConfiguration || payrollConfiguration.overtime_cut_off === null) {
        attendanceConfigAvailable = false;
        break;
      }
      const result = classifyPayrollAttendanceDay({
        day,
        rows: attendanceForDay,
        leaves: attendanceEligibleLeaves,
        calendarEventType: eventsByDate.get(key),
        config: {
          halfDayMinHours: Number(payrollConfiguration.attendance_cut_off),
          fullDayHours: Number(payrollConfiguration.overtime_cut_off),
          standardMonthlyWorkingDays: Number(payrollConfiguration.working_days),
        },
      });
      absentDays += result.absentDay;
    }
    if (!attendanceConfigAvailable) absentDays = null;

    if (canViewAttendance) {
      context.attendance = {
        available: true,
        unavailableReason: attendanceConfigAvailable
          ? null
          : "Payroll attendance thresholds are not configured for every date in this period; absent-day calculation is unavailable.",
        totalWorkingDays,
        presentDays,
        absentDays,
        attendancePercentage: null,
        approvedRegularizations: (regularizationsByEmployee.get(range.employeeId) ?? [])
          .filter((row) => {
            const key = utcDateKey(row.attendance_date);
            return key >= range.startKey && key <= range.endKey && key <= rangeEndKey;
          }).length,
        lateArrivals: null,
        earlyDepartures: null,
        measuredThrough: rangeEndKey >= range.startKey ? rangeEndKey : null,
      };
    }

    if (canViewLeaveHistory || canViewPendingLeave) {
      const visibleRequests = approvedLeaveForEmployee.map((leave) => ({
        type: leave.leave_type,
        status: leave.status ?? "Pending",
        fromDate: utcDateKey(leave.from_date),
        toDate: utcDateKey(leave.to_date),
        unpaid: leave.leave_types?.paid === null || leave.leave_types?.paid === undefined
          ? null
          : !leave.leave_types.paid,
      }));
      context.leave = {
        available: true,
        unavailableReason: null,
        approvedCount: canViewLeaveHistory
          ? visibleRequests.filter((leave) => leave.status === "Approved").length
          : null,
        pendingCount: canViewPendingLeave
          ? visibleRequests.filter((leave) => leave.status === "Pending").length
          : null,
        rejectedCount: canViewLeaveHistory
          ? visibleRequests.filter((leave) => leave.status === "Rejected").length
          : null,
        unpaidApprovedCount: canViewLeaveHistory
          ? visibleRequests.filter(
              (leave) => leave.status === "Approved" && leave.unpaid === true
            ).length
          : null,
        requests: visibleRequests,
        balances: canViewLeaveBalances
          ? leaveBalances.map((leaveType) => {
              const displayName = leaveType.type_name.replace(/_/g, ' ');
              const allApprovedForEmployee = (allApprovedLeavesByEmployee.get(range.employeeId) ?? [])
                .filter((leave) => leave.leave_type === displayName);
              const used = allApprovedForEmployee.reduce((total, leave) => {
                const days = Math.ceil(
                  (new Date(leave.to_date).getTime() - new Date(leave.from_date).getTime()) /
                  (1000 * 60 * 60 * 24)
                ) + 1;
                return total + days;
              }, 0);
              const remaining = Math.max(leaveType.max_days - used, 0);
              return {
                type: leaveType.type_name,
                total: leaveType.max_days,
                used,
                remaining,
              };
            })
          : [],
      };
    }

    if (canViewTasks) {
      const appraisalTasks = (tasksByEmployee.get(range.employeeId) ?? [])
        .filter((task) => {
          const key = istDateKey(task.created_at);
          return key >= range.startKey && key <= range.endKey;
        })
        .sort((left, right) => right.created_at.getTime() - left.created_at.getTime());
      const completed = appraisalTasks.filter(
        (task) => task.status === "Completed"
      ).length;
      const pending = appraisalTasks.filter(
        (task) => task.status === "Pending"
      ).length;
      const inProgress = appraisalTasks.filter(
        (task) => task.status === "In Progress"
      ).length;
      context.tasks = {
        available: true,
        unavailableReason: null,
        totalAssigned: appraisalTasks.length,
        completed,
        pending,
        inProgress,
        overdueNow: appraisalTasks.filter(
          (task) => task.status !== "Completed" && task.deadline < now
        ).length,
        completedOnTime: null,
        reopened: null,
        qualityFeedbackAvailable: false,
        records: appraisalTasks.map((task) => ({
          title: task.title,
          priority: task.priority,
          status: task.status,
          deadline: task.deadline.toISOString(),
        })),
      };
    }
  }

  return contexts;
}
