import type { DocumentRenderValues } from "@/types";
import type { Prisma } from "@prisma/client";
import { formatIndianCurrencyInWords } from "@/lib/currencyWords";
import { fullAndFinalSettlementTemplate } from "@/lib/documents/templates/fullAndFinalSettlement";
import type { FullAndFinalCalculation } from "@/lib/fullAndFinalSettlement";

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDocumentAmount(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function renderFullAndFinalDocument(
  data: Pick<FullAndFinalCalculation, "employee" | "company" | "calculation">,
  letterDate: string,
  authorizedSignatory: string
): string {
  const { employee, company, calculation } = data;
  const values: DocumentRenderValues = {
    referenceNo: calculation.referenceNo,
    letterDate,
    employeeName: employee.name,
    employeeId: employee.empid,
    department: employee.department || "N/A",
    designation: employee.designation || "N/A",
    employmentType: employee.employmentType || "N/A",
    joiningDate: employee.dateOfJoining
      ? employee.dateOfJoining.slice(0, 10)
      : "",
    lastWorkingDay: employee.exitDate.slice(0, 10),
    separationReason: employee.exitReason || "Not specified",
    salaryPayablePeriod: calculation.salaryPayablePeriod,
    salaryPayableBasis: `${calculation.daysWorked} days worked; ${calculation.daysAbsent} absent; ${calculation.totalWorkingDays} working days and ${calculation.weekends} weekends in the exit-month payroll calendar`,
    salaryPayable: formatDocumentAmount(calculation.salaryPayable),
    pastSalaryArrears: formatDocumentAmount(calculation.pastSalaryArrears),
    leaveEncashment: formatDocumentAmount(calculation.leaveEncashmentAmount),
    leaveEncashmentBasis: `${calculation.leaveDaysEncashed} of ${calculation.paidLeaveBalanceDays} paid leave days at ${calculation.leaveCashoutPercentage}% × ${formatCurrency(calculation.lastDrawnBasicSalary)} ÷ ${calculation.leaveEncashmentDivisor} = ${formatCurrency(calculation.leaveEncashmentPerDay)} per day`,
    leaveBalanceAsOf: calculation.leaveBalanceAsOf.slice(0, 10),
    paidLeaveBreakdown: calculation.paidLeaveBalances,
    pastPayrollBreakdown: calculation.arrearsPeriods.map((item) => ({
      period: item.period,
      status: item.status,
      daysWorked: item.daysWorked,
      totalWorkingDays: item.totalWorkingDays,
      daysAbsent: item.daysAbsent,
      weekends: item.weekends,
      overtimeHours: item.overtimeHours,
      grossSalary: formatDocumentAmount(item.grossSalary),
      totalDeduction: formatDocumentAmount(item.totalDeduction),
      netSalary: formatDocumentAmount(item.netSalary),
      bonusAmount: formatDocumentAmount(item.bonusAmount),
      amount: formatDocumentAmount(item.amount),
    })),
    bonusIncentive: "0.00",
    overtime: formatDocumentAmount(calculation.overtimeAmount),
    reimbursement: "0.00",
    otherEarnings: "0.00",
    grossEarnings: formatDocumentAmount(calculation.grossEarnings),
    deductions: formatDocumentAmount(calculation.deductions),
    netAmountPayable: formatDocumentAmount(calculation.netAmountPayable),
    amountInWords:
      calculation.amountInWords ||
      formatIndianCurrencyInWords(calculation.netAmountPayable),
    authorizedSignatory,
    company,
  };

  return fullAndFinalSettlementTemplate.render(values);
}

export function isFullAndFinalCalculation(
  value: Prisma.JsonObject
): value is Prisma.JsonObject & FullAndFinalCalculation {
  const isRecord = (
    item: Prisma.JsonValue | undefined
  ): item is Prisma.JsonObject =>
    typeof item === "object" && item !== null && !Array.isArray(item);
  const isString = (item: Prisma.JsonValue | undefined) =>
    typeof item === "string";
  const isNumber = (item: Prisma.JsonValue | undefined) =>
    typeof item === "number" && Number.isFinite(item);
  const employee = value.employee;
  const company = value.company;
  const calculation = value.calculation;
  if (!isRecord(employee) || !isRecord(company) || !isRecord(calculation)) {
    return false;
  }

  const employeeFields = [
    "empid",
    "name",
    "email",
    "designation",
    "department",
    "employmentType",
    "exitDate",
    "exitReason",
  ];
  const companyFields = ["name", "address", "website", "phone", "cin"];
  const numberFields = [
    "daysWorked",
    "daysAbsent",
    "totalWorkingDays",
    "weekends",
    "overtimeHours",
    "overtimeRatePerHour",
    "salaryPayable",
    "overtimeAmount",
    "paidLeaveBalanceDays",
    "leaveCashoutPercentage",
    "leaveDaysEncashed",
    "lastDrawnBasicSalary",
    "leaveEncashmentDivisor",
    "leaveEncashmentPerDay",
    "leaveEncashmentAmount",
    "pastSalaryArrears",
    "grossEarnings",
    "deductions",
    "netAmountPayable",
  ];

  return (
    typeof value.companyId === "string" &&
    employeeFields.every((field) => isString(employee[field])) &&
    (employee.dateOfJoining === null || isString(employee.dateOfJoining)) &&
    companyFields.every((field) => isString(company[field])) &&
    isString(calculation.referenceNo) &&
    isString(calculation.salaryPayablePeriod) &&
    isString(calculation.leaveBalanceAsOf) &&
    isString(calculation.amountInWords) &&
    typeof calculation.currentMonthAlreadyPaid === "boolean" &&
    typeof calculation.hasUnpricedOvertime === "boolean" &&
    numberFields.every((field) => isNumber(calculation[field])) &&
    Array.isArray(calculation.paidLeaveBalances) &&
    calculation.paidLeaveBalances.every(
      (item) =>
        isRecord(item) &&
        isString(item.leaveType) &&
        isNumber(item.totalDays) &&
        isNumber(item.usedDays) &&
        isNumber(item.remainingDays)
    ) &&
    Array.isArray(calculation.arrearsPeriods) &&
    calculation.arrearsPeriods.every(
      (item) =>
        isRecord(item) &&
        isString(item.period) &&
        isString(item.status) &&
        [
          "amount",
          "totalWorkingDays",
          "daysWorked",
          "daysAbsent",
          "weekends",
          "overtimeHours",
          "grossSalary",
          "totalDeduction",
          "netSalary",
          "bonusAmount",
        ].every((field) => isNumber(item[field]))
    ) &&
    Array.isArray(value.includedPayrollUids) &&
    value.includedPayrollUids.every((uid) => typeof uid === "string") &&
    Array.isArray(value.exitMonthPayrollUids) &&
    value.exitMonthPayrollUids.every((uid) => typeof uid === "string")
  );
}
