"use client";

import { useMemo, useState, useRef, useEffect } from "react";
import { X, FileText, Download, Save, Send, Eye, Pencil, RotateCcw, Lock } from "lucide-react";
import { toast } from "react-toastify";
import axios from "axios";
import { DocumentTemplate } from "@/types";
import { PERMISSIONS } from "@/rbac/permissions";
import { formatOrdinalDate } from "@/utils/dateTime";   // single source of truth
import { swalConfirm } from "@/utils/confirmDialog";
import { paginatePdf } from "paginate-pdf";
import { htmlToPdfBase64, getBase64ImageFromUrl } from "@/utils/pdf";
interface HrOption {
  empid: string;
  name: string;
  roleName: string;
  designation: string;
}

interface RoleOption {
  id: number;
  name: string;
}

interface Department {
  id: number | string;
  name: string;
}

interface LeaveType {
  id: number;
  uid: string | null;
  type_name: string;
  max_days: number;
  paid: boolean;
}

interface Props {
  template: DocumentTemplate;
  record: any;
  user?: any;
  canGenerateOfferLetter?: boolean;
  canReviewOfferLetter?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}
interface CompanyDetails {
  name: string;
  address: string;
  website?: string | null;
  phone?: string | null;
  cin?: string | null;
}
function hydrateValuesFromRow(row: any, prev: Record<string, string>) {
  const s = (v: any) => (v == null ? "" : String(v));
  const d = (v: any) => (v ? String(v).slice(0, 10) : "");
  const numToStr = (v: any) => {
    if (v == null) return "";
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return Number.isInteger(n) ? String(n) : String(n);
  };


  // Pull the first address row from candidate_details → addresses
  const addressRow = row?.candidate_details?.addresses?.[0] ?? null;
  const addressLine = addressRow
    ? [
      addressRow.address_line1,
      addressRow.address_line2,
      addressRow.city,
      addressRow.state,
      addressRow.country,
      addressRow.pincode,
    ]
      .filter((x) => x != null && String(x).trim() !== "")
      .join(", ")
    : "";

  // 🆕 Trim HR name — DB has leading space (" Ronit Mahalanobish")
  const hrName = String(
    row?.hr_signatory?.name ??
    row?.hrSignatoryName ??
    prev.hrName ??
    "",
  ).trim();

  return {
    ...prev,

    candidateName: row.name ?? prev.candidateName ?? "",
    fatherName: row?.father_name ?? prev.fatherName ?? "",
    candidateAddress: addressLine || prev.candidateAddress || "",
    designation: row.designation ?? prev.designation ?? "",
    department: row.department ?? prev.department ?? "",
    joiningDate: d(row.date_of_joining) || prev.joiningDate || "",
    salary: numToStr(row.monthly_gross_salary) || prev.salary || "",
    workHours: row.work_hours ?? prev.workHours ?? "",
    probationMonths: String(row.probation_period) || prev.probationMonths || "",
    noticePeriodProbation:
      numToStr(row.notice_period) || prev.noticePeriodProbation || "",
    hrName,

    // 🆕 REF NO + letter DATE from the saved row
    referenceNo: row.ref_no ?? prev.referenceNo ?? "",
    letterDate:
      (row.created_at ? String(row.created_at).slice(0, 10) : "") ||
      prev.letterDate ||
      "",

    // Leave entitlements — only populated if the columns exist
    casualLeave:
      row.casual_leave != null ? String(row.casual_leave) : prev.casualLeave ?? "",
    sickLeave:
      row.sick_leave != null ? String(row.sick_leave) : prev.sickLeave ?? "",

    // Fields other templates may use
    position: row.designation ?? prev.position ?? "",
    role: row.roleName ?? prev.role ?? "",
    reportingTo: row.reporting_to ?? prev.reportingTo ?? "",
    salaryAnnual: numToStr(row.monthly_gross_salary) || prev.salaryAnnual || "",
    noticePeriodDays: numToStr(row.notice_period) || prev.noticePeriodDays || "",
    hrSignatory: hrName,
  };
}

