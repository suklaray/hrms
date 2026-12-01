import { DocumentTemplate, DocumentRenderValues } from "@/types";
import { PERMISSIONS } from "@/rbac/permissions";

export const appraisalLetterTemplate: DocumentTemplate = {
  id: PERMISSIONS.APPRAISAL.DOWNLOAD_DOCUMENT,
  name: "Appraisal Letter",
  permission: PERMISSIONS.APPRAISAL.DOWNLOAD_DOCUMENT,
  title: "Generate Appraisal Letter",
  fileNamePattern: "Appraisal_Letter_{candidateName}",

  fields: [
    { key: "employeeName", label: "Employee Name", type: "text", required: true },
    { key: "designation", label: "Designation", type: "text", required: true },
    { key: "appraisalPeriod", label: "Appraisal Period", type: "text", required: true, placeholder: "e.g. FY 2024-25" },
    { key: "incrementPercentage", label: "Increment Percentage (%)", type: "number", required: true },
    { key: "previousSalary", label: "Previous Salary (Rs.)", type: "currency", required: true },
    { key: "revisedSalary", label: "Revised Salary (Rs.)", type: "currency", required: true },
    { key: "effectiveDate", label: "Effective Date", type: "date", required: true, defaultValue: new Date().toISOString().split("T")[0] },
    { key: "employeeAddress", label: "Employee Address", type: "textarea", placeholder: "Full address" },
    { key: "signatoryName", label: "Signatory Name", type: "hr-select", defaultValue: "Sukla Manna" },
    { key: "signatoryDesignation", label: "Signatory Designation", type: "text", defaultValue: "HR Director" },
  ],

  prefill: (record) => ({
    employeeName: record?.employeeName ?? record?.employee?.name ?? "",
    designation: record?.designation ?? record?.employee?.position ?? "",
    appraisalPeriod: record?.cycleName ?? record?.cycle?.name ?? "",
    effectiveDate: new Date().toISOString().split("T")[0],
  }),

  render(values: DocumentRenderValues) {
    const company = values.company as { name?: string; address?: string; website?: string; phone?: string; cin?: string } | undefined;

    const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c)
    );
    const fmt = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) ? n.toLocaleString("en-IN") : esc(v);
    };

    const companyName = esc(company?.name ?? "");
    const companyAddress = esc(company?.address ?? "");
    const companyWebsite = esc(company?.website ?? "");
    const companyPhone = esc(company?.phone ?? "");
    const companyCin = esc(company?.cin ?? "");
    const websiteUrl = companyWebsite
      ? companyWebsite.startsWith("http") ? companyWebsite : `https://${companyWebsite}`
      : "";

    const employeeName = esc(values.employeeName);
    const designation = esc(values.designation);
    const appraisalPeriod = esc(values.appraisalPeriod);
    const incrementPercentage = esc(values.incrementPercentage);
    const previousSalary = fmt(values.previousSalary);
    const revisedSalary = fmt(values.revisedSalary);
    const effectiveDate = esc(values.effectiveDate);
    const employeeAddress = esc(values.employeeAddress);
    const signatoryName = esc(values.signatoryName || "Sukla Manna");
    const signatoryDesignation = esc(values.signatoryDesignation || "HR Director");
    const referenceNo = esc(values.referenceNo);
    const letterDate = esc(values.letterDate);

    return `
<style>
  .appraisal-document {
    width: 100%;
    box-sizing: border-box;
    background: #fff;
    color: #000;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    padding: 34px 42px;
  }
  .appraisal-header {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 55px;
  }
  .appraisal-header td { vertical-align: top; padding: 0; }
  .appraisal-reference { width: 30%; white-space: nowrap; font-size: 10pt; line-height: 1.6; }
  .appraisal-logo-cell { width: 18%; text-align: center; }
  .appraisal-logo { width: 82px; height: 100px; object-fit: contain; }
  .appraisal-company { width: 52%; font-size: 10pt; line-height: 1.45; }
  .appraisal-company-name { font-weight: bold; font-size: 11pt; margin-bottom: 4px; }
  .appraisal-company p { margin: 0 0 4px; }
  .appraisal-company a { color: #000; text-decoration: none; }
  .appraisal-cin { text-align: right; margin-top: 28px; font-weight: bold; }
  .appraisal-employee { margin-bottom: 28px; line-height: 1.5; }
  .appraisal-subject { text-align: center; font-weight: bold; margin: 25px 0; }
  .appraisal-body { text-align: justify; line-height: 1.65; margin-bottom: 18px; }
  .appraisal-signoff { margin-top: 35px; }
  .appraisal-signatory { margin-top: 32px; line-height: 1.45; }
  .appraisal-signatory p { margin: 0; }
  .appraisal-employee-signature { text-align: right; margin-top: 65px; font-weight: bold; }
</style>

<div class="appraisal-document">
  <table class="appraisal-header">
    <tr>
      <td class="appraisal-reference">
        <div><strong>REF NO:</strong> ${referenceNo}</div>
        <div><strong>DATE:</strong> ${letterDate}</div>
      </td>
      <td class="appraisal-logo-cell">
        <img class="appraisal-logo" src="/LOGO.png" alt="Company Logo" />
      </td>
      <td class="appraisal-company">
        <div class="appraisal-company-name">${companyName}</div>
        <p>${companyAddress}</p>
        ${companyWebsite ? `<p>Website: <a href="${websiteUrl}">${companyWebsite.replace(/^https?:\/\//i, "")}</a></p>` : ""}
        ${companyPhone ? `<p>M- ${companyPhone}</p>` : ""}
      </td>
    </tr>
  </table>

  ${companyCin ? `<div class="appraisal-cin">CIN: ${companyCin}</div>` : ""}

  <div class="appraisal-employee">
    <strong>${employeeName}</strong>
    ${employeeAddress ? `<div>${employeeAddress}</div>` : ""}
  </div>

  <div class="appraisal-subject">Sub: Appraisal Letter as a ${designation}</div>

  <p class="appraisal-body">Dear ${employeeName},</p>

  <p class="appraisal-body">
    We are pleased to inform you that your performance appraisal for the financial year
    <strong>${appraisalPeriod}</strong> has been successfully completed.
  </p>

  <p class="appraisal-body">
    Based on your performance during the review period, and in recognition of your contributions
    to the organization, the Management is pleased to approve a revision of your compensation.
    Accordingly, your salary has been increased by <strong>${incrementPercentage}%</strong>,
    effective from <strong>${effectiveDate}</strong>.
  </p>

  <p class="appraisal-body">
    Your previous salary was <strong>Rs. ${previousSalary}/-</strong> and your revised salary
    is <strong>Rs. ${revisedSalary}/-</strong>.
  </p>

  <p class="appraisal-body">
    This revision is based on your current role, responsibilities, and performance, and shall
    be governed by the terms and conditions of your employment with the Company.
  </p>

  <p class="appraisal-body">
    We appreciate your services and look forward to your continued association and valuable
    contributions to ${companyName}.
  </p>

  <div class="appraisal-signoff">Sincerely,</div>

  <div class="appraisal-signatory">
    <p><strong>${signatoryName}</strong></p>
    <p>${signatoryDesignation}</p>
    <p><strong>${companyName}</strong></p>
  </div>

  <div class="appraisal-employee-signature">Signature of the Employee</div>
</div>
`;
  },
};
