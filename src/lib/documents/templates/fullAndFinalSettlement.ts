import {
  DocumentTemplate,
  DocumentRenderValues,
} from "@/types";
import { formatOrdinalDate } from "../../../utils/dateTime";
import { PERMISSIONS } from "@/rbac/permissions";

export const fullAndFinalSettlementTemplate: DocumentTemplate = {
  id: PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT,
  name: "Full & Final Settlement Statement",
  permission: PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT,
  title: "Generate Full & Final Settlement Statement",
  fileNamePattern: "Full_Final_Settlement_{employeeName}",

  fields: [
    {
      key: "referenceNo",
      label: "Reference Number",
      type: "text",
      required: true,
      placeholder: "e.g. RASS/F&F/0323/001",
    },
    {
      key: "letterDate",
      label: "Statement Date",
      type: "date",
      required: true,
      defaultValue: new Date().toISOString().split("T")[0],
    },
    {
      key: "employeeName",
      label: "Employee Name",
      type: "text",
      required: true,
    },
    {
      key: "employeeId",
      label: "Employee ID",
      type: "text",
      required: true,
    },
    {
      key: "department",
      label: "Department",
      type: "department-select",
      required: true,
    },
    {
      key: "designation",
      label: "Designation",
      type: "text",
      required: true,
    },
    {
      key: "employmentType",
      label: "Employment Type",
      type: "select",
      required: true,
      defaultValue: "Full-Time",
      options: [
        { label: "Full-Time", value: "Full-Time" },
        { label: "Part-Time", value: "Part-Time" },
        { label: "Contract", value: "Contract" },
        { label: "Internship", value: "Internship" },
      ],
    },
    {
      key: "joiningDate",
      label: "Date of Joining",
      type: "date",
      required: true,
    },
    {
      key: "lastWorkingDay",
      label: "Last Working Day",
      type: "date",
      required: true,
    },
    {
      key: "separationReason",
      label: "Reason for Separation",
      type: "textarea",
      required: true,
    },

    // Earnings
    {
      key: "salaryPayablePeriod",
      label: "Salary Payable Period",
      type: "text",
      placeholder: "e.g. December 2024 to 11 January 2025",
      required: true,
    },
    {
      key: "salaryPayable",
      label: "Salary Payable (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "pastSalaryArrears",
      label: "Past Salary Arrears (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "leaveEncashment",
      label: "Leave Encashment (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "bonusIncentive",
      label: "Bonus/Incentive (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "overtime",
      label: "Overtime (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "reimbursement",
      label: "Reimbursement (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "otherEarnings",
      label: "Other Earnings (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "grossEarnings",
      label: "Gross Earnings (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },

    // Settlement summary
    {
      key: "deductions",
      label: "Total Deductions (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "netAmountPayable",
      label: "Net Amount Payable (Rs.)",
      type: "currency",
      required: true,
      defaultValue: "0",
    },
    {
      key: "amountInWords",
      label: "Amount in Words",
      type: "textarea",
      required: true,
    },
    {
      key: "authorizedSignatory",
      label: "Authorized Signatory",
      type: "hr-select",
      required: true,
    },
  ],

  prefill: (employee, user) => ({
    employeeName: employee?.name ?? "",
    employeeId: employee?.empid ?? employee?.employee_id ?? "",
    department: employee?.department ?? "",
    designation: employee?.designation ?? employee?.position ?? "",
    employmentType: employee?.employment_type ?? "Full-Time",
    joiningDate: employee?.date_of_joining
      ? String(employee.date_of_joining).split("T")[0]
      : "",
    lastWorkingDay: employee?.last_working_day
      ? String(employee.last_working_day).split("T")[0]
      : "",
    authorizedSignatory: user?.name ?? "",
    salaryPayable: "0",
    pastSalaryArrears: "0",
    leaveEncashment: "0",
    bonusIncentive: "0",
    overtime: "0",
    reimbursement: "0",
    otherEarnings: "0",
    grossEarnings: "0",
    deductions: "0",
    netAmountPayable: "0",
  }),

  render(values: DocumentRenderValues) {
    const v = (key: string): string => {
      const value = values[key];
      return value == null ? "" : String(value);
    };

    // Escape user-provided values before inserting them into HTML.
    const esc = (value: string): string =>
      value.replace(/[&<>"']/g, (char) => {
        const entities: Record<string, string> = {
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        };
        return entities[char];
      });

    const money = (key: string): string => {
      const value = v(key).trim();
      return value ? `Rs. ${esc(value)}/-` : "—";
    };

    const date = (key: string): string => {
      const value = v(key).trim();
      if (!value) return "—";

      try {
        return esc(formatOrdinalDate(value));
      } catch {
        return esc(value);
      }
    };

    const company = values.company;

    if (!company) {
      throw new Error(
        "Company details are required to generate the settlement statement."
      );
    }

    const companyName = esc(company.name || "");
    const companyAddress = esc(company.address || "");
    const companyWebsiteUrl = company.website
      ? company.website.startsWith("http")
        ? esc(company.website)
        : `https://${esc(company.website)}`
      : "";
    const displayWebsite = esc(
      (company.website || "").replace(/^https?:\/\//i, "")
    );
    const companyPhone = esc(company.phone || "");
    const companyCin = esc(company.cin || "");

    const salaryPeriod = esc(v("salaryPayablePeriod"));
    const referenceNo = esc(v("referenceNo"));
    const employeeName = esc(v("employeeName"));
    const employeeId = esc(v("employeeId"));
    const department = esc(v("department"));
    const designation = esc(v("designation"));
    const employmentType = esc(v("employmentType"));
    const separationReason = esc(v("separationReason"));
    const amountInWords = esc(v("amountInWords"));
    const authorizedSignatory = esc(v("authorizedSignatory"));
    const paidLeaveRows = Array.isArray(values.paidLeaveBreakdown)
      ? values.paidLeaveBreakdown.filter(
          (row): row is Record<string, unknown> =>
            typeof row === "object" && row !== null && !Array.isArray(row)
        )
      : [];
    const paidLeaveSection =
      paidLeaveRows.length > 0
        ? `
  <div class="fnf-section-title">Paid Leave Balance</div>
  <p>Balance as of ${esc(v("leaveBalanceAsOf"))}</p>
  <table>
    <thead>
      <tr>
        <th>Leave Type</th>
        <th>Assigned</th>
        <th>Used</th>
        <th>Remaining</th>
      </tr>
    </thead>
    <tbody>
      ${paidLeaveRows
        .map(
          (row) => `
      <tr>
        <td>${esc(String(row.leaveType ?? ""))}</td>
        <td>${esc(String(row.totalDays ?? 0))}</td>
        <td>${esc(String(row.usedDays ?? 0))}</td>
        <td>${esc(String(row.remainingDays ?? 0))}</td>
      </tr>`
        )
        .join("")}
    </tbody>
  </table>`
        : "";
    const pastPayrollRows = Array.isArray(values.pastPayrollBreakdown)
      ? values.pastPayrollBreakdown.filter(
          (row): row is Record<string, unknown> =>
            typeof row === "object" && row !== null && !Array.isArray(row)
        )
      : [];
    const pastPayrollSection =
      pastPayrollRows.length > 0
        ? `
  <div class="fnf-section-title">Past Unpaid Payroll Details</div>
  <table>
    <thead>
      <tr>
        <th>Period / Status</th>
        <th>Attendance / Calendar</th>
        <th>Gross / Deductions / Net / Bonus</th>
        <th class="amount">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${pastPayrollRows
        .map(
          (row) => `
      <tr>
        <td>${esc(String(row.period ?? ""))}<br />${esc(String(row.status ?? "Unpaid"))}</td>
        <td>Worked ${esc(String(row.daysWorked ?? 0))} / ${esc(String(row.totalWorkingDays ?? 0))}<br />
          Absent ${esc(String(row.daysAbsent ?? 0))}; weekends ${esc(String(row.weekends ?? 0))}<br />
          Overtime ${esc(String(row.overtimeHours ?? 0))} hours</td>
        <td>Gross Rs. ${esc(String(row.grossSalary ?? "0"))}<br />
          Deductions Rs. ${esc(String(row.totalDeduction ?? "0"))}<br />
          Net Rs. ${esc(String(row.netSalary ?? "0"))}; bonus Rs. ${esc(String(row.bonusAmount ?? "0"))}</td>
        <td class="amount">Rs. ${esc(String(row.amount ?? "0"))}/-</td>
      </tr>`
        )
        .join("")}
    </tbody>
  </table>`
        : "";

    return `
<style>
  .fnf-document {
    font-family: "Times New Roman", Times, serif;
    font-size: 10.5pt;
    line-height: 1.3;
    color: #000;
    background: #fff;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    overflow-wrap: anywhere;
  }

  .fnf-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 82px minmax(0, 2fr);
    gap: 12px;
    align-items: center;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    margin-bottom: 30px;
  }

  .fnf-header > div {
    min-width: 0;
    box-sizing: border-box;
  }

  .fnf-reference {
    line-height: 1.6;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
  }

  .fnf-header > div:nth-child(2) {
    display: flex;
    justify-content: center;
    align-items: center;
  }

  .fnf-company {
    min-width: 0;
    text-align: left;
    line-height: 1.35;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .fnf-company-name {
    font-weight: bold;
    font-size: 11pt;
    overflow-wrap: anywhere;
  }

  .offer-logo {
    width: 82px;
    height: 100px;
    max-width: 100%;
    object-fit: contain;
    display: block;
    margin: 0 auto;
  }

  .fnf-company-name {
    font-weight: bold;
    font-size: 11pt;
  }

  .fnf-logo {
    width: 65px;
    height: 65px;
    object-fit: contain;
    display: block;
    margin: 0 auto 8px;
  }

  .fnf-title {
    text-align: center;
    font-weight: bold;
    font-size: 14pt;
    text-decoration: underline;
    margin: 30px 0 22px;
  }

  .fnf-section-title {
    font-weight: bold;
    font-size: 11pt;
    margin: 18px 0 8px;
  }

  .fnf-document table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
    table-layout: fixed;
  }

  .fnf-document th,
  .fnf-document td {
    border: 1px solid #000;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  .fnf-document th {
    font-weight: bold;
    background: #f2f2f2;
  }

  .fnf-document .amount {
    text-align: right;
    white-space: nowrap;
  }

  .fnf-document .total-row td {
    font-weight: bold;
  }

  .fnf-document .summary-table td:first-child {
    width: 38%;
    font-weight: bold;
  }

  .fnf-approval {
    margin-top: 34px;
    page-break-inside: avoid;
  }

  .fnf-signature-line {
    margin-top: 42px;
    width: 220px;
    border-top: 1px solid #000;
    padding-top: 6px;
  }

  .fnf-acknowledgement {
    margin-top: 36px;
    page-break-inside: avoid;
  }

  .fnf-document p {
    margin: 8px 0;
  }

  @media print {
    .fnf-document {
      width: 100%;
    }

    .fnf-document tr {
      page-break-inside: avoid;
    }
  }
</style>

<div class="fnf-document">
  <div class="fnf-header">
    <div class="fnf-reference">
      <div><strong>REF NO:</strong> ${referenceNo}</div>
      <div><strong>DATE:</strong> ${date("letterDate")}</div>
    </div>
    <div>
      <img class="offer-logo" src="/LOGO.png" alt="Company Logo" />
    </div>
    <div class="fnf-company">
      <div class="fnf-company-name">${companyName}</div>
      <strong>${companyAddress}</strong><br />
      ${companyWebsiteUrl
        ? `Website: <a href="${companyWebsiteUrl}" target="_blank" rel="noopener noreferrer">${displayWebsite}</a><br />`
        : ""}
      M- ${companyPhone}<br /><br />
      <strong>CIN: ${companyCin}</strong>
    </div>
  </div>

  <div class="fnf-title">
    FULL &amp; FINAL SETTLEMENT STATEMENT
  </div>

  <div class="fnf-section-title">Employee Information</div>

  <table>
    <thead>
      <tr>
        <th style="width: 42%">Particular</th>
        <th>Details</th>
      </tr>
    </thead>
    <tbody>
      <tr><td>Employee Name</td><td>${employeeName}</td></tr>
      <tr><td>Employee ID</td><td>${employeeId}</td></tr>
      <tr><td>Department</td><td>${department}</td></tr>
      <tr><td>Designation</td><td>${designation}</td></tr>
      <tr><td>Employment Type</td><td>${employmentType}</td></tr>
      <tr><td>Date of Joining</td><td>${date("joiningDate")}</td></tr>
      <tr><td>Last Working Day</td><td>${date("lastWorkingDay")}</td></tr>
      <tr><td>Reason for Separation</td><td>${separationReason}</td></tr>
    </tbody>
  </table>

  <div class="fnf-section-title">Earnings</div>

  <table>
    <thead>
      <tr>
        <th style="width: 36%">Particular</th>
        <th style="width: 38%">Calculation</th>
        <th style="width: 26%" class="amount">Amount</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>Salary Payable</td>
        <td>${salaryPeriod}<br />${esc(v("salaryPayableBasis"))}</td>
        <td class="amount">${money("salaryPayable")}</td>
      </tr>
      <tr>
        <td>Past Salary Arrears</td>
        <td>Unpaid prior payroll periods; details follow</td>
        <td class="amount">${money("pastSalaryArrears")}</td>
      </tr>
      <tr>
        <td>Leave Encashment</td>
        <td>${esc(v("leaveEncashmentBasis") || "No eligible leave encashed")}</td>
        <td class="amount">${money("leaveEncashment")}</td>
      </tr>
      <tr>
        <td>Bonus/Incentive</td>
        <td>As applicable</td>
        <td class="amount">${money("bonusIncentive")}</td>
      </tr>
      <tr>
        <td>Overtime</td>
        <td>As applicable</td>
        <td class="amount">${money("overtime")}</td>
      </tr>
      <tr>
        <td>Reimbursement</td>
        <td>As applicable</td>
        <td class="amount">${money("reimbursement")}</td>
      </tr>
      <tr>
        <td>Other Earnings</td>
        <td>As applicable</td>
        <td class="amount">${money("otherEarnings")}</td>
      </tr>
      <tr class="total-row">
        <td colspan="2">Gross Earnings</td>
        <td class="amount">${money("grossEarnings")}</td>
      </tr>
    </tbody>
  </table>

  ${paidLeaveSection}

  ${pastPayrollSection}

  <div class="fnf-section-title">Settlement Summary</div>

  <table class="summary-table">
    <tbody>
      <tr>
        <td>Gross Earnings</td>
        <td>${money("grossEarnings")}</td>
      </tr>
      <tr>
        <td>Total Deductions</td>
        <td>${money("deductions")}</td>
      </tr>
      <tr class="total-row">
        <td>Net Amount Payable</td>
        <td>${money("netAmountPayable")}</td>
      </tr>
      <tr>
        <td>Amount in Words</td>
        <td>${amountInWords}</td>
      </tr>
    </tbody>
  </table>

  <div class="fnf-approval">
    <div class="fnf-section-title">Approvals</div>
    <div class="fnf-signature-line">
      <strong>Authorized Signatory</strong><br />
      ${authorizedSignatory}
    </div>
  </div>

  <div class="fnf-acknowledgement">
    <div class="fnf-section-title">Employee Acknowledgement</div>
    <p>
      I acknowledge receipt of my Full &amp; Final Settlement Statement.
    </p>
    <p>Signature: ______________________________</p>
    <p>Date: __________________________________</p>
  </div>
</div>
`;
  },
};