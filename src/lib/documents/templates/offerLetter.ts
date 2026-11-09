// lib/documents/templates/offerLetter.ts
import { DocumentTemplate, DocumentRenderValues } from "@/types";
import { formatOrdinalDate, formatOrdinalDateWithWeekday } from "../../../utils/dateTime";
import { PERMISSIONS } from "@/rbac/permissions";

export const offerLetterTemplate: DocumentTemplate = {
  id: PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER,
  name: "Offer Letter",
  permission: PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER,
  title: "Generate Offer Letter",
  fileNamePattern: "Offer_Letter_{candidateName}",

  fields: [
    {
      key: "salutation", label: "Salutation", type: "select", required: true,
      defaultValue: "Miss.",
      options: [
        { label: "Miss.", value: "Miss." },
        { label: "Mr.", value: "Mr." },
        { label: "Ms.", value: "Ms." },
        { label: "Mrs.", value: "Mrs." },
      ]
    },
    { key: "candidateName", label: "Candidate Name", type: "text", required: true },
    {
      key: "fatherName", label: "Father's Name", type: "text",
      placeholder: "e.g. John Doe", helpText: "Will render as 'D/O- {name}' (or S/O)"
    },
    { key: "candidateAddress", label: "Candidate Address", type: "textarea", placeholder: "Full address" },
    {
      key: "designation", label: "Designation", type: "text", required: true,
      defaultValue: "Full Stack Web Developer"
    },
    {
      key: "department", label: "Department", type: "department-select", required: true,
      defaultValue: "Development"
    },
    {
      key: "joiningDate", label: "Date of Joining", type: "date", required: true,
      defaultValue: new Date().toISOString().split("T")[0],
    },
    { key: "salary", label: "Monthly Gross Salary (Rs.)", type: "currency", required: true, defaultValue: "10000" },
    {
      key: "workHours", label: "Work Hours", type: "text",
      defaultValue: "12:00 PM to 9:00 PM, Monday to Friday"
    },
    {
      key: "probationMonths", label: "Probation Period", type: "number",
      defaultValue: "6", helpText: "e.g. 1,3"
    },
    { key: "casualLeave", label: "Casual Leave (days)", type: "number", defaultValue: "12" },
    { key: "sickLeave", label: "Sick Leave (days)", type: "number", defaultValue: "5" },
    { key: "noticePeriodProbation", label: "Notice Period — probation (working days)", type: "number", defaultValue: "15" },
    { key: "hrName", label: "HR Signatory Name", type: "hr-select", defaultValue: "Sukla Manna" },
  ],

  prefill: (c, user) => ({
    candidateName: c?.name ?? "",
    candidateAddress: c?.address ?? "",
    fatherName: c?.father_name ?? "",
    designation: c?.designation ?? c?.role ?? "Full Stack Web Developer",
    joiningDate: c?.joining_date ?? new Date().toISOString().split("T")[0],
    hrName: user?.name ?? "Sukla Manna",
  }),

  render(values: DocumentRenderValues) {
    const salutation = values.salutation as string;
    const candidateName = values.candidateName as string;
    const fatherName = values.fatherName as string;
    const candidateAddress = values.candidateAddress as string;
    const designation = values.designation as string;
    const joiningDate = values.joiningDate as string;
    const salary = values.salary as string;
    const workHours = values.workHours as string;
    const probationMonths = values.probationMonths as string;
    const casualLeave = values.casualLeave as string;
    const sickLeave = values.sickLeave as string;
    const noticePeriodProbation = values.noticePeriodProbation as string;
    const hrName = values.hrName as string;
    const referenceNo = values.referenceNo as string;
    const letterDate = values.letterDate as string;
    const company = values.company;

    if (!company) {
      throw new Error("Company details are required to generate the offer letter.");
    }
    const firstName = (candidateName || "").split(" ")[0];
    const joiningOrdinal = formatOrdinalDate(joiningDate);
    const joiningWithWeekday = formatOrdinalDateWithWeekday(joiningDate);

    // Father-name prefix depends on salutation (D/O for Miss/Ms/Mrs, S/O for Mr)
    const relationPrefix = salutation === "Mr." ? "S/O-" : "D/O-";

    return `
<style>
  .offer-letter {
    font-family: "Times New Roman", Times, serif;
    font-size: 11pt;
    line-height: 1.25;
    color: #000;
    background: #fff;
    width: 100%;
  }

  .offer-header {
    display: grid;
    grid-template-columns: 1fr 90px 2fr;
    gap: 12px;
    align-items: start;
    margin-bottom: 64px;
  }

  .offer-reference {
    white-space: nowrap;
    line-height: 1.5;
  }

  .offer-logo {
    width: 82px;
    height: 100px;
    object-fit: contain;
    display: block;
    margin: 0 auto;
  }

  .offer-company {
    font-size: 10.5pt;
    line-height: 1.3;
  }
  .offer-company-name {
    font-weight: bold;
    font-size: 11pt;
  } 
  .offer-candidate {
    margin-bottom: 34px;
    line-height: 1.5;
  }
  .offer-candidate > div {
    margin-bottom: 2px;
  }
  .offer-subject {
    text-align: center;
    font-weight: bold;
    text-decoration: underline;
    margin: 0 0 24px;
  }

  .offer-letter p {
    text-align: justify;
    margin: 0 0 16px;
  }

  .offer-letter ol {
    padding-left: 24px;
  }

  .offer-letter li {
    padding-left: 3px;
    margin-bottom: 12px;
    text-align: justify;
  }

  .offer-letter li > strong {
    font-style: italic;
  }

  .offer-signature {
    margin-top: 32px;
  }

  .offer-acceptance {
    margin-top: 48px;
  }

  @media print {
    .offer-letter {
      width: 100%;
    }

    .offer-letter li {
      break-inside: avoid;
    }
  }
</style>

<div class="offer-letter">
  <div class="offer-header">
    <div class="offer-reference">
      <div><strong>REF NO:</strong> ${referenceNo || ""}</div>
      <div><strong>DATE:</strong> ${formatOrdinalDate(letterDate)}</div>
    </div>

    <div>
      <img class="offer-logo" src="/LOGO.png" alt="Company Logo" />
    </div>

    <div class="offer-company">
      <div class="offer-company-name">
        ${company.name}
      </div>
      <strong>${company.address}</strong><br />
      Website:
      <a href="${company.website}" target="_blank" rel="noopener noreferrer">
        ${(company.website || "").replace(/^https?:\/\//i, "")}
      </a>
      / www.rakolsoft.com<br />
      M- ${company.phone}<br /><br />
      <strong>CIN: ${company.cin}</strong>
    </div>
  </div>
<div class="offer-candidate">
  <div><strong>${salutation} ${candidateName}</strong></div>

  ${fatherName
        ? `<div><strong>${relationPrefix} ${fatherName}</strong></div>`
        : ""
      }

  ${candidateAddress
        ? `<div><strong>${candidateAddress}</strong></div>`
        : ""
      }
</div>
  <div class="offer-subject">
    Sub: Offer Letter as a ${designation}
  </div>

  <p>Dear ${firstName},</p>
<p>
  With reference to our discussion, we are pleased to have the privilege to inform you
  that you have been selected as the ${designation} at our organization
  <strong>${company.name}</strong>.
</p>

<p>
  We hope you will prove yourself to be a very hardworking and reliable worker for our
  organization. We hope that your skill in website-related workings and knowledge in
  web development and designing will help our clients and co-workers very much.
</p>

<p>
  We hope your skills in website-related work will be very beneficial for our clients.
  The first day of your work will be <strong>${joiningOrdinal}</strong>. We hope our
  members will enjoy your hard work, friendly behavior, and good nature.
</p>

<p>
  We hope we will be able to give our clients exemplary service with the help of your
  ability and hard work.
</p>

<p>Your employment will be governed by the following terms and conditions:</p>

<ol>

  <li>
    <strong>Commencement of Employment</strong>&nbsp;&nbsp;
    Your employment will be effective, as of <strong>${joiningWithWeekday}</strong>.
  </li>

  <li>
    <strong>Salary</strong>&nbsp;&nbsp;
    You will be paid a monthly gross salary of <strong>Rs. ${salary}/-</strong> per month.
  </li>

  <li>
    <strong>Place of Posting</strong>&nbsp;&nbsp;
    As a ${designation} in its function based on ${company.address}
  </li>

  <li>
    <strong>Hour of Work</strong><br>
    Your working hours will be <strong>${workHours}</strong> as per the current company
    policy and according to project need day and time can be changed.
  </li>

  <li>
    <strong>Salary Increase</strong>&nbsp;&nbsp;
    Increase in your salary will be reviewed periodically as per the policy of the
    Company. Increments in the salary range will be based on demonstrated results and
    effectiveness of performance during the period of review.
  </li>

  <li>
    <strong>Probation Period</strong><br>
    You will be on probation for a period of <strong>${probationMonths} Months</strong>
    from the date of joining. On satisfactory completion of the probation period, you
    will be confirmed in service. If not confirmed after three months, this order will
    continue to be in operation, and the probation period will stand extended
    automatically till further notice.
  </li>

  <li>
    <strong>Leave/Holidays</strong><br>
    You are entitled to casual leave of ${casualLeave} days.<br><br>
    You are entitled to ${sickLeave} working days of paid sick leave.<br><br>
    The Company shall notify a list of declared holidays in the beginning of each year.
  </li>

  <li>
    <strong>Travel</strong><br>
    Whenever you are required to undertake travel on Company work, you will be
    reimbursed travel expenses as per Company rules.
  </li>

  <li>
    <strong>Responsibilities</strong><br>
    In view of your office, you must effectively perform to ensure results. Your
    performance would be reviewed as per the Company's Performance Management System.
  </li>

  <li>
    <strong>Notice Period</strong><br>
    While on probation, this appointment may be terminated by either side by giving
    ${noticePeriodProbation} working days' notice, or ${noticePeriodProbation} working
    days salary in lieu of notice period.<br><br>
    On confirmation, this appointment may be terminated by either side by giving one
    months' notice or one months' salary in lieu of notice period.<br><br>
    Should you resign after confirmation, the Company will have the option to accept
    your resignation either with immediate effect, and pay you one months' salary in
    lieu of notice period or accept it effective any day up to the end of the notice
    period and pay you salary for the remaining period from the acceptance of
    resignation till the end of the notice period.
  </li>

  <li>
    <strong>Transfer</strong><br>
    You will be liable to be transferred to any other department or establishment or
    branch or subsidiary of the Company in India or abroad. In such a case, you will
    be governed by the terms and conditions of service as applicable to the new
    assignment.
  </li>

  <li>
    <strong>Other work</strong><br>
    Your position with the Company calls for whole time employment and you will devote
    yourself exclusively to the business of the Company. You will not take up any other
    work for remuneration (part time or otherwise) or work on advisory capacity or be
    interested directly or indirectly (except as shareholder or debenture holder) in
    any other trade or business during your employment with the Company, without
    written permission from the Company.
  </li>

  <li>
    <strong>Conflict of Interest</strong><br>
    You will not seek full time or part time job or be involved in any way with
    competitor's business activities either directly or indirectly during your
    employment with the Company.
  </li>

  <li>
    <strong>Applicability of Company Policy</strong><br>
    The Company shall be entitled to make policy declarations from time to time
    pertaining to matters like leave entitlement, maternity leave, employees' benefits,
    working hours, transfer policies, etc., and may alter the same from time to time at
    its sole discretion. All such policy decisions of the Company shall be binding on
    you and shall override this Agreement to that extent.
  </li>

  <li>
    <strong>Confidential Information</strong><br>
    You will not, at any time, without the consent of the Company disclose or divulge or
    make public except under legal obligation, any information regarding Company's
    affairs of administration or research carried out, whether the same may be confided
    to you or become known to you, in the course of your service or otherwise.<br><br>
    You must always maintain the highest degree of confidentiality and keep as
    confidential the records, documents and other Confidential Information relating to
    the business of the Company which may be known to you or confided in you by any
    means and you will use such records, documents and information only in a duly
    authorized manner in the interest of the Company. For the purposes of this clause
    'Confidential Information' means information about the Company's business and that
    of its customers which is not available to the general public and which may be
    learnt by you in the course of your employment. This includes, but is not limited
    to, information relating to the organization, its customer lists, employment
    policies, personnel, and information about the Company's products, processes
    including ideas, concepts, projections, technology, manuals, drawing, designs,
    specifications, and all papers, resumes, records and other documents containing
    such Confidential Information.<br><br>
    At no time, will you remove any Confidential Information from the office without
    permission.<br><br>
    Your duty to safeguard and not discloses Confidential Information will survive the
    expiration or termination of this Agreement and/or your employment with the
    Company.<br><br>
    Breach of the conditions of this clause will render you liable to summary dismissal
    under clause above in addition to any other remedy the Company may have against you
    in law.
  </li>

  <li>
    <strong>Contract/Bond with Previous Employers</strong><br>
    It will be your personal responsibility to discharge all obligations arising out of
    any contract or bond with previous employers.
  </li>

  <li>
    <strong>On Termination</strong><br>
    On termination of this contract, you will immediately give up to the Company all
    correspondence, specifications, documents, market data, cost data or records, etc.
    belonging to the Company or relating to its business and shall not make or retain
    any copies of these items.
  </li>

  <li>
    <strong>General</strong><br>
    The above terms and conditions are based on Company Policy, Procedures and other
    Rules and Regulations currently applicable to the Company's employees and are
    subject to amendments and adjustments from time to time.
  </li>

</ol>

<p>
  We are consciously endeavoring to build an atmosphere of trust openness,
  responsiveness, autonomy and growth among all member of
  ${company.name.replace("PRIVATE LIMITED", "PVT LTD")} family. As a new entrant we
  would like you to whole-heartedly contribute in this process and hope that our
  Association will be professionally meaningful and mutually beneficial. As a token of
  your acceptance of the above terms and conditions, you are requested to sign that
  duplicate copy of this offer letter and return to us.
</p>

<div class="signature">
  <p>Sincerely,</p>
  <br><br><br>
  <p>
    <strong style="text-transform: capitalize;">${hrName}</strong><br>
    HR Director<br>
    HR Director ${company.name.replace("PRIVATE LIMITED", "PVT LTD")}
  </p>
</div>

<div class="acceptance" style="margin-top:40px;">
  <p><strong>NAME OF THE CANDIDATE:</strong> __________________________</p>
  <p><strong>DATE OF JOINING:</strong> __________________________</p>
  <br>
  <p>
    I hereby accept the terms and conditions stated in the above offer letter and shall
    abide by the same.
  </p>
  <br><br>
  <p><strong>Signature of the Candidate</strong></p>
</div>
`;
  },
};