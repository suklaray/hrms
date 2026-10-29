import { DocumentTemplate } from "@/types";
import { PERMISSIONS } from "@/rbac/permissions";
import { offerLetterTemplate } from "./templates/offerLetter";

export const DOCUMENT_REGISTRY: Record<string, DocumentTemplate> = {
  [PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER]: offerLetterTemplate,
};

export function getTemplate(id: string): DocumentTemplate | undefined {
  return DOCUMENT_REGISTRY[id];
}

export function listTemplatesForPermissions(perms: Set<string>): DocumentTemplate[] {
  return Object.values(DOCUMENT_REGISTRY).filter((t) => perms.has(t.permission));
}
