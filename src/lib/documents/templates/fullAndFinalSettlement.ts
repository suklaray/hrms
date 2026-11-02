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
      key: "separationType",
      label: "Separation Type",
      type: "select",
      required: true,
      options: [
        { label: "Resignation", value: "Resignation" },
        { label: "Termination", value: "Termination" },
        { label: "Retirement", value: "Retirement" },
        { label: "End of Contract", value: "End of Contract" },
        { label: "Other", value: "Other" },
      ],
    },
    {
      key: "separationReason",
      label: "Reason for Separation",
      type: "textarea",
      required: true,
    },
    {
      key: "reportingManager",
      label: "Reporting Manager",
      type: "text",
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
      key: "transactionDetails",
      label: "Transaction Details",
      type: "text",
      placeholder: "e.g. UTR number and payment date",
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
    reportingManager: employee?.reporting_manager ?? "",
    authorizedSignatory: user?.name ?? "",
    salaryPayable: "0",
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
    const companyWebsite = esc(company.website || "");
    const companyPhone = esc(company.phone || "");
    const companyCin = esc(company.cin || "");

    const salaryPeriod = esc(v("salaryPayablePeriod"));
    const referenceNo = esc(v("referenceNo"));
    const employeeName = esc(v("employeeName"));
    const employeeId = esc(v("employeeId"));
    const department = esc(v("department"));
    const designation = esc(v("designation"));
    const employmentType = esc(v("employmentType"));
    const separationType = esc(v("separationType"));
    const separationReason = esc(v("separationReason"));
    const reportingManager = esc(v("reportingManager"));
    const amountInWords = esc(v("amountInWords"));
    const transactionDetails = esc(v("transactionDetails"));
    const authorizedSignatory = esc(v("authorizedSignatory"));

    return `
<style>
  .fnf-document {
    font-family: "Times New Roman", Times, serif;
    font-size: 10.5pt;
    line-height: 1.3;
    color: #000;
    background: #fff;
    width: 100%;
  }

  .fnf-header {
    display: grid;
    grid-template-columns: 1fr 2fr;
    gap: 20px;
    align-items: start;
    margin-bottom: 42px;
  }

  .fnf-reference {
    line-height: 1.6;
    white-space: nowrap;
  }

  .fnf-company {
    text-align: left;
    line-height: 1.35;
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

    <div class="fnf-company">
      <div class="fnf-company-name">${companyName}</div>
      <strong>${companyAddress}</strong><br />
      Website:
      <a href="${companyWebsite}" target="_blank" rel="noopener noreferrer">
        ${(company.website || "").replace(/^https?:\/\//i, "")}
      </a><br />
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
      <tr><td>Separation Type</td><td>${separationType}</td></tr>
      <tr><td>Reason for Separation</td><td>${separationReason}</td></tr>
      <tr><td>Reporting Manager</td><td>${reportingManager}</td></tr>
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
        <td>${salaryPeriod}</td>
        <td class="amount">${money("salaryPayable")}</td>
      </tr>
      <tr>
        <td>Leave Encashment</td>
        <td>As applicable</td>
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
      <tr>
        <td>Transaction Details</td>
        <td>${transactionDetails}</td>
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