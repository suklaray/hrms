import {
  DocumentTemplate,
  DocumentRenderValues,
} from "@/types";
import { PERMISSIONS } from "@/rbac/permissions";

export const experienceLetterTemplate: DocumentTemplate = {
  id: PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
  name: "Experience Letter",
  permission: PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
  title: "Generate Experience Letter",
  fileNamePattern: "Experience_Letter_{employeeName}",

  fields: [
    {
      key: "referenceNo",
      label: "Reference Number",
      type: "text",
      required: true,
      defaultValue: "",
    },
    {
      key: "letterDate",
      label: "Letter Date",
      type: "text",
      required: true,
      defaultValue: "10th April 2026",
    },
    {
      key: "employeeName",
      label: "Employee Full Name",
      type: "text",
      required: true,
    },
    {
      key: "designation",
      label: "Designation",
      type: "text",
      required: true,
      defaultValue: "Full-Stack Web Developer",
    },
    {
      key: "employmentStartDate",
      label: "Employment Start Date",
      type: "text",
      required: true,
    },
    {
      key: "employmentEndDate",
      label: "Employment End Date",
      type: "text",
      required: true,
    },
    {
      key: "responsibilities",
      label: "Responsibilities",
      type: "textarea",
      required: true,
      defaultValue:
        "designing, developing, and maintaining web applications, handling both front-end and back-end technologies.",
    },
    {
      key: "signatoryName",
      label: "Signatory Name",
      type: "text",
      required: true,
      defaultValue: "Sukla Manna",
    },
    {
      key: "signatoryDesignation",
      label: "Signatory Designation",
      type: "text",
      required: true,
      defaultValue: "HR Director",
    },
  ],

  render(values: DocumentRenderValues) {
    const v = (key: string): string => {
      const value = values[key];
      return value == null ? "" : String(value);
    };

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

    const referenceNo = esc(v("referenceNo"));
    const letterDate = esc(v("letterDate") || "10th April 2026");
    const employeeName = esc(v("employeeName"));
    const designation = esc(
      v("designation") || "Full-Stack Web Developer"
    );
    const employmentStartDate = esc(v("employmentStartDate"));
    const employmentEndDate = esc(v("employmentEndDate"));
    const responsibilities = esc(
      v("responsibilities") ||
      "designing, developing, and maintaining web applications, handling both front-end and back-end technologies."
    );
    const signatoryName = esc(v("signatoryName") || "Sukla Manna");
    const signatoryDesignation = esc(
      v("signatoryDesignation") || "HR Director"
    );

    // Dynamically received company details
    const company = (values as any).company;

    const companyName = esc(company?.name || "");
    const companyAddress = esc(company?.address || "");
    const companyWebsite = esc(company?.website || "");
    const companyPhone = esc(company?.phone || "");
    const companyCin = esc(company?.cin || "");

    const websiteUrl = companyWebsite
      ? companyWebsite.startsWith("http")
        ? companyWebsite
        : `https://${companyWebsite}`
      : "";

    const displayWebsite = companyWebsite.replace(/^https?:\/\//i, "").replace(/\/$/, "");

    return `
<style>
  .experience-document {
    width: 100%;
    box-sizing: border-box;
    background: #ffffff;
    color: #000000;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 11pt;
    line-height: 1.5;
    padding: 34px 42px;
  }

  .experience-header {
  display: grid;
  grid-template-columns: 1fr 90px 2fr;
  gap: 12px;
  align-items: start;
  margin-bottom: 76px;
}

.experience-reference {
  white-space: nowrap;
  line-height: 1.6;
  font-size: 10pt;
  text-align: left;
}

.experience-logo-wrap {
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.experience-logo {
  width: 82px;
  height: 100px;
  object-fit: contain;
  display: block;
}

.experience-company {
  font-size: 10pt;
  line-height: 1.45;
  text-align: left;
}

.experience-company p {
  margin: 0 0 4px 0;
}

.experience-company a {
  color: #000000;
  text-decoration: none;
}

.experience-company-name {
  font-weight: bold;
  font-size: 11pt;
  margin-bottom: 3px;
}

  .experience-reference {
    width: 43%;
    text-align: left;
    white-space: nowrap;
    font-size: 10pt;
    line-height: 1.6;
  }

  .experience-company {
    width: 57%;
    text-align: left;
    font-size: 10pt;
    line-height: 1.45;
  }

  .experience-company-name {
    font-weight: bold;
    font-size: 11pt;
    margin-bottom: 3px;
  }

  .experience-company p {
    margin: 0 0 4px 0;
  }

  .experience-company a {
    color: #000000;
    text-decoration: none;
  }

  .experience-heading {
    text-align: center;
    font-size: 12pt;
    font-weight: bold;
    text-transform: uppercase;
    margin: 0 0 36px 0;
  }

  .experience-body {
    text-align: justify;
    line-height: 1.65;
    margin: 0 0 18px 0;
  }

  .experience-signoff {
    margin-top: 42px;
    line-height: 1.5;
  }

  .experience-signatory {
    margin-top: 38px;
    line-height: 1.5;
  }

  .experience-signatory p {
    margin: 0;
  }
  .experience-header {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 76px;
}

.experience-header td {
  vertical-align: top;
  padding: 0; 
}

.experience-logo {
  width: 82px;
  height: 100px;
  object-fit: contain;
  display: block;
  margin: 0 auto;
}
  @media print {
    .experience-document {
      padding: 34px 42px;
    }
  }
</style>

<div class="experience-document">

  <div class="experience-header">
  <div class="experience-reference">
    <div><strong>REF NO:</strong> ${referenceNo}</div>
    <div><strong>DATE:</strong> - ${letterDate}</div>
  </div>

  <div class="experience-logo-wrap">
    <img class="experience-logo" src="/LOGO.png" alt="Company Logo" />
  </div>

  <div class="experience-company">
    <div class="experience-company-name">${companyName}</div>

    <p>${companyAddress}</p>

    ${companyWebsite
      ? `<p>
            Website:
            <a href="${esc(websiteUrl)}" target="_blank" rel="noopener noreferrer">
              ${displayWebsite}
            </a>
          </p>`
      : ""
    }

    ${companyPhone ? `<p>M- ${companyPhone}</p>` : ""}
    ${companyCin ? `<p>CIN: ${companyCin}</p>` : ""}
  </div>
</div>
  <div class="experience-heading">
    TO WHOM IT MAY CONCERN
  </div>

  <p class="experience-body">
    This is to certify that <strong>${employeeName}</strong> is working with
    <strong>${companyName}</strong> as a
    <strong>${designation}</strong> from
    <strong>${employmentStartDate}</strong> to
    <strong>${employmentEndDate}</strong>.
  </p>

  <p class="experience-body">
    During their tenure with us, ${employeeName} has been responsible for
    ${responsibilities}
  </p>

  <p class="experience-body">
    We wish them continued success in their future endeavors.
  </p>

  <div class="experience-signoff">
    Sincerely,
  </div>

  <div class="experience-signatory">
    <p><strong>${signatoryName}</strong></p>
    <p>${signatoryDesignation}</p>
    <p><strong>${companyName}</strong></p>
  </div>

</div>
`;
  },
};