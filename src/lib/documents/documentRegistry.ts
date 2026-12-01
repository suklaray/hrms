import { DocumentTemplate } from "@/types";
import { PERMISSIONS } from "@/rbac/permissions";
import { offerLetterTemplate } from "./templates/offerLetter";
import { fullAndFinalSettlementTemplate } from "./templates/fullAndFinalSettlement";
import { experienceLetterTemplate } from "./templates/experienceLetter";
import { appraisalLetterTemplate } from "./templates/appraisalLetter";

export const DOCUMENT_REGISTRY: Record<string, DocumentTemplate> = {
  [PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER]: offerLetterTemplate,
  [PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT]: fullAndFinalSettlementTemplate,
  [PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER]: experienceLetterTemplate,
  [PERMISSIONS.APPRAISAL.DOWNLOAD_DOCUMENT]: appraisalLetterTemplate,
};

export function getTemplate(id: string): DocumentTemplate | undefined {
  return DOCUMENT_REGISTRY[id];
}

export function listTemplatesForPermissions(perms: Set<string>): DocumentTemplate[] {
  return Object.values(DOCUMENT_REGISTRY).filter((t) => perms.has(t.permission));
}
