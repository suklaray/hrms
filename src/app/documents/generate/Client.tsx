"use client";

import { useEffect, useMemo, useState } from "react";
import Head from "@/lib/compatHead";
import { useRouter } from "@/lib/compatRouter";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  Clock3,
  Download,
  FileText,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "react-toastify";
import { swalConfirm } from "@/utils/confirmDialog";
import { useAppSelector } from "@/store/hooks";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { PERMISSIONS } from "@/rbac/permissions";
import { fullAndFinalSettlementTemplate } from "@/lib/documents/templates/fullAndFinalSettlement";
import { formatIndianCurrencyInWords } from "@/lib/currencyWords";
import { getBase64ImageFromUrl, htmlToPdfBase64 } from "@/utils/pdf";
import type { DocumentRenderValues } from "@/types";

interface SettlementCalculation {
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
  paidLeaveBalances?: Array<{
    leaveType: string;
    totalDays?: number;
    usedDays?: number;
    remainingDays: number;
  }>;
  paidLeaveBalanceDays?: number;
  leaveBalanceAsOf?: string;
  leaveCashoutPercentage?: number;
  leaveDaysEncashed?: number;
  lastDrawnBasicSalary?: number;
  leaveEncashmentDivisor?: number;
  leaveEncashmentPerDay?: number;
  leaveEncashmentAmount?: number;
  pastSalaryArrears: number;
  arrearsPeriods: Array<{
    period: string;
    status?: string;
    amount: number;
    totalWorkingDays?: number;
    daysWorked?: number;
    daysAbsent?: number;
    weekends?: number;
    overtimeHours?: number;
    grossSalary?: number;
    totalDeduction?: number;
    netSalary?: number;
    bonusAmount?: number;
  }>;
  grossEarnings: number;
  deductions: number;
  netAmountPayable: number;
  amountInWords: string;
  currentMonthAlreadyPaid: boolean;
  hasUnpricedOvertime: boolean;
}

interface SettlementDocumentData {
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
  calculation: SettlementCalculation;
  includedPayrollUids: string[];
  exitMonthPayrollUids: string[];
}

interface SettlementRecord {
  uid: string;
  empid: string;
  status: "GENERATED" | "INITIATED" | "DISBURSED" | "REJECTED";
  data: SettlementDocumentData;
  documentHtml?: string | null;
  rejectionNote: string | null;
  generatedBy?: string | null;
  generatedAt?: string;
  initiatedBy?: string | null;
  initiatedAt?: string | null;
  disbursedBy?: string | null;
  disbursedAt?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
}

