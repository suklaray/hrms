export interface PayrollAttendanceConfig {
  halfDayMinHours: number;
  fullDayHours: number;
  standardMonthlyWorkingDays: number;
}

export interface PayrollAttendanceRow {
  attendance_status: string | null;
  check_in: Date | null;
  check_out: Date | null;
  total_hours: number | string | { toString(): string } | null;
}

export interface PayrollLeaveRecord {
  from_date: Date;
  to_date: Date;
  status: string;
  leave_types?: { paid: boolean | null } | null;
}

export interface PayrollAttendanceDayResult {
  workingDay: number;
  absentDay: number;
  overtimeHours: number;
}

export function roundPayrollValue(value: number): number {
  return Number(value.toFixed(2));
}

export function payrollDateKey(date: Date): string {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);
}

export function isPayrollWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

export function classifyPayrollAttendanceDay(input: {
  day: Date;
  rows: PayrollAttendanceRow[];
  leaves: PayrollLeaveRecord[];
  calendarEventType?: string;
  config: PayrollAttendanceConfig;
}): PayrollAttendanceDayResult {
  const { day, rows, leaves, calendarEventType, config } = input;
  const presentRows = rows.filter(
    (row) =>
      row.attendance_status === "Present" ||
      row.attendance_status === "AutoCheckout"
  );

  if (presentRows.length > 0) {
    if (presentRows.some((row) => row.check_out === null)) {
      return { workingDay: 0, absentDay: 0, overtimeHours: 0 };
    }

    let hours = 0;
    for (const row of presentRows) {
      if (row.total_hours !== null && row.total_hours !== undefined) {
        hours += Number(row.total_hours);
      } else if (row.check_in && row.check_out) {
        hours +=
          (row.check_out.getTime() - row.check_in.getTime()) /
          (1000 * 60 * 60);
      }
    }

    hours = roundPayrollValue(hours);
    if (hours < config.halfDayMinHours) {
      return { workingDay: 0, absentDay: 1, overtimeHours: 0 };
    }
    if (hours < config.fullDayHours) {
      return { workingDay: 0.5, absentDay: 0, overtimeHours: 0 };
    }

    const overtime = roundPayrollValue(hours - config.fullDayHours);
    return {
      workingDay: 1,
      absentDay: 0,
      overtimeHours: overtime >= 1 ? overtime : 0,
    };
  }

  const hasExplicitAbsent = rows.some(
    (row) => row.attendance_status === "Absent"
  );
  const isWeekend = isPayrollWeekend(day);
  if (isWeekend && !hasExplicitAbsent) {
    return { workingDay: 0, absentDay: 0, overtimeHours: 0 };
  }

  const date = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())
  );
  const leavesForDay = leaves.filter((leave) => {
    const start = new Date(
      Date.UTC(
        leave.from_date.getUTCFullYear(),
        leave.from_date.getUTCMonth(),
        leave.from_date.getUTCDate()
      )
    );
    const end = new Date(
      Date.UTC(
        leave.to_date.getUTCFullYear(),
        leave.to_date.getUTCMonth(),
        leave.to_date.getUTCDate()
      )
    );
    return date >= start && date <= end;
  });

  if (leavesForDay.length > 0) {
    const approvedLeave = leavesForDay.find(
      (leave) => leave.status === "Approved"
    );
    if (approvedLeave) {
      return approvedLeave.leave_types?.paid
        ? { workingDay: 1, absentDay: 0, overtimeHours: 0 }
        : { workingDay: 0, absentDay: 1, overtimeHours: 0 };
    }

    const pendingLeave = leavesForDay.find(
      (leave) => leave.status === "Pending"
    );
    return pendingLeave
      ? { workingDay: 0, absentDay: 0, overtimeHours: 0 }
      : { workingDay: 0, absentDay: 1, overtimeHours: 0 };
  }

  if (calendarEventType !== undefined) {
    return calendarEventType === "holiday"
      ? { workingDay: 1, absentDay: 0, overtimeHours: 0 }
      : { workingDay: 0, absentDay: 1, overtimeHours: 0 };
  }

  return !isWeekend
    ? { workingDay: 0, absentDay: 1, overtimeHours: 0 }
    : { workingDay: 0, absentDay: 0, overtimeHours: 0 };
}

export function capPayrollAttendanceOvertime(
  daysWorked: number,
  overtimeHours: number,
  config: PayrollAttendanceConfig
): { daysWorked: number; overtimeHours: number } {
  let totalOvertimeHours = overtimeHours;
  let cappedDaysWorked = daysWorked;

  if (cappedDaysWorked > config.standardMonthlyWorkingDays) {
    const extraDays = roundPayrollValue(
      cappedDaysWorked - config.standardMonthlyWorkingDays
    );
    totalOvertimeHours = roundPayrollValue(
      totalOvertimeHours + extraDays * config.fullDayHours
    );
    cappedDaysWorked = config.standardMonthlyWorkingDays;
  }

  return {
    daysWorked: roundPayrollValue(cappedDaysWorked),
    overtimeHours: roundPayrollValue(totalOvertimeHours),
  };
}