function buildOfferLetterPayload(
  values: Record<string, string>,
  template: DocumentTemplate,
  record: any,
  hrList: HrOption[],
  renderedHtml: string,
) {
  const hrFieldKey =
    template.fields.find((f) => f.type === "hr-select")?.key ?? "hrName";

  const deptFieldKey =
    template.fields.find(
      (f) => f.type === "department-select" || f.label === "Department",
    )?.key ?? "department";

  const withDefault = (key: string): string => {
    const v = values[key];
    if (v != null && String(v).trim() !== "") return String(v);
    const f = template.fields.find((x) => x.key === key);
    return f?.defaultValue != null ? String(f.defaultValue) : "";
  };

  const hrValue = String(values[hrFieldKey] ?? "").trim();
  const chosenHr = hrList.find((h) => h.name.trim() === hrValue);

  return {
    candidateId: record.candidate_id,
    templateKey: template.id,
    templateName: template.name,
    fatherName: withDefault("fatherName") || null,
    department: withDefault(deptFieldKey) || null,

    designation:
      withDefault("designation") || withDefault("position") || null,
    position:
      withDefault("position") || withDefault("designation") || null,

    joiningDate: withDefault("joiningDate") || null,

    salaryAnnual:
      withDefault("salary") || withDefault("salaryAnnual") || null,
    salaryCurrency: withDefault("salaryCurrency") || "INR",

    workHours: withDefault("workHours") || null,

    probationMonths: withDefault("probationMonths") || null,
    probationMonthsInt: (() => {
      const raw = withDefault("probationMonths");
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return Math.trunc(n);
      const words: Record<string, number> = {
        one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
        eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
      };
      return words[raw.trim().toLowerCase()] ?? null;
    })(),

    noticePeriodDays:
      withDefault("noticePeriodDays") ||
      withDefault("noticePeriodProbation") ||
      null,

    casualLeave: withDefault("casualLeave") || null,
    sickLeave: withDefault("sickLeave") || null,

    hrSignatoryName: hrValue || null,
    hrSignatoryTitle: chosenHr?.designation ?? null,
    hrSignatoryRoleName: chosenHr?.roleName ?? null,
    hrSignatoryEmpId: chosenHr?.empid?.trim() ?? null,

    candidateAddress:
      withDefault("candidateAddress") || withDefault("address") || null,
    candidateName: withDefault("candidateName") || record?.name || null,

    reportingTo: withDefault("reportingTo") || null,
    workLocation: withDefault("workLocation") || null,
    employmentType: withDefault("employmentType") || null,
    ctcBreakup: withDefault("ctcBreakup") || null,

    offerDate: withDefault("offerDate") || null,
    offerValidUntil: withDefault("offerValidUntil") || null,
    acceptanceDeadline: withDefault("acceptanceDeadline") || null,
    additionalClauses: withDefault("additionalClauses") || null,
    notes: withDefault("notes") || null,

    // 🆕 These two were never sent before — now they flow to the save handler
    referenceNo: withDefault("referenceNo") || null,
    letterDate: withDefault("letterDate") || null,

    renderedHtml,
  };
}