interface ApiResponse {
  preview?: SettlementDocumentData;
  settlement?: SettlementRecord;
  error?: string;
  message?: string;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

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

export default function FullAndFinalSettlementPage() {
  const router = useRouter();
  const query = router.query;
  const empid = typeof query.empid === "string" ? query.empid : "";
  const templateId =
    typeof query.template === "string" ? query.template : "";
  const { user, permissions } = useAppSelector((state) => state.auth);
  const isSuperAdmin = !!user?.isSuperAdmin;
  const canGenerate =
    isSuperAdmin ||
    permissions.includes(PERMISSION_KEYS.GENERATE_FNF_SETTLEMENT);
  const canInitiate =
    isSuperAdmin || permissions.includes(PERMISSION_KEYS.PAYSLIP_INITIATE);
  const canDisburse =
    isSuperAdmin || permissions.includes(PERMISSION_KEYS.PAYSLIP_DISBURSED);
  const routeError =
    !empid
      ? "Employee ID is missing from the request."
      : templateId !== PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT
        ? "This page only generates full and final settlement statements."
        : "";

  const [preview, setPreview] = useState<SettlementDocumentData | null>(null);
  const [settlement, setSettlement] = useState<SettlementRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [error, setError] = useState("");
  const [overtimeRate, setOvertimeRate] = useState("");
  const [leaveCashoutPercentage, setLeaveCashoutPercentage] = useState("100");
  const [rejectionNote, setRejectionNote] = useState("");

  const canCorrectRejectedSettlement =
    settlement?.status === "REJECTED" &&
    canInitiate &&
    !!user &&
    settlement.initiatedBy === String(user.empid || user.email || user.id);
  const canGenerateSettlement = canGenerate || canCorrectRejectedSettlement;
  const documentData = settlement?.data ?? preview;
  const calculation = documentData?.calculation ?? null;
  const hasCurrentCalculation =
    calculation?.lastDrawnBasicSalary !== undefined &&
    calculation.leaveBalanceAsOf !== undefined;
  const isEditable =
    !settlement ||
    settlement.status === "GENERATED" ||
    settlement.status === "REJECTED";
  const rateValue = Number(overtimeRate);
  const leaveCashoutPercentageValue = Number(leaveCashoutPercentage);
  const leaveCashoutPercentageValid =
    Number.isFinite(leaveCashoutPercentageValue) &&
    leaveCashoutPercentageValue >= 0 &&
    leaveCashoutPercentageValue <= 100;
  const previewCalculation = useMemo(() => {
    if (
      !calculation ||
      !hasCurrentCalculation ||
      !isEditable ||
      !Number.isFinite(rateValue) ||
      rateValue < 0 ||
      !leaveCashoutPercentageValid
    ) {
      return calculation;
    }

    const overtimeAmount = roundMoney(
      calculation.overtimeHours * rateValue
    );
    const paidLeaveBalanceDays = calculation.paidLeaveBalanceDays ?? 0;
    const leaveDaysEncashed = roundMoney(
      (paidLeaveBalanceDays * leaveCashoutPercentageValue) / 100
    );
    const leaveEncashmentAmount = roundMoney(
      ((calculation.lastDrawnBasicSalary ?? 0) /
        (calculation.leaveEncashmentDivisor ?? 22)) *
        leaveDaysEncashed
    );
    const grossEarnings = roundMoney(
      calculation.salaryPayable +
        calculation.pastSalaryArrears +
        overtimeAmount +
        leaveEncashmentAmount
    );
    return {
      ...calculation,
      overtimeRatePerHour: rateValue,
      overtimeAmount,
      leaveCashoutPercentage: leaveCashoutPercentageValue,
      leaveDaysEncashed,
      leaveEncashmentAmount,
      grossEarnings,
      netAmountPayable: grossEarnings,
      amountInWords: formatIndianCurrencyInWords(grossEarnings),
      hasUnpricedOvertime:
        calculation.overtimeHours > 0 && rateValue <= 0,
    };
  }, [
    calculation,
    hasCurrentCalculation,
    isEditable,
    leaveCashoutPercentageValid,
    leaveCashoutPercentageValue,
    rateValue,
  ]);

  const status = settlement?.status ?? "DRAFT";
  const settlementCanBeDownloaded =
    !!settlement &&
    (settlement.status === "INITIATED" ||
      settlement.status === "DISBURSED" ||
      (settlement.status === "GENERATED" && hasCurrentCalculation));

  useEffect(() => {
    if (routeError) return;

    const loadSettlement = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `/api/payslip/full-and-final?empid=${encodeURIComponent(empid)}`,
          { credentials: "include" }
        );
        const result = (await response.json()) as ApiResponse;
        if (!response.ok) {
          throw new Error(result.error || "Failed to load settlement details.");
        }

        setPreview(result.preview ?? null);
        setSettlement(result.settlement ?? null);
        const data = result.settlement?.data ?? result.preview;
        if (data) {
          setOvertimeRate(
            String(data.calculation.overtimeRatePerHour ?? 0)
          );
          setLeaveCashoutPercentage(
            String(data.calculation.leaveCashoutPercentage ?? 100)
          );
          setRejectionNote(result.settlement?.rejectionNote || "");
        }
      } catch (loadError) {
        const message =
          loadError instanceof Error
            ? loadError.message
            : "Failed to load settlement details.";
        setError(message);
      } finally {
        setLoading(false);
      }
    };

