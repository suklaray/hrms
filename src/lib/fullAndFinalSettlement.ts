import prisma from "@/lib/prisma";
import { formatIndianCurrencyInWords } from "@/lib/currencyWords";
import { calculateSalaryBreakdown } from "@/lib/salaryCalculation";
import {
  capPayrollAttendanceOvertime,
  classifyPayrollAttendanceDay,
  isPayrollWeekend,
  payrollDateKey,
  roundPayrollValue,
  type PayrollAttendanceConfig,
} from "@/lib/payrollAttendance";

export class FullAndFinalCalculationError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "FullAndFinalCalculationError";
    this.status = status;
  }
}

export interface FullAndFinalCalculation {
  companyId: string;
  employee: {
    empid: string;
    name: string;
    email: string;
    designation: string;
    department: string;
    employmentType: string;
    dateOfJoining: string | null;
    exitDate: string;
    exitReason: string;
  };
  company: {
    name: string;
    address: string;
    website: string;
    phone: string;
    cin: string;
  };
  calculation: {
    referenceNo: string;
    salaryPayablePeriod: string;
    daysWorked: number;
    daysAbsent: number;
    totalWorkingDays: number;
    weekends: number;
    overtimeHours: number;
    overtimeRatePerHour: number;
    salaryPayable: number;
    overtimeAmount: number;
    paidLeaveBalances: Array<{
      leaveType: string;
      totalDays: number;
      usedDays: number;
      remainingDays: number;
    }>;
    paidLeaveBalanceDays: number;
    leaveBalanceAsOf: string;
    leaveCashoutPercentage: number;
    leaveDaysEncashed: number;
    lastDrawnBasicSalary: number;
    leaveEncashmentDivisor: number;
    leaveEncashmentPerDay: number;
    leaveEncashmentAmount: number;
    pastSalaryArrears: number;
    arrearsPeriods: Array<{
      period: string;
      status: string;
      amount: number;
      totalWorkingDays: number;
      daysWorked: number;
      daysAbsent: number;
      weekends: number;
      overtimeHours: number;
      grossSalary: number;
      totalDeduction: number;
      netSalary: number;
      bonusAmount: number;
    }>;
    grossEarnings: number;
    deductions: number;
    netAmountPayable: number;
    amountInWords: string;
    currentMonthAlreadyPaid: boolean;
    hasUnpricedOvertime: boolean;
  };
  includedPayrollUids: string[];
  exitMonthPayrollUids: string[];
}

const LEAVE_ENCASHMENT_DIVISOR = 26;

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isBasicSalaryComponent(component: {
  code: string;
  name: string;
}): boolean {
  const code = component.code.replace(/[^a-z]/gi, "").toLowerCase();
  const name = component.name.trim().replace(/\s+/g, " ").toLowerCase();
  return (
    code === "basic" ||
    code === "basicsalary" ||
    name === "basic" ||
    name === "basic salary"
  );
}

function toUtcDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function formatPeriodMonth(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function mapEmploymentType(value: string | null): string {
  switch (value) {
    case "Full_time":
      return "Full-Time";
    case "Intern":
      return "Internship";
    case "Contractor":
      return "Contract";
    default:
      return value || "N/A";
  }
}

export async function calculateFullAndFinalSettlement(
  empid: string,
  overtimeRateOverride?: number,
  leaveCashoutPercentage = 100
): Promise<FullAndFinalCalculation> {
  const user = await prisma.users.findUnique({
    where: { empid },
    include: {
      company: true,
      employeeProfile: true,
      rbacRole: { select: { name: true } },
    },
  });

  if (!user || !user.employeeProfile) {
    throw new FullAndFinalCalculationError(
      "Employee profile or linked user record was not found.",
      404
    );
  }

  const profile = user.employeeProfile;
  if (!profile.isExit || !profile.exitDate) {
    throw new FullAndFinalCalculationError(
      "Record the employee exit before generating a full and final settlement."
    );
  }
  if (!user.company_id || !user.company) {
    throw new FullAndFinalCalculationError(
      "The employee is not assigned to a company with payroll configured."
    );
  }

  const exitDate = toUtcDateOnly(profile.exitDate);
  const exitMonthStart = new Date(
    Date.UTC(exitDate.getUTCFullYear(), exitDate.getUTCMonth(), 1)
  );
  const exitMonthEnd = new Date(
    Date.UTC(exitDate.getUTCFullYear(), exitDate.getUTCMonth() + 1, 1)
  );

  const [period, financialYear, payrolls] = await Promise.all([
    prisma.payroll_period.findFirst({
      where: {
        company_id: user.company_id,
        period_start: { lte: exitDate },
        period_end: { gte: exitDate },
      },
      include: { payroll_configuration: true },
      orderBy: { period_start: "desc" },
    }),
    prisma.financial_year.findFirst({
      where: {
        company_id: user.company_id,
        start_date: { lte: exitDate },
        end_date: { gte: exitDate },
      },
      orderBy: { start_date: "desc" },
    }),
    prisma.payroll.findMany({
      where: {
        empid,
        period: { period_start: { lte: exitDate } },
      },
      include: {
        period: true,
        components: {
          select: {
            component_name: true,
            component_code: true,
            component_ammount: true,
          },
        },
      },
      orderBy: { generated_at: "desc" },
    }),
  ]);

  const financialYearId = period?.financial_year_id || financialYear?.uid;
  if (!financialYearId) {
    throw new FullAndFinalCalculationError(
      "No financial year covers the employee's exit date."
    );
  }

  const payrollConfiguration =
    period?.payroll_configuration ||
    (await prisma.payroll_configuration.findFirst({
      where: {
        company_id: user.company_id,
        financial_year_id: financialYearId,
        status: "ACTIVE",
      },
      orderBy: { createdAt: "desc" },
    }));

  if (!payrollConfiguration || payrollConfiguration.overtime_cut_off === null) {
    throw new FullAndFinalCalculationError(
      "The payroll attendance and overtime configuration for the exit date is incomplete."
    );
  }

  const employeeSalaryStructure =
    (await prisma.employee_salary_structure.findFirst({
      where: {
        employee_id: empid,
        financial_year_id: financialYearId,
        status: "ACTIVE",
      },
      include: {
        salaryStructure: {
          include: {
            components: {
              include: { salaryComponent: true },
              orderBy: { sequence: "asc" },
            },
          },
        },
        components: { include: { salaryComponent: true } },
      },
      orderBy: { createdAt: "desc" },
    })) ||
    (await prisma.employee_salary_structure.findFirst({
      where: { employee_id: empid, status: "ACTIVE" },
      include: {
        salaryStructure: {
          include: {
            components: {
              include: { salaryComponent: true },
              orderBy: { sequence: "asc" },
            },
          },
        },
        components: { include: { salaryComponent: true } },
      },
      orderBy: { createdAt: "desc" },
    }));

  if (!employeeSalaryStructure) {
    throw new FullAndFinalCalculationError(
      "No active salary structure is assigned to this employee."
    );
  }

  let grossMonthlySalary = 0;
  let deductionsMonthly = 0;
  let structureBasicSalary: number | null = null;
  const assignedComponents = employeeSalaryStructure.components;

  if (assignedComponents.length > 0) {
    for (const component of assignedComponents) {
      const amount = Number(component.amount) || 0;
      if (
        component.salaryComponent?.type === "EARNING" &&
        isBasicSalaryComponent({
          code: component.salaryComponent.code,
          name: component.salaryComponent.name,
        })
      ) {
        structureBasicSalary = amount;
      }
      if (component.salaryComponent?.type === "EARNING") {
        grossMonthlySalary += amount;
      } else if (component.salaryComponent?.type === "DEDUCTION") {
        deductionsMonthly += amount;
      }
    }
  } else {
    const components = employeeSalaryStructure.salaryStructure.components;
    if (components.length === 0) {
      throw new FullAndFinalCalculationError(
        "The employee's active salary structure has no salary components."
      );
    }

    const breakdown = calculateSalaryBreakdown(
      components.map((component) => ({
        salary_component_id: component.salary_component_id,
        calculation_type: component.calculation_type as "FIXED" | "PERCENTAGE",
        value: Number(component.value) || 0,
        base_component_id: component.base_component_id,
        sequence: component.sequence,
        name: component.salaryComponent.name,
        code: component.salaryComponent.code,
        type: component.salaryComponent.type as "EARNING" | "DEDUCTION",
      }))
    );
    grossMonthlySalary = breakdown.totalEarnings;
    deductionsMonthly = breakdown.totalDeductions;
    const basicComponent = breakdown.components.find(
      (component) =>
        component.type === "EARNING" &&
        isBasicSalaryComponent({
          code: component.code || "",
          name: component.name || "",
        })
    );
    if (basicComponent) structureBasicSalary = basicComponent.amount;
  }

  const lastDrawnBasicSalary =
    payrolls
      .filter((payroll) => payroll.status === "DISBURSED")
      .sort(
        (left, right) =>
          right.period.period_end.getTime() -
          left.period.period_end.getTime()
      )
      .map((payroll) => {
        const component = payroll.components.find((item) =>
          isBasicSalaryComponent({
            code: item.component_code,
            name: item.component_name,
          })
        );
        return component ? Number(component.component_ammount) : 0;
      })
      .find((amount) => Number.isFinite(amount) && amount > 0) ??
    structureBasicSalary;

  const netMonthlySalary = roundMoney(
    grossMonthlySalary - deductionsMonthly
  );
  if (!Number.isFinite(netMonthlySalary) || netMonthlySalary < 0) {
    throw new FullAndFinalCalculationError(
      "The employee's configured net monthly salary is invalid for settlement."
    );
  }
  if (
    !Number.isFinite(leaveCashoutPercentage) ||
    leaveCashoutPercentage < 0 ||
    leaveCashoutPercentage > 100
  ) {
    throw new FullAndFinalCalculationError(
      "Leave cash-out percentage must be between 0 and 100."
    );
  }
  const [leaveTypes, approvedLeaves] = await Promise.all([
    prisma.leave_types.findMany({
      select: {
        type_name: true,
        max_days: true,
        paid: true,
      },
      orderBy: { id: "asc" },
    }),
    prisma.leave_requests.findMany({
      where: { empid, status: "Approved" },
      select: {
        leave_type: true,
        from_date: true,
        to_date: true,
      },
    }),
  ]);
  const eligibleLeaveBalances = leaveTypes
    .filter((leaveType) => leaveType.paid === true)
    .map((leaveType) => {
      const displayName = leaveType.type_name.replace(/_/g, " ");
      const usedDays = approvedLeaves
        .filter((leave) => leave.leave_type === displayName)
        .reduce((total, leave) => {
          const fromDate = new Date(leave.from_date);
          const toDate = new Date(leave.to_date);
          const days =
            Math.ceil(
              (toDate.getTime() - fromDate.getTime()) /
                (24 * 60 * 60 * 1000)
            ) + 1;
          return total + days;
        }, 0);
      const totalDays = Math.max(0, Number(leaveType.max_days) || 0);

      return {
        leaveType: leaveType.type_name,
        totalDays,
        usedDays,
        remainingDays: Math.max(0, totalDays - usedDays),
      };
    });
  const paidLeaveBalanceDays = roundMoney(
    eligibleLeaveBalances.reduce(
      (total, balance) => total + balance.remainingDays,
      0
    )
  );
  const leaveDaysEncashed = roundMoney(
    (paidLeaveBalanceDays * leaveCashoutPercentage) / 100
  );
  if (
    leaveDaysEncashed > 0 &&
    (lastDrawnBasicSalary === null ||
      !Number.isFinite(lastDrawnBasicSalary) ||
      lastDrawnBasicSalary <= 0)
  ) {
    throw new FullAndFinalCalculationError(
      "A last-drawn basic salary could not be found in disbursed payroll or the active salary structure."
    );
  }
  const basicSalaryForEncashment = lastDrawnBasicSalary ?? 0;
  const leaveEncashmentPerDay =
    basicSalaryForEncashment / LEAVE_ENCASHMENT_DIVISOR;
  const leaveEncashmentAmount = roundMoney(
    (basicSalaryForEncashment / LEAVE_ENCASHMENT_DIVISOR) *
      leaveDaysEncashed
  );
  const attendanceConfig: PayrollAttendanceConfig = {
    halfDayMinHours: Number(payrollConfiguration.attendance_cut_off),
    fullDayHours: Number(payrollConfiguration.overtime_cut_off),
    standardMonthlyWorkingDays: Number(payrollConfiguration.working_days),
  };
  if (
    !Number.isFinite(attendanceConfig.halfDayMinHours) ||
    attendanceConfig.halfDayMinHours < 0 ||
    !Number.isFinite(attendanceConfig.fullDayHours) ||
    attendanceConfig.fullDayHours <= 0 ||
    !Number.isFinite(attendanceConfig.standardMonthlyWorkingDays) ||
    attendanceConfig.standardMonthlyWorkingDays <= 0
  ) {
    throw new FullAndFinalCalculationError(
      "The payroll attendance thresholds for the exit date are invalid."
    );
  }

  const monthDays = Array.from(
    { length: new Date(exitDate.getUTCFullYear(), exitDate.getUTCMonth() + 1, 0).getUTCDate() },
    (_, index) =>
      new Date(Date.UTC(exitDate.getUTCFullYear(), exitDate.getUTCMonth(), index + 1))
  );
  const totalWorkingDays = monthDays.filter(
    (day) => !isPayrollWeekend(day)
  ).length;
  const weekends = monthDays.length - totalWorkingDays;
  const joiningDate = user.date_of_joining
    ? toUtcDateOnly(user.date_of_joining)
    : exitMonthStart;
  if (joiningDate > exitDate) {
    throw new FullAndFinalCalculationError(
      "The employee's last working day cannot be before their joining date."
    );
  }
  const daysToEvaluate = monthDays.filter(
    (day) => day >= joiningDate && day <= exitDate
  );

  const [attendanceRows, leaveRequests, calendarEvents] = await Promise.all([
    prisma.attendance.findMany({
      where: {
        empid,
        OR: [
          { date: { gte: exitMonthStart, lt: exitMonthEnd } },
          { check_in: { gte: exitMonthStart, lt: exitMonthEnd } },
        ],
      },
      select: {
        date: true,
        check_in: true,
        check_out: true,
        total_hours: true,
        attendance_status: true,
      },
    }),
    prisma.leave_requests.findMany({
      where: {
        empid,
        from_date: { lt: exitMonthEnd },
        to_date: { gte: exitMonthStart },
      },
      select: {
        from_date: true,
        to_date: true,
        status: true,
        leave_types: { select: { paid: true } },
      },
    }),
    prisma.calendar_events.findMany({
      where: { event_date: { gte: exitMonthStart, lt: exitMonthEnd } },
      select: { event_date: true, event_type: true },
    }),
  ]);

  const rowsByDate = new Map<string, typeof attendanceRows>();
  for (const row of attendanceRows) {
    const rowDate = row.date ?? row.check_in;
    if (!rowDate) continue;
    const key = payrollDateKey(rowDate);
    const rows = rowsByDate.get(key) ?? [];
    rows.push(row);
    rowsByDate.set(key, rows);
  }

  const eventByDate = new Map<string, string>();
  for (const event of calendarEvents) {
    const key = payrollDateKey(event.event_date);
    const eventType = event.event_type?.trim().toLowerCase() || "";
    if (!eventByDate.has(key) || eventType === "holiday") {
      eventByDate.set(key, eventType);
    }
  }

  let daysWorked = 0;
  let daysAbsent = 0;
  let dailyOvertimeHours = 0;
  for (const day of daysToEvaluate) {
    const result = classifyPayrollAttendanceDay({
      day,
      rows: rowsByDate.get(payrollDateKey(day)) ?? [],
      leaves: leaveRequests,
      calendarEventType: eventByDate.get(payrollDateKey(day)),
      config: attendanceConfig,
    });
    daysWorked = roundPayrollValue(daysWorked + result.workingDay);
    daysAbsent = roundPayrollValue(daysAbsent + result.absentDay);
    dailyOvertimeHours = roundPayrollValue(
      dailyOvertimeHours + result.overtimeHours
    );
  }

  const cappedAttendance = capPayrollAttendanceOvertime(
    daysWorked,
    dailyOvertimeHours,
    attendanceConfig
  );
  daysWorked = cappedAttendance.daysWorked;

  const periodPayrolls = payrolls.filter(
    (payroll) =>
      payroll.period.period_start < exitMonthEnd &&
      payroll.period.period_end >= exitMonthStart
  );
  const earnedSalary = roundMoney(
    netMonthlySalary *
      (totalWorkingDays + weekends
        ? daysWorked / (totalWorkingDays + weekends)
        : 0)
  );
  const overtimeHours = cappedAttendance.overtimeHours;

  const suggestedOvertimeRate =
    payrolls.find(
      (payroll) => Number(payroll.overtime_rate_perhour) > 0
    )?.overtime_rate_perhour ?? 0;
  const overtimeRatePerHour =
    overtimeRateOverride === undefined
      ? Number(suggestedOvertimeRate)
      : overtimeRateOverride;
  const earnedOvertimeAmount = roundMoney(
    overtimeHours * overtimeRatePerHour
  );
  const paidInExitMonth = roundMoney(
    periodPayrolls
      .filter((payroll) => payroll.status === "DISBURSED")
      .reduce(
        (total, payroll) =>
          total + Number(payroll.total_payable_amount || 0),
        0
      )
  );
  const remainingCurrentMonthAmount = Math.max(
    0,
    roundMoney(earnedSalary + earnedOvertimeAmount - paidInExitMonth)
  );
  const overtimeAmount = Math.min(
    earnedOvertimeAmount,
    remainingCurrentMonthAmount
  );
  const salaryPayable = roundMoney(
    Math.max(0, remainingCurrentMonthAmount - overtimeAmount)
  );
  const disbursedInExitMonth = paidInExitMonth > 0;

  const priorUnpaidPayrolls = payrolls.filter(
    (payroll) =>
      payroll.period.period_end < exitMonthStart &&
      payroll.status !== "DISBURSED" &&
      Number(payroll.total_payable_amount) > 0
  );
  const unpaidPayrollsInExitMonth = periodPayrolls.filter(
    (payroll) =>
      payroll.status !== "DISBURSED" &&
      Number(payroll.total_payable_amount) > 0
  );
  const payrollsToSettle = [...priorUnpaidPayrolls, ...unpaidPayrollsInExitMonth];

  if (
    payrollsToSettle.some(
      (payroll) =>
        payroll.callback_status === "REQUESTED" ||
        payroll.callback_status === "APPROVED"
    )
  ) {
    throw new FullAndFinalCalculationError(
      "Resolve pending payroll callback requests before generating the full and final settlement.",
      409
    );
  }
  if (payrollsToSettle.some((payroll) => !payroll.uid)) {
    throw new FullAndFinalCalculationError(
      "An unpaid payroll record is missing its identifier; repair that payroll record before generating a settlement.",
      409
    );
  }

  const arrearsPeriods = priorUnpaidPayrolls.map((payroll) => ({
    period: payroll.period_name,
    status: payroll.status,
    amount: roundMoney(Number(payroll.total_payable_amount)),
    totalWorkingDays: payroll.total_working_days,
    daysWorked: Number(payroll.days_worked),
    daysAbsent: Number(payroll.days_absent),
    weekends: payroll.weekend,
    overtimeHours: Number(payroll.overtime_hours),
    grossSalary: roundMoney(Number(payroll.gross_salary)),
    totalDeduction: roundMoney(Number(payroll.total_deduction)),
    netSalary: roundMoney(Number(payroll.net_salary)),
    bonusAmount: roundMoney(Number(payroll.bonus_amount)),
  }));
  const pastSalaryArrears = roundMoney(
    arrearsPeriods.reduce((total, item) => total + item.amount, 0)
  );
  const grossEarnings = roundMoney(
    salaryPayable +
      pastSalaryArrears +
      overtimeAmount +
      leaveEncashmentAmount
  );
  const deductionAmount = 0;
  const netAmountPayable = roundMoney(grossEarnings - deductionAmount);
  const exitReason = profile.exitReason || "Not specified";
  const safeEmployeeId = empid.replace(/[^a-zA-Z0-9-]/g, "-");
  const referenceNo = `FNF/${exitDate.getUTCFullYear()}/${safeEmployeeId}`;

  const address = [
    user.company.address,
    user.company.city,
    user.company.state,
    user.company.pinCode,
  ]
    .filter((part) => part && part.trim())
    .join(", ");

  return {
    companyId: user.company_id,
    employee: {
      empid,
      name: user.name,
      email: user.email,
      designation: user.position || user.rbacRole?.name || "N/A",
      department: "N/A",
      employmentType: mapEmploymentType(user.employee_type),
      dateOfJoining: user.date_of_joining?.toISOString() ?? null,
      exitDate: exitDate.toISOString(),
      exitReason,
    },
    company: {
      name: user.company.name,
      address,
      website: user.company.website || "",
      phone: user.company.phone || "",
      cin: user.company.cin || "",
    },
    calculation: {
      referenceNo,
      salaryPayablePeriod: `${formatPeriodMonth(exitDate)} through ${exitDate.toISOString().slice(0, 10)}`,
      daysWorked,
      daysAbsent,
      totalWorkingDays,
      weekends,
      overtimeHours,
      overtimeRatePerHour,
      salaryPayable,
      overtimeAmount,
      paidLeaveBalances: eligibleLeaveBalances,
      paidLeaveBalanceDays,
      leaveBalanceAsOf: new Date().toISOString(),
      leaveCashoutPercentage,
      leaveDaysEncashed,
      lastDrawnBasicSalary: basicSalaryForEncashment,
      leaveEncashmentDivisor: LEAVE_ENCASHMENT_DIVISOR,
      leaveEncashmentPerDay,
      leaveEncashmentAmount,
      pastSalaryArrears,
      arrearsPeriods,
      grossEarnings,
      deductions: deductionAmount,
      netAmountPayable,
      amountInWords: formatIndianCurrencyInWords(netAmountPayable),
      currentMonthAlreadyPaid: disbursedInExitMonth,
      hasUnpricedOvertime: overtimeHours > 0 && overtimeRatePerHour <= 0,
    },
    includedPayrollUids: payrollsToSettle.map((payroll) => payroll.uid!),
    exitMonthPayrollUids: unpaidPayrollsInExitMonth.map(
      (payroll) => payroll.uid!
    ),
  };
}