export default function DocumentGeneratorModal({
  template,
  record,
  user,
  canGenerateOfferLetter = true,
  canReviewOfferLetter = false,
  onClose,
  onSaved,
}: Props) {
  const initialValues = useMemo(() => {
    const merged: Record<string, string> = {};
    template.fields.forEach((f) => { merged[f.key] = f.defaultValue ?? ""; });
    if (template.prefill) Object.assign(merged, template.prefill(record, user));
    if (merged.department === undefined) merged.department = "";
    return merged;
  }, [template, record, user]);

  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isSent, setIsSent] = useState(!!record?.offer_letter_sent);
  const [approvalStatus, setApprovalStatus] = useState(
    record?.offer_letter_status ?? "DRAFT",
  );
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview">("edit");

  const [richHtml, setRichHtml] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [hrList, setHrList] = useState<HrOption[]>([]);

  const [designations, setDesignations] = useState<{ id: number; name: string }[]>([]);
  const [designationsLoading, setDesignationsLoading] = useState(false);

  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentsLoading, setDepartmentsLoading] = useState(false);

  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [leaveTypesLoading, setLeaveTypesLoading] = useState(false);

  const [touchedKeys, setTouchedKeys] = useState<Set<string>>(new Set());
  const [hydrated, setHydrated] = useState(false);
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const isOfferLetter =
    template.id === PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER ||
    template.permission === PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER;
  const locked =
    isSent ||
    !canGenerateOfferLetter ||
    (isOfferLetter && ["PENDING", "INITIATED"].includes(approvalStatus));

  // ── Load saved offer letter ─────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(
          `/api/recruitment/offerLetters/${record.candidate_id}`,
        );
        const list: any[] = res.data?.offerLetters ?? [];

        // 🆕 No templateKey column exists → take the first (only) row.
        //    Fallback: match by candidate_id if multiple rows ever appear.
        const existing =
          list.find((l) => l?.candidate_id === record.candidate_id) ?? list[0];

        if (existing && !cancelled) {
          const storedStatus = String(
            existing.offer_letter_status ??
              (existing.offer_letter_sent ? "SENT" : "DRAFT"),
          ).toUpperCase();
          const status =
            storedStatus === "APPROVED"
              ? "INITIATED"
              : storedStatus === "SENT"
                ? "GENERATED"
                : storedStatus;
          setIsSaved(!!existing.offer_letter_html);
          setIsSent(!!existing.offer_letter_sent || status === "GENERATED");
          setApprovalStatus(status);
          setRejectionReason(existing.offer_letter_rejection_reason ?? null);
          setValues((prev) => hydrateValuesFromRow(existing, prev));

          // 🆕 Load the previously saved HTML into the preview so the real
          //    letter is shown (not template defaults). Patch blank REF NO /
          //    DATE inside it if the old save happened before we stored them.
          if (existing.offer_letter_html) {
            const patched = String(existing.offer_letter_html)
              .replace(
                /<strong>REF NO:<\/strong>[^<]*/,
                `<strong>REF NO:</strong> ${existing.ref_no ?? ""}`,
              )
              .replace(
                /<strong>DATE:<\/strong>[^<]*/,
                `<strong>DATE:</strong> ${formatOrdinalDate(
                  existing.created_at
                    ? String(existing.created_at).slice(0, 10)
                    : "",
                )}`,
              );
            setRichHtml(patched);
          }

          setTouchedKeys((prev) => {
            const next = new Set(prev);
            next.add("casualLeave");
            next.add("sickLeave");
            next.add("referenceNo");
            next.add("letterDate");
            return next;
          });
        }
      } catch (err) {
        console.error("Failed to load existing offer letter", err);
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [record.candidate_id, record?.email, record?.designation, template.id, canGenerateOfferLetter]);

  // ── designations + roles ────────────────────────────────────────────────
  useEffect(() => {
    setDesignationsLoading(true);
    setRolesLoading(true);
    axios
      .get("/api/settings/employee-types")
      .then((res) => {
        const roleRaw =
          res.data?.assignableRoles ??
          res.data?.data?.assignableRoles ??
          res.data?.employeeTypes ??
          res.data?.data ??
          res.data ??
          [];
        const roleArr = Array.isArray(roleRaw) ? roleRaw : [];
        setRoles(
          roleArr
            .map((r: any) => ({
              id: Number(r.id ?? 0),
              name: String(r.name ?? r.role_name ?? r.label ?? r.designation ?? "").trim(),
            }))
            .filter((r) => r.name),
        );

        const desigRaw =
          res.data?.designations ?? res.data?.data?.designations ?? roleRaw;
        const desigArr = Array.isArray(desigRaw) ? desigRaw : [];
        setDesignations(
          desigArr
            .map((r: any) => ({
              id: Number(r.id ?? 0),
              name: String(r.name ?? r.role_name ?? r.label ?? r.designation ?? "").trim(),
            }))
            .filter((r) => r.name),
        );
      })
      .catch((err) => {
        console.error("Failed to load employee types", err);
        toast.error("Could not load roles/designations");
      })
      .finally(() => {
        setDesignationsLoading(false);
        setRolesLoading(false);
      });
  }, []);

  // ── departments ─────────────────────────────────────────────────────────
  useEffect(() => {
    setDepartmentsLoading(true);
    axios
      .get("/api/settings/departments")
      .then((res) => {
        const raw =
          res.data?.departments ??
          res.data?.data?.departments ??
          res.data?.data ??
          res.data ??
          [];
        const arr = Array.isArray(raw) ? raw : [];
        setDepartments(
          arr
            .map((d: any) => ({
              id: d.id ?? d.name,
              name: String(d.name ?? d.department_name ?? d.label ?? "").trim(),
            }))
            .filter((d) => d.name),
        );
      })
      .catch((err) => {
        console.error("Failed to load departments", err);
        toast.error("Could not load departments");
      })
      .finally(() => setDepartmentsLoading(false));
  }, []);

  // ── leave types ─────────────────────────────────────────────────────────
  useEffect(() => {
    setLeaveTypesLoading(true);
    axios
      .get("/api/leave/balances", { withCredentials: true })
      .then((res) => {
        const raw =
          res.data?.leaveTypes ??
          res.data?.data?.leaveTypes ??
          res.data?.balances ??
          res.data?.data?.balances ??
          res.data?.data ??
          res.data ??
          [];
        const arr = Array.isArray(raw) ? raw : [];
        setLeaveTypes(
          arr
            .map((lt: any) => ({
              id: Number(lt.id ?? 0),
              uid: lt.uid ?? null,
              type_name: String(
                lt.type_name ??
                lt.name ??
                lt.leave_type ??
                lt.leave_types?.type_name ??
                "",
              ).trim(),
              max_days: Number(
                lt.max_days ?? lt.total ?? lt.leave_types?.max_days ?? 0,
              ),
              paid: !!(lt.paid ?? lt.leave_types?.paid),
            }))
            .filter((lt) => lt.type_name),
        );
      })
      .catch((err) => console.error("Failed to load leave balances / types", err))
      .finally(() => setLeaveTypesLoading(false));
  }, []);

  // ── leave prefill ───────────────────────────────────────────────────────
  useEffect(() => {
    if (leaveTypes.length === 0) return;
    if (!hydrated) return;

    const casual = leaveTypes.find((lt) => /casual/i.test(lt.type_name));
    const sick = leaveTypes.find((lt) => /sick/i.test(lt.type_name));

    setValues((prev) => {
      const next = { ...prev };
      if (!touchedKeys.has("casualLeave") && casual) {
        next.casualLeave = String(casual.max_days);
      }
      if (!touchedKeys.has("sickLeave") && sick) {
        next.sickLeave = String(sick.max_days);
      }
      return next;
    });
  }, [leaveTypes, hydrated, touchedKeys]);

  // ── HR list ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const hasHrSelect = template.fields.some((f) => f.type === "hr-select");
    if (!hasHrSelect) return;

    axios
      .get("/api/hr/users")
      .then((res) => {
        const all = res.data?.users ?? res.data?.data ?? res.data ?? [];
        const isHr = (u: any) => /\bhr\b/i.test(u?.rbacRole?.name || u?.role || "");
        const isActive = (u: any) =>
          u?.isActive === "ACTIVE"
        const list: HrOption[] = (Array.isArray(all) ? all : [])
          .filter((u: any) => isHr(u) && isActive(u))
          .map((u: any) => {
            const name = String(u.name ?? u.full_name ?? u.username ?? "").trim();
            const roleName = String(u?.rbacRole?.name ?? u?.role?.name ?? u?.role ?? "HR").trim();
            const designation = String(u?.designation?.name ?? u?.designationName ?? roleName).trim();
            return {
              empid: String(u.empid ?? u.employee_id ?? u.id ?? name).trim(),
              name, roleName, designation,
            };
          })
          .filter((h) => h.name);
        setHrList(list);
      })
      .catch((err) => console.error("Failed to load HR users", err));
  }, [template.fields]);

  const set = (key: string, val: string) => {
    if (locked) return;
    const field = template.fields.find((f) => f.key === key);

    if (field?.type === "hr-select" && hrList.length > 0) {
      const valid = val === "" || hrList.some((h) => h.name === val);
      if (!valid) { toast.error("Please choose an HR from the list"); return; }
    }
    if (field?.type === "role-select" && roles.length > 0) {
      const valid = val === "" || roles.some((r) => r.name === val);
      if (!valid) { toast.error("Please choose a Role from the list"); return; }
    }
    if (field?.type === "department-select" && departments.length > 0) {
      const valid = val === "" || departments.some((d) => d.name === val);
      if (!valid) { toast.error("Please choose a Department from the list"); return; }
    }

    if (richHtml !== null) {
      const ok = swalConfirm(
        "You have manual edits in the Preview. Changing form fields will discard them. Continue?",
      );
      if (!ok) return;
      setRichHtml(null);
    }

    setTouchedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });

    setValues((prev) => ({ ...prev, [key]: val }));
  };
  useEffect(() => {
    let cancelled = false;

    async function loadCompanyDetails() {
      try {
        // Replace this URL with the exact route of your existing company API.
        const res = await axios.get("/api/company/companies", {
          withCredentials: true,
        });

        const raw = res.data?.data;
        const companyRecord = Array.isArray(raw) ? raw[0] : raw;

        if (!companyRecord) {
          throw new Error("Company details not found");
        }

        const details: CompanyDetails = {
          name: companyRecord.name ?? "",
          address: [
            companyRecord.address,
            companyRecord.city,
            companyRecord.state,
            companyRecord.pinCode ?? companyRecord.pincode,
          ]
            .filter((part) => part != null && String(part).trim() !== "")
            .join(", "),
          website: companyRecord.website ?? null,
          phone: companyRecord.phone ?? null,
          cin: companyRecord.cin ?? null,
        };

        if (!cancelled) {
          setCompany(details);
        }
      } catch (error) {
        console.error("Failed to load company details", error);
        if (!cancelled) {
          toast.error("Failed to load company details");
        }
      }
    }

    loadCompanyDetails();

    return () => {
      cancelled = true;
    };
  }, []);
  // A) Seed the preview when the modal opens, mode changes, template/company
  //    load, or a saved doc is restored. Runs once per "seed event".
  useEffect(() => {
    if (mode !== "preview" || !previewRef.current) return;

    if (richHtml !== null) {
      // There is already an authored version — paint it once.
      previewRef.current.innerHTML = richHtml;
      return;
    }

    if (isOfferLetter && !company) {
      previewRef.current.innerHTML = "<p>Loading company details...</p>";
      return;
    }

    previewRef.current.innerHTML = template.render({
      ...values,
      ...(company ? { company } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, template, company, hydrated]);   // <-- intentionally NOT values / richHtml
  useEffect(() => {
    if (mode !== "preview" || !previewRef.current) return;
    if (richHtml !== null) return;             // user has manual edits → don't clobber
    if (isOfferLetter && !company) return; // still loading

    previewRef.current.innerHTML = template.render({
      ...values,
      ...(company ? { company } : {}),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values]);
  const handlePreviewInput = () => {
  if (locked || !previewRef.current) return;
  setRichHtml(previewRef.current.innerHTML);
};
  function validate(): boolean {
    if (richHtml !== null) return true;
    const visible = template.fields.filter((f) => !f.hidden);
    const missing: string[] = [];
    const invalidHr: string[] = [];
    const invalidRole: string[] = [];
    const invalidDept: string[] = [];

    for (const f of visible) {
      const v = (values[f.key] ?? "").trim();
      if (f.type === "hr-select") {
        if (v !== "" && hrList.length > 0 && !hrList.some((h) => h.name === v)) {
          invalidHr.push(f.label);
        }
        continue;
      }
      if (f.type === "role-select") {
        if (v !== "" && roles.length > 0 && !roles.some((r) => r.name === v)) {
          invalidRole.push(f.label);
        }
        continue;
      }
      if (f.type === "department-select") {
        if (v !== "" && departments.length > 0 && !departments.some((d) => d.name === v)) {
          invalidDept.push(f.label);
        }
        continue;
      }
      if (!v) missing.push(f.label);
    }

    if (missing.length > 0) {
      toast.error(
        missing.length === 1
          ? `Please fill: ${missing[0]}`
          : `Please fill ${missing.length} fields: ${missing.join(", ")}`,
      );
      return false;
    }
    if (invalidHr.length > 0) {
      toast.error(
        invalidHr.length === 1
          ? `Invalid selection for: ${invalidHr[0]} — pick a value from the list.`
          : `Invalid selection for: ${invalidHr.join(", ")} — pick values from the list.`,
      );
      return false;
    }
    if (invalidRole.length > 0) {
      toast.error(
        invalidRole.length === 1
          ? `Invalid Role for: ${invalidRole[0]} — pick a value from the list.`
          : `Invalid Role for: ${invalidRole.join(", ")} — pick values from the list.`,
      );
      return false;
    }
    if (invalidDept.length > 0) {
      toast.error(
        invalidDept.length === 1
          ? `Invalid Department for: ${invalidDept[0]} — pick a value from the list.`
          : `Invalid Department for: ${invalidDept.join(", ")} — pick values from the list.`,
      );
      return false;
    }
    return true;
  }

  function buildBodyHtml(): string {
    if (richHtml !== null) {
      return richHtml;
    }

    if (isOfferLetter && !company) {
      throw new Error("Company details are not loaded yet.");
    }

    return template.render({
      ...values,
      ...(company ? { company } : {}),
    });
  }
  function buildFullHtml(): string {
  return buildBodyHtml();
}

  async function persistOfferLetter(): Promise<any | null> {
    const payload = buildOfferLetterPayload(values, template, record, hrList, buildFullHtml());
    const res = await axios.post("/api/recruitment/saveOfferLetter", payload);
    const saved = res.data?.candidate ?? null;
    if (!saved) return null;
    setIsSaved(true);
    setApprovalStatus(saved.offer_letter_status ?? "DRAFT");
    setRejectionReason(saved.offer_letter_rejection_reason ?? null);
    return saved;
  }

  const handleSave = async () => {
    if (locked) {
      toast.error("This offer letter is locked while it is being reviewed or after it is sent.");
      return;
    }
    if (!validate()) return;
    setSaving(true);
    try {
      const saved = await persistOfferLetter();
      if (!saved) throw new Error("Save failed");

      // 🆕 pull the final ref_no + saved HTML back into local state
      setValues((prev) => hydrateValuesFromRow(saved, prev));
      if (saved.offer_letter_html) setRichHtml(String(saved.offer_letter_html));

      if (isOfferLetter) {
        try {
          await axios.post(
            `/api/recruitment/offerLetters/${record.candidate_id}/approval`,
          );
          setApprovalStatus("PENDING");
          setRejectionReason(null);
          toast.success("Offer letter saved as a draft and submitted for senior approval");
        } catch (submitError) {
          const message = axios.isAxiosError(submitError)
            ? submitError.response?.data?.error
            : null;
          toast.error(
            typeof message === "string"
              ? `Draft saved, but approval submission failed: ${message}`
              : "Draft saved, but approval submission failed. Please retry.",
          );
          onSaved?.();
          return;
        }
      } else {
        toast.success("Offer letter saved");
      }
      onSaved?.();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save offer letter");
    } finally { setSaving(false); }
  };

  const handleReviewOfferLetter = async (action: "APPROVED" | "REJECTED") => {
    if (action === "REJECTED" && !reviewReason.trim()) {
      toast.error("Please provide a reason for rejection");
      return;
    }
    setReviewing(true);
    try {
      const response = await axios.patch(
        `/api/recruitment/offerLetters/${record.candidate_id}/approval`,
        { action, reason: reviewReason.trim() },
      );
      setApprovalStatus(action === "APPROVED" ? "INITIATED" : action);
      setRejectionReason(action === "REJECTED" ? reviewReason.trim() : null);
      setShowRejectForm(false);
      setReviewReason("");
      toast.success(response.data?.message ?? "Offer letter review completed");
      onSaved?.();
    } catch (err) {
      const message = axios.isAxiosError(err) ? err.response?.data?.error : null;
      toast.error(typeof message === "string" ? message : "Failed to review offer letter");
    } finally {
      setReviewing(false);
    }
  };

 const handleSendOL = async () => {
  if (isOfferLetter && approvalStatus !== "INITIATED") {
    toast.error("The offer letter must be approved and initiated before it can be sent");
    return;
  }
  if (!locked && !validate()) return;
  setSending(true);
  try {
    if (!isOfferLetter) {
      const saved = await persistOfferLetter();
      if (!saved) throw new Error("Save failed");
    }

    // 🆕 swap relative logo URL → base64 data URL before rendering
    let html = previewRef.current?.innerHTML ?? buildBodyHtml();
    try {
      const logoBase64 = await getBase64ImageFromUrl("/LOGO.png");
      html = html.replace(
        /src=["']\/LOGO\.png["']/gi,
        `src="${logoBase64}"`
      );
    } catch (e) {
      console.warn("Logo preload failed — PDF will render without it", e);
    }

    const pdfBase64 = await htmlToPdfBase64(html);

    await axios.post("/api/recruitment/sendOfferLetter", {
      candidateId: record.candidate_id,
      pdfBase64,
    });

    setIsSent(true);
    setApprovalStatus("GENERATED");
    toast.success("Offer letter generated and emailed successfully");
    onSaved?.();
    onClose();
  } catch (err: any) {
    toast.error(err.response?.data?.error || "Failed to send offer letter");
  } finally {
    setSending(false);
  }
};
const handleDownload = async () => {
  if (!locked && !validate()) return;

  toast.info("Generating PDF...", { autoClose: 1000 });
  try {
    let html = previewRef.current?.innerHTML ?? buildBodyHtml();

    try {
      const logoBase64 = await getBase64ImageFromUrl("/LOGO.png");
      html = html.replace(
        /src=["']\/LOGO\.png["']/gi,
        `src="${logoBase64}"`
      );
    } catch (e) {
      console.warn("Logo preload failed — PDF will render without it", e);
    }

    const pdfBase64 = await htmlToPdfBase64(html);

    const byteChars = atob(pdfBase64);
    const bytes = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);
    const blob = new Blob([bytes], { type: "application/pdf" });

    const fileName = template.fileNamePattern
      .replace("{candidateName}", (record?.name || values.candidateName || "Doc").replace(/\s+/g, "_"))
      .replace("{date}", new Date().toISOString().split("T")[0]) + ".pdf";

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();

    // 🆕 wait before revoking so the download can start
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);

    toast.success(`${template.name} downloaded as PDF`);
  } catch (err) {
    console.error(err);
    toast.error("Failed to generate the PDF");
  }
};
  const handleResetPreview = () => {
    if (locked) return;
    if (!richHtml) return;
    const ok = window.confirm("Discard manual edits and re-render from form fields?");
    if (!ok) return;
    setRichHtml(null);
    if (previewRef.current) previewRef.current.innerHTML = template.render(values);
    toast.info("Manual edits discarded");
  };

  const visibleFields = template.fields.filter((f) => !f.hidden);

  if (!hydrated) {
    return (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl h-[92vh] flex items-center justify-center">
          <p className="text-sm text-gray-500">Loading saved values…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-100 rounded-lg">
              <FileText className="w-5 h-5 text-indigo-600" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-gray-900">{template.title}</h2>
              <div className="flex items-center gap-2 mt-0.5">
                {isOfferLetter && isSaved && approvalStatus === "DRAFT" && (
                  <span className="text-xs px-2 py-0.5 bg-slate-100 text-slate-700 rounded-full">Saved as draft</span>
                )}
                {isOfferLetter && approvalStatus === "PENDING" && (
                  <span className="text-xs px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full">Awaiting approval</span>
                )}
                {isOfferLetter && approvalStatus === "INITIATED" && (
                  <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded-full">Initiated - ready to email</span>
                )}
                {isOfferLetter && approvalStatus === "REJECTED" && (
                  <span className="text-xs px-2 py-0.5 bg-red-100 text-red-700 rounded-full">Changes requested</span>
                )}
                {!isOfferLetter && isSaved && <span className="text-xs px-2 py-0.5 bg-green-100 text-green-700 rounded-full">Saved</span>}
                {isOfferLetter && approvalStatus === "GENERATED" && (
                  <span className="text-xs px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full">Generated and sent</span>
                )}
                {!isOfferLetter && isSent && <span className="text-xs px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full">Offer letter sent</span>}
                {locked && (
                  <span className="text-xs px-2 py-0.5 bg-gray-200 text-gray-700 rounded-full flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Locked
                  </span>
                )}
                {richHtml !== null && !locked && (
                  <span className="text-xs px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">Manual edits</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex bg-gray-100 rounded-lg p-1">
              <button
                onClick={() => setMode("edit")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${mode === "edit" ? "bg-white shadow-sm text-gray-900" : "text-gray-600 hover:text-gray-900"
                  }`}
              >
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
              <button
                onClick={() => setMode("preview")}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors cursor-pointer ${mode === "preview" ? "bg-white shadow-sm text-gray-900" : "text-gray-600 hover:text-gray-900"
                  }`}
              >
                <Eye className="w-3.5 h-3.5" /> {locked ? "View" : "Preview & Edit"}
              </button>
            </div>
            <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {isSent && (
          <div className="mx-6 mt-4 px-4 py-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-800 flex-shrink-0 flex items-start gap-2">
            <Lock className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>
              The offer letter has already been sent to <strong>{record?.email}</strong>. It is now read-only.
            </span>
          </div>
        )}
        {isOfferLetter && approvalStatus === "PENDING" && (
          <div className="mx-6 mt-4 px-4 py-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900 flex-shrink-0">
            This draft is awaiting approval from a higher-level role in the configured role hierarchy. It cannot be edited or sent until approved.
          </div>
        )}
        {isOfferLetter && isSaved && approvalStatus === "DRAFT" && (
          <div className="mx-6 mt-4 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 flex-shrink-0">
            Saved as a draft only; it is not final or ready to send. Use Save &amp; submit for approval to route it to a higher-level role.
          </div>
        )}
        {isOfferLetter && approvalStatus === "INITIATED" && !isSent && (
          <div className="mx-6 mt-4 px-4 py-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-900 flex-shrink-0">
            Approved by the senior reviewer and marked as initiated. It is ready to send.
          </div>
        )}
        {isOfferLetter && approvalStatus === "GENERATED" && (
          <div className="mx-6 mt-4 px-4 py-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-900 flex-shrink-0">
            The approved offer letter has been generated and emailed to <strong>{record?.email}</strong>.
          </div>
        )}
        {isOfferLetter && approvalStatus === "REJECTED" && rejectionReason && (
          <div className="mx-6 mt-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-900 flex-shrink-0">
            <strong>Changes requested:</strong> {rejectionReason}
            {canGenerateOfferLetter && <span className="block mt-1">Revise the draft, save it, and submit it for approval again.</span>}
          </div>
        )}
        {isOfferLetter && canReviewOfferLetter && approvalStatus === "PENDING" && (
          <div className="mx-6 mt-4 p-4 bg-white border border-gray-200 rounded-lg flex-shrink-0">
            <p className="text-sm font-semibold text-gray-900 mb-3">Review offer letter</p>
            {showRejectForm ? (
              <div className="space-y-3">
                <label className="block text-sm text-gray-700">
                  Reason for rejection
                  <textarea
                    value={reviewReason}
                    onChange={(event) => setReviewReason(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-gray-300 p-2 text-sm focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100"
                    placeholder="Explain what needs to be corrected"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setShowRejectForm(false)}
                    disabled={reviewing}
                    className="px-3 py-2 text-sm text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleReviewOfferLetter("REJECTED")}
                    disabled={reviewing || !reviewReason.trim()}
                    className="px-3 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-60"
                  >
                    {reviewing ? "Rejecting…" : "Confirm rejection"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowRejectForm(true)}
                  disabled={reviewing}
                  className="px-3 py-2 text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg disabled:opacity-60"
                >
                  Reject
                </button>
                <button
                  onClick={() => handleReviewOfferLetter("APPROVED")}
                  disabled={reviewing}
                  className="px-3 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-60"
                >
                  {reviewing ? "Approving…" : "Approve & release"}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-scroll">
          {mode === "edit" ? (
            <div className="px-6 py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {visibleFields.map((f) => (
                  <div key={f.key} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      {f.label}
                      {f.type !== "hr-select" && f.type !== "role-select" && f.type !== "department-select" && (
                        <span className="text-red-500 ml-1">*</span>
                      )}
                      {f.type === "hr-select" && <span className="text-xs text-gray-400 ml-1">(optional)</span>}
                      {f.type === "role-select" && <span className="text-xs text-gray-400 ml-1">(optional)</span>}
                    </label>

                    {f.type === "department-select" || f.label === "Department" ? (
                      <select
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {departmentsLoading
                            ? "Loading departments…"
                            : departments.length === 0
                              ? "No departments found"
                              : "Select Department…"}
                        </option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.name}>{d.name}</option>
                        ))}
                      </select>

                    ) : f.label === "Designation" ? (
                      <select
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {designationsLoading
                            ? "Loading designations…"
                            : designations.length === 0
                              ? "No designations found"
                              : "Select Designation…"}
                        </option>
                        {designations.map((d) => (
                          <option key={d.id} value={d.name}>{d.name}</option>
                        ))}
                      </select>

                    ) : f.type === "role-select" ? (
                      <select
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {rolesLoading
                            ? "Loading roles…"
                            : roles.length === 0
                              ? "No roles found"
                              : "Select Role…"}
                        </option>
                        {roles.map((r) => (
                          <option key={r.id} value={r.name}>{r.name}</option>
                        ))}
                      </select>

                    ) : f.type === "hr-select" ? (
                      <>
                        <select
                          value={values[f.key] ?? ""}
                          onChange={(e) => set(f.key, e.target.value)}
                          disabled={locked}
                          className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                        >
                          <option value="">Select HR…</option>
                          {hrList.map((h) => (
                            <option key={h.empid} value={h.name}>
                              {h.name} — {h.designation}
                              {h.roleName && h.designation !== h.roleName ? ` (${h.roleName})` : ""}
                            </option>
                          ))}
                        </select>
                        {values[f.key] && (() => {
                          const sel = hrList.find((h) => h.name === values[f.key]);
                          if (!sel) return null;
                          return (
                            <p className="text-xs text-gray-500 mt-1">
                              Role: <strong>{sel.roleName}</strong>
                              {sel.designation && sel.designation !== sel.roleName && (
                                <> · Designation: <strong>{sel.designation}</strong></>
                              )}
                            </p>
                          );
                        })()}
                      </>
                    ) : f.type === "textarea" ? (
                      <textarea
                        rows={2}
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        placeholder={f.placeholder}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent resize-none disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      />
                    ) : f.type === "select" ? (
                      <select
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      >
                        <option value="">Select…</option>
                        {(f.options ?? []).map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type === "currency" ? "number" : f.type}
                        value={values[f.key] ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                        placeholder={f.placeholder}
                        disabled={locked}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-600 disabled:cursor-not-allowed"
                      />
                    )}

                    {f.helpText && <p className="text-xs text-gray-500 mt-1">{f.helpText}</p>}

                    {(f.key === "casualLeave" || f.key === "sickLeave") && (
                      <p className="text-xs text-gray-400 mt-1">
                        {leaveTypesLoading
                          ? "Loading from Leave Types…"
                          : "Auto-filled from Leave Types (max_days); editable above."}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {locked && (
                <p className="mt-4 text-xs text-gray-500 italic">
                  {isSent
                    ? "The offer letter has been sent and is read-only."
                    : approvalStatus === "PENDING"
                      ? "The offer letter is read-only while awaiting approval."
                      : approvalStatus === "INITIATED"
                        ? "The approved offer letter is locked while it is being prepared for email."
                        : "You have read-only access to this offer letter."}
                </p>
              )}
            </div>
          ) : (
            <div className="bg-gray-100 px-4 py-3">
              <div className="sticky top-0 z-10 max-w-[21cm] mx-auto mb-3 flex items-center justify-between text-xs bg-gray-100 py-2">
                <span className="text-gray-600 flex items-center gap-1.5">
                  {locked ? (
                    <><Lock className="w-3 h-3" /> Read-only — cannot be edited.</>
                  ) : (
                    <>✏️ Click anywhere in the letter below to edit it directly.</>
                  )}
                </span>
                {richHtml !== null && !locked && (
                  <button
                    onClick={handleResetPreview}
                    className="flex items-center gap-1 px-2 py-1 bg-white border border-gray-300 rounded-md hover:bg-gray-50 text-gray-700 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset to form values
                  </button>
                )}
              </div>

              <div className="mx-auto bg-white shadow-lg" style={{ maxWidth: "21cm" }}>
                <div
                  ref={previewRef}
                  contentEditable={!locked}
                  suppressContentEditableWarning
                  onInput={handlePreviewInput}
                  className={`p-10 outline-none ${locked ? "cursor-default" : "focus:ring-2 focus:ring-indigo-300 focus:ring-inset"
                    }`}
                  style={{
                    fontFamily: "'Times New Roman', serif",
                    fontSize: "11pt",
                    lineHeight: 1.15,
                    color: "#000",
                    minHeight: "500px",
                  }}
                />
              </div>
              <p className="text-center text-xs text-gray-500 mt-3 max-w-[21cm] mx-auto">
                {locked
                  ? isSent
                    ? "This is the final sent version. It is read-only."
                    : approvalStatus === "PENDING"
                      ? "This version is awaiting approval and is read-only."
                      : "This approved version is initiated and is read-only."
                  : "This edited version is saved as a draft before it can be submitted for approval."}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-200 flex-shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer"
          >
            {locked ? "Close" : "Cancel"}
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" /> Download .pdf
            </button>
            {canGenerateOfferLetter && (!isOfferLetter || !locked) && (
              <button
                onClick={handleSave}
                disabled={locked || saving || sending}
                className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${locked
                  ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60 cursor-pointer"
                  }`}
              >
                <Save className="w-4 h-4" />
                {saving
                  ? isOfferLetter ? "Saving and submitting…" : "Saving…"
                  : isOfferLetter ? "Save & submit for approval" : "Save"}
              </button>
            )}
            {(!isOfferLetter || approvalStatus === "INITIATED") && canGenerateOfferLetter && (
              <button
                onClick={handleSendOL}
                disabled={isSent || sending || saving}
                className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${isSent
                  ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                  : "bg-green-600 hover:bg-green-700 text-white disabled:opacity-60 cursor-pointer"
                  }`}
              >
                <Send className="w-4 h-4" />
                {sending ? "Sending…" : isSent ? "Sent" : "Send OL"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}