    void loadSettlement();
  }, [empid, routeError]);

  const renderValues = useMemo<DocumentRenderValues | null>(() => {
    if (!documentData || !previewCalculation) return null;
    const employee = documentData.employee;
    const currentDate = new Date().toISOString().slice(0, 10);
    const statementDate =
      settlement?.generatedAt?.slice(0, 10) ?? currentDate;
    return {
      referenceNo: previewCalculation.referenceNo,
      letterDate: statementDate,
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
      salaryPayablePeriod: previewCalculation.salaryPayablePeriod,
      salaryPayableBasis: `${previewCalculation.daysWorked} days worked; ${previewCalculation.daysAbsent} absent; ${previewCalculation.totalWorkingDays} working days and ${previewCalculation.weekends} weekends in the exit-month payroll calendar`,
      salaryPayable: formatDocumentAmount(
        previewCalculation.salaryPayable
      ),
      pastSalaryArrears: formatDocumentAmount(
        previewCalculation.pastSalaryArrears
      ),
      leaveEncashment: formatDocumentAmount(
        previewCalculation.leaveEncashmentAmount ?? 0
      ),
      leaveEncashmentBasis:
        previewCalculation.lastDrawnBasicSalary === undefined
          ? `${previewCalculation.leaveDaysEncashed ?? 0} of ${
              previewCalculation.paidLeaveBalanceDays ?? 0
            } paid leave days; recalculate to apply the updated basic-salary formula`
          : `${previewCalculation.leaveDaysEncashed ?? 0} of ${
              previewCalculation.paidLeaveBalanceDays ?? 0
            } paid leave days at ${previewCalculation.leaveCashoutPercentage ?? 100}% × ${formatCurrency(
              previewCalculation.lastDrawnBasicSalary
            )} ÷ ${previewCalculation.leaveEncashmentDivisor ?? 22} = ${formatCurrency(
              previewCalculation.leaveEncashmentPerDay ?? 0
            )} per day`,
      leaveBalanceAsOf: previewCalculation.leaveBalanceAsOf?.slice(0, 10) || "",
      paidLeaveBreakdown: previewCalculation.paidLeaveBalances ?? [],
      pastPayrollBreakdown: previewCalculation.arrearsPeriods.map((item) => ({
        period: item.period,
        status: item.status || "Unpaid",
        daysWorked: item.daysWorked ?? 0,
        totalWorkingDays: item.totalWorkingDays ?? 0,
        daysAbsent: item.daysAbsent ?? 0,
        weekends: item.weekends ?? 0,
        overtimeHours: item.overtimeHours ?? 0,
        grossSalary: formatDocumentAmount(item.grossSalary ?? 0),
        totalDeduction: formatDocumentAmount(item.totalDeduction ?? 0),
        netSalary: formatDocumentAmount(item.netSalary ?? 0),
        bonusAmount: formatDocumentAmount(item.bonusAmount ?? 0),
        amount: formatDocumentAmount(item.amount),
      })),
      bonusIncentive: "0.00",
      overtime: formatDocumentAmount(previewCalculation.overtimeAmount),
      reimbursement: "0.00",
      otherEarnings: "0.00",
      grossEarnings: formatDocumentAmount(previewCalculation.grossEarnings),
      deductions: "0.00",
      netAmountPayable: formatDocumentAmount(
        previewCalculation.netAmountPayable
      ),
      amountInWords: previewCalculation.amountInWords,
      authorizedSignatory:
        settlement?.status === "DISBURSED"
          ? settlement.disbursedBy || "Authorized Signatory"
          : "Pending final approval",
      company: documentData.company,
    };
  }, [
    documentData,
    previewCalculation,
    settlement,
  ]);

  const generatedDocumentHtml = useMemo(
    () =>
      renderValues
        ? fullAndFinalSettlementTemplate.render(renderValues)
        : "",
    [renderValues]
  );
  const documentHtml = settlement?.documentHtml || generatedDocumentHtml;

  const runStatusAction = async (
    nextStatus: "INITIATED" | "DISBURSED" | "REJECTED"
  ) => {
    if (!settlement) return;
    const payload: Record<string, string> = {
      uid: settlement.uid,
      status: nextStatus,
    };
    if (nextStatus === "REJECTED") {
      payload.rejectionNote = rejectionNote.trim();
    }

    setSaving(true);
    try {
      const response = await fetch("/api/payslip/full-and-final", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as ApiResponse;
      if (!response.ok || !result.settlement) {
        throw new Error(result.error || "Unable to update settlement status.");
      }
      setSettlement(result.settlement);
      setRejectionNote(result.settlement.rejectionNote || "");
      toast.success(result.message || "Settlement status updated.");
    } catch (actionError) {
      toast.error(
        actionError instanceof Error
          ? actionError.message
          : "Unable to update settlement status."
      );
    } finally {
      setSaving(false);
    }
  };

  const generateSettlement = async () => {
    if (!canGenerateSettlement || !documentData) return;
    setSaving(true);
    try {
      const response = await fetch("/api/payslip/full-and-final", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          empid,
          overtimeRatePerHour: rateValue,
          leaveCashoutPercentage: leaveCashoutPercentageValue,
        }),
      });
      const result = (await response.json()) as ApiResponse;
      if (!response.ok || !result.settlement) {
        throw new Error(result.error || "Unable to generate settlement.");
      }
      setSettlement(result.settlement);
      setPreview(null);
      setOvertimeRate(
        String(result.settlement.data.calculation.overtimeRatePerHour)
      );
      setLeaveCashoutPercentage(
        String(result.settlement.data.calculation.leaveCashoutPercentage ?? 100)
      );
      setRejectionNote(result.settlement.rejectionNote || "");
      toast.success(result.message || "Settlement generated.");
    } catch (generateError) {
      toast.error(
        generateError instanceof Error
          ? generateError.message
          : "Unable to generate settlement."
      );
    } finally {
      setSaving(false);
    }
  };

  const downloadStatement = async () => {
    if (!documentHtml || !settlement) return;
    setDownloading(true);
    try {
      let html = documentHtml;
      try {
        const logo = await getBase64ImageFromUrl("/LOGO.png");
        html = html.replace(/src=["']\/LOGO\.png["']/gi, `src="${logo}"`);
      } catch (logoError) {
        console.warn("The settlement PDF will be generated without the logo.", logoError);
      }

      const pdfBase64 = await htmlToPdfBase64(html);
      const binary = atob(pdfBase64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const safeEmployee = documentData?.employee.name
        .replace(/[^a-z0-9]+/gi, "_")
        .replace(/^_+|_+$/g, "");
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `Full_Final_Settlement_${safeEmployee || empid}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Settlement statement downloaded.");
    } catch (downloadError) {
      console.error("Failed to generate settlement PDF:", downloadError);
      toast.error("Failed to generate the settlement PDF.");
    } finally {
      setDownloading(false);
    }
  };

  const confirmInitiate = async () => {
    const confirmed = await swalConfirm(
      "Initiate this full and final settlement? It will be sent to a user with disbursement permission to disburse or reject it."
    );
    if (confirmed) await runStatusAction("INITIATED");
  };

  const confirmDisburse = async () => {
    const confirmed = await swalConfirm(
      "Confirm that the settlement amount has been paid to the employee?"
    );
    if (confirmed) await runStatusAction("DISBURSED");
  };

  const confirmReject = async () => {
    if (!rejectionNote.trim()) {
      toast.error("Enter a reason before rejecting the settlement.");
      return;
    }
    const confirmed = await swalConfirm(
      "Reject this settlement and return it to the initiator for correction?"
    );
    if (confirmed) await runStatusAction("REJECTED");
  };

  const sendSettlementEmail = async () => {
    if (!settlement || settlement.status !== "DISBURSED" || !documentHtml) {
      return;
    }

    setSendingEmail(true);
    try {
      let html = documentHtml;
      try {
        const logo = await getBase64ImageFromUrl("/LOGO.png");
        html = html.replace(/src=["']\/LOGO\.png["']/gi, `src="${logo}"`);
      } catch (logoError) {
        console.warn("The settlement email PDF will be generated without the logo.", logoError);
      }

      const pdfBase64 = await htmlToPdfBase64(html);
      const response = await fetch("/api/payslip/full-and-final/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ empid, pdfBase64 }),
      });
      const result = (await response.json()) as ApiResponse;
      if (!response.ok) {
        throw new Error(result.error || "Failed to send the settlement email.");
      }

      setEmailSent(true);
      toast.success(result.message || "Settlement statement sent by email.");
    } catch (emailError) {
      console.error("Failed to email settlement statement:", emailError);
      toast.error(
        emailError instanceof Error
          ? emailError.message
          : "Failed to send the settlement email."
      );
    } finally {
      setSendingEmail(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Full &amp; Final Settlement - HRMS</title>
      </Head>
      <main className="min-h-screen bg-slate-50">
        <header className="border-b border-slate-200 bg-white px-4 py-5 sm:px-8">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => router.back()}
                className="mt-1 rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Go back"
              >
                <ArrowLeft size={18} />
              </button>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-600">
                  Employee Exit
                </p>
                <h1 className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">
                  Full &amp; Final Settlement
                </h1>
                <p className="mt-1 text-sm text-slate-500">
                  Attendance-based final salary, overtime, unpaid payroll, and RBAC approvals.
                </p>
              </div>
            </div>
            {settlement && (
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  settlement.status === "DISBURSED"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : settlement.status === "REJECTED"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-indigo-200 bg-indigo-50 text-indigo-700"
                }`}
              >
                {settlement.status}
              </span>
            )}
          </div>
        </header>

        <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(380px,0.9fr)] sm:px-8">
          <section className="space-y-5">
            {routeError || error ? (
              <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <p className="font-semibold">Unable to prepare settlement</p>
                  <p className="mt-1">{routeError || error}</p>
                </div>
              </div>
            ) : documentData && calculation ? (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="rounded-lg bg-indigo-50 p-2.5 text-indigo-600">
                        <FileText size={20} />
                      </div>
                      <div>
                        <h2 className="font-semibold text-slate-900">
                          Employee &amp; exit details
                        </h2>
                        <p className="text-sm text-slate-500">
                          {documentData.employee.name} · {documentData.employee.empid}
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                      {documentData.employee.employmentType}
                    </span>
                  </div>
                  <dl className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Designation</dt>
                      <dd className="mt-1 text-sm font-medium text-slate-800">{documentData.employee.designation}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Department</dt>
                      <dd className="mt-1 text-sm font-medium text-slate-800">{documentData.employee.department}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Date of joining</dt>
                      <dd className="mt-1 text-sm font-medium text-slate-800">
                        {documentData.employee.dateOfJoining?.slice(0, 10) || "N/A"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Last working day</dt>
                      <dd className="mt-1 text-sm font-medium text-slate-800">
                        {documentData.employee.exitDate.slice(0, 10)}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-xs font-medium uppercase text-slate-400">Exit reason</dt>
                      <dd className="mt-1 text-sm text-slate-800">{documentData.employee.exitReason}</dd>
                    </div>
                  </dl>
                </section>
                
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
                        <Wallet size={20} />
                      </div>
                      <div>
                        <h2 className="font-semibold text-slate-900">Remaining paid leave</h2>
                        <p className="text-sm text-slate-500">
                          Paid leave balances from the leave balance records
                          {calculation.leaveBalanceAsOf
                            ? ` as of ${calculation.leaveBalanceAsOf.slice(0, 10)}`
                            : ""}
                          .
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">
                      {calculation.paidLeaveBalanceDays ?? 0} days
                    </span>
                  </div>
                  {isEditable &&
                    canGenerateSettlement &&
                    (calculation.lastDrawnBasicSalary === undefined ||
                      calculation.leaveBalanceAsOf === undefined) && (
                      <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                        This saved settlement predates the detailed leave and basic-salary calculation. Refresh the calculation before initiating it.
                      </p>
                    )}

                  {(calculation.paidLeaveBalances ?? []).length > 0 ? (
                    <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
                      <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,auto)] gap-4 bg-gray-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
                        <span>Paid leave type</span>
                        <span>Assigned</span>
                        <span>Used</span>
                        <span>Remaining</span>
                      </div>
                      {(calculation.paidLeaveBalances ?? []).map((balance) => (
                        <div
                          key={balance.leaveType}
                          className="grid grid-cols-[minmax(0,1fr)_repeat(3,auto)] gap-4 border-t border-slate-100 px-4 py-2.5 text-sm"
                        >
                          <span className="text-slate-700">{balance.leaveType}</span>
                          <span className="text-slate-700">
                            {balance.totalDays ?? "—"} days
                          </span>
                          <span className="text-slate-700">
                            {balance.usedDays ?? "—"} days
                          </span>
                          <span className="font-semibold text-slate-900">
                            {balance.remainingDays} days
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                      No remaining paid leave balance is available for cash-out.
                    </p>
                  )}

                  <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-3">
                    {isEditable &&
                    canGenerateSettlement &&
                    hasCurrentCalculation ? (
                      <label className="text-sm font-medium text-slate-700">
                        Leave cash-out percentage
                        <div className="relative mt-1.5">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            value={leaveCashoutPercentage}
                            onChange={(event) =>
                              setLeaveCashoutPercentage(event.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm focus:border-indigo-500 focus:outline-none"
                          />
                          <span className="absolute right-3 top-2 text-sm text-slate-400">%</span>
                        </div>
                      </label>
                    ) : (
                      <div>
                        <p className="text-xs font-medium uppercase text-slate-400">
                          Leave cash-out percentage
                        </p>
                        <p className="mt-2 text-sm font-semibold text-slate-800">
                          {calculation.leaveCashoutPercentage ?? 100}%
                        </p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-medium uppercase text-slate-400">
                        Leave days to encash
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-800">
                        {previewCalculation?.leaveDaysEncashed ??
                          calculation.leaveDaysEncashed ??
                          0}{" "}
                        days
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium uppercase text-slate-400">
                        Leave encashment amount
                      </p>
                      <p className="mt-2 text-sm font-semibold text-emerald-700">
                        {formatCurrency(
                          previewCalculation?.leaveEncashmentAmount ??
                            calculation.leaveEncashmentAmount ??
                            0
                        )}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {calculation.lastDrawnBasicSalary === undefined
                      ? "Refresh this saved calculation to view the last-drawn basic salary formula."
                      : `Leave encashment = last drawn basic salary ÷ ${
                          calculation.leaveEncashmentDivisor ?? 22
                        } × encashed leave days. Last drawn basic salary: ${formatCurrency(
                          calculation.lastDrawnBasicSalary
                        )}.`}
                  </p>
                  {!leaveCashoutPercentageValid && (
                    <p className="mt-2 text-sm text-rose-700">
                      Enter a cash-out percentage from 0 to 100.
                    </p>
                  )}
                </section>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
                      <Wallet size={20} />
                    </div>
                    <div>
                      <h2 className="font-semibold text-slate-900">Payroll calculation</h2>
                      <p className="text-sm text-slate-500">
                        Payroll attendance rules through the last working day.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Days worked</p>
                      <p className="mt-1 text-lg font-bold text-slate-900">
                        {calculation.daysWorked} / {calculation.totalWorkingDays + calculation.weekends}
                      </p>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">
                      Exit-month payroll calendar: {calculation.totalWorkingDays} working days and{" "}
                      {calculation.weekends} weekends; attendance is counted through the last working day.
                    </p>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Absent days</p>
                      <p className="mt-1 text-lg font-bold text-slate-900">{calculation.daysAbsent}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Overtime hours</p>
                      <p className="mt-1 text-lg font-bold text-slate-900">{calculation.overtimeHours}</p>
                    </div>
                  </div>

                  {calculation.currentMonthAlreadyPaid && (
                    <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      Final-month payroll is already disbursed; the settlement will not pay those wages twice.
                    </div>
                  )}

                  {calculation.arrearsPeriods.length > 0 ? (
                    <div className="mt-4 rounded-lg border border-slate-200">
                      <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <span>Unpaid past payroll included</span>
                        <span className="text-sm text-slate-900">
                          {formatCurrency(calculation.pastSalaryArrears)}
                        </span>
                      </div>
                      {calculation.arrearsPeriods.map((item) => (
                        <div
                          key={`${item.period}-${item.amount}`}
                          className="border-b border-slate-100 px-3 py-2.5 last:border-b-0"
                        >
                          <div className="flex items-center justify-between gap-4 text-sm">
                            <span className="text-slate-700">
                              {item.period}
                              {item.status ? ` · ${item.status}` : ""}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatCurrency(item.amount)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-500">
                            Worked {item.daysWorked ?? "—"} / {item.totalWorkingDays ?? "—"} days
                            {" · "}Absent {item.daysAbsent ?? "—"}
                            {" · "}Weekends {item.weekends ?? "—"}
                            {" · "}Overtime {item.overtimeHours ?? "—"} hours
                            {" · "}Gross {formatCurrency(item.grossSalary ?? 0)}
                            {" · "}Deductions {formatCurrency(item.totalDeduction ?? 0)}
                            {" · "}Net {formatCurrency(item.netSalary ?? 0)}
                            {" · "}Bonus {formatCurrency(item.bonusAmount ?? 0)}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-slate-500">
                      No unpaid past payroll amounts were found.
                    </p>
                  )}

                  {isEditable && canGenerateSettlement && (
                    <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                      <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                        Overtime rate per hour (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={overtimeRate}
                          onChange={(event) => setOvertimeRate(event.target.value)}
                          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  )}

                  {previewCalculation?.hasUnpricedOvertime && (
                    <p className="mt-3 text-sm text-rose-700">
                      Enter an overtime hourly rate before generating this statement.
                    </p>
                  )}

                  {canGenerateSettlement && isEditable && (
                    <button
                      type="button"
                      onClick={generateSettlement}
                      disabled={
                        saving ||
                        !documentData ||
                        !leaveCashoutPercentageValid ||
                        !!previewCalculation?.hasUnpricedOvertime
                      }
                      className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                      {settlement?.status === "REJECTED"
                        ? "Recalculate settlement"
                        : settlement
                          ? "Refresh calculation"
                          : "Generate settlement"}
                    </button>
                  )}
                  {!canGenerate && !settlement && (
                    <p className="mt-4 text-sm text-amber-700">
                      You can review this employee&apos;s settlement only; a payroll generator must create it first.
                    </p>
                  )}
                </section>


                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-violet-50 p-2.5 text-violet-700">
                      <ShieldCheck size={20} />
                    </div>
                    <div>
                      <h2 className="font-semibold text-slate-900">Initiation and disbursement</h2>
                      <p className="text-sm text-slate-500">
                        Initiate with {PERMISSION_KEYS.PAYSLIP_INITIATE}; a user with{" "}
                        {PERMISSION_KEYS.PAYSLIP_DISBURSED} can disburse or reject.
                      </p>
                    </div>
                  </div>

                  {settlement?.status === "INITIATED" && (
                    <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                      This settlement is locked after initiation. If rejected, the initiator can correct it and initiate it again.
                    </p>
                  )}

                  {settlement?.status === "GENERATED" &&
                    canInitiate &&
                    hasCurrentCalculation && (
                    <button
                      type="button"
                      onClick={confirmInitiate}
                      disabled={saving}
                      className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                      Initiate settlement
                    </button>
                  )}
                  {settlement?.status === "GENERATED" &&
                    canInitiate &&
                    !hasCurrentCalculation && (
                      <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                        Recalculate this saved settlement before initiating it.
                      </p>
                    )}
                  {settlement?.status === "GENERATED" &&
                    !canInitiate &&
                    hasCurrentCalculation && (
                    <p className="mt-4 flex items-center gap-2 text-sm text-amber-800">
                      <Clock3 size={16} />
                      Awaiting initiation ({PERMISSION_KEYS.PAYSLIP_INITIATE})
                    </p>
                  )}

                  {settlement?.status === "INITIATED" && canDisburse && (
                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={confirmDisburse}
                          disabled={saving}
                          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                          Mark as disbursed
                        </button>
                        <button
                          type="button"
                          onClick={confirmReject}
                          disabled={saving || !rejectionNote.trim()}
                          className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle size={16} />
                          Reject
                        </button>
                      </div>
                      <label className="block text-sm font-medium text-slate-700">
                        Rejection reason (required to reject)
                        <textarea
                          value={rejectionNote}
                          onChange={(event) => setRejectionNote(event.target.value)}
                          maxLength={2000}
                          rows={2}
                          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  )}
                  {settlement?.status === "INITIATED" && !canDisburse && (
                    <p className="mt-4 flex items-center gap-2 text-sm text-amber-800">
                      <Clock3 size={16} />
                      Awaiting disbursement decision ({PERMISSION_KEYS.PAYSLIP_DISBURSED})
                    </p>
                  )}
                  {settlement?.status === "REJECTED" && (
                    <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                      <p className="font-semibold">Settlement rejected</p>
                      <p className="mt-1">{settlement.rejectionNote || "No rejection note was recorded."}</p>
                      {canGenerateSettlement && (
                        <p className="mt-2 text-xs">
                          The initiator can correct the settlement and initiate it again.
                        </p>
                      )}
                    </div>
                  )}
                  {settlement?.status === "DISBURSED" && (
                    <>
                      <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                        <p className="font-semibold">Settlement disbursed</p>
                        <p className="mt-1">
                          Disbursed by {settlement.disbursedBy || "authorized user"}
                        </p>
                      </div>
                      {canDisburse && (
                        <button
                          type="button"
                          onClick={sendSettlementEmail}
                          disabled={sendingEmail || !documentHtml}
                          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {sendingEmail ? (
                            <Loader2 size={16} className="animate-spin" />
                          ) : (
                            <Mail size={16} />
                          )}
                          {sendingEmail
                            ? "Sending email..."
                            : emailSent
                              ? "Send settlement email again"
                              : "Send settlement by email"}
                        </button>
                      )}
                    </>
                  )}

                  {settlementCanBeDownloaded && (
                    <button
                      type="button"
                      onClick={downloadStatement}
                      disabled={downloading || !documentHtml}
                      className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                      Download statement PDF
                    </button>
                  )}
                  {status === "DRAFT" && (
                    <p className="mt-4 text-xs text-slate-500">
                      Generate and initiate the settlement before a user with disbursement permission can disburse it.
                    </p>
                  )}
                </section>
              </>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Settlement data is not available.
              </div>
            )}
          </section>

          <aside className="min-w-0">
            <div className="sticky top-4 rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div className="flex items-center gap-2">
                  <FileText size={17} className="text-indigo-600" />
                  <h2 className="text-sm font-semibold text-slate-900">Statement preview</h2>
                </div>
                {settlement && (
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {settlement.status}
                  </span>
                )}
              </div>
              <div className="max-h-[calc(100vh-7rem)] overflow-auto bg-slate-100 p-3 sm:p-5">
                {documentHtml ? (
                  <div
                    className="mx-auto min-h-[800px] max-w-[794px] bg-white p-4 shadow-sm sm:p-7"
                    dangerouslySetInnerHTML={{ __html: documentHtml }}
                  />
                ) : (
                  <div className="flex min-h-64 items-center justify-center text-sm text-slate-500">
                    Generate the settlement to preview the statement.
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </>
  );
}
