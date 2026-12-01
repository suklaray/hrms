// src/types/index.ts

export interface AuthUser {
  id: number | string;
  empid: string;
  name: string;
  role: string;
  roleId?: number | null;
  companyId?: string | null;
  email: string;
  verified?: string;
  form_submitted?: boolean;
  profile_photo?: string | null;
  position?: string | null; 
  isSuperAdmin?: boolean;
  permissions?: string[];
  rbacRole?: {
    id: number;
    name: string;
  } | null;
}

export interface DecodedToken {
  id: number | string;
  empid?: string;
  name?: string;
  role: string;
  roleId?: number | null;
  email?: string;
  companyId?: string | null;
  verified?: string;
  form_submitted?: boolean;
  iat?: number;
  exp?: number;
}

export interface ApiResponse<T = any> {
  success?: boolean;
  message?: string;
  error?: string;
  data?: T;
  type?: string;
  [key: string]: any;
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}
// ─── Document Generation (Offer Letter, No Dues, FFD, Experience, Appraisal) ──

export type DocumentFieldType =
  | "text"
  | "textarea"
  | "date"
  | "number"
  | "currency"
  | "select"
  | "hr-select"
  |"role-select"
  |"department-select";

export interface DocumentField {
  key: string;
  label: string;
  type: DocumentFieldType;
  required?: boolean;
  placeholder?: string;
  options?: { label: string; value: string }[];
  helpText?: string;
  defaultValue?: string;
  hidden?: boolean;
}

export interface CompanyDetails {
  name: string;
  address: string;
  website?: string | null;
  phone?: string | null;
  cin?: string | null;
}

export interface DocumentRenderValues {
  [key: string]: unknown;
  company?: CompanyDetails;
}
export interface DocumentTemplate {
  id: string;
  name: string;
  permission: string;
  title: string;
  fileNamePattern: string;
  fields: DocumentField[];
  render: (values: DocumentRenderValues) => string;
  prefill?: (record: any, user?: any) => Record<string, string>;
}
