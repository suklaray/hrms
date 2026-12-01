"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import { CalendarDays, Check, CirclePlus, LockKeyhole, Pencil, RefreshCw, Send, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { swalConfirm } from "@/utils/confirmDialog";

type CycleType = "ANNUAL" | "HALF_YEARLY" | "QUARTERLY" | "PROBATION";
type EligibilityType = "EMPLOYEE" | "DEPARTMENT" | "DESIGNATION" | "EMPLOYEE_TYPE" | "ROLE";

interface Cycle {
  id: number;
  name: string;
  description: string | null;
  cycle_type: CycleType;
  review_start: string;
  review_end: string;
  self_assessment_deadline: string | null;
  manager_review_deadline: string | null;
  requires_department_head_review: boolean;
  status: "DRAFT" | "PENDING_APPROVAL" | "OPEN" | "IN_PROGRESS" | "CLOSED" | "CANCELLED";
  rejection_reason: string | null;
  template_id: number;
  template: { id: number; name: string; code: string };
  eligibility: Array<{ criterion: EligibilityType; value: string }>;
  assignments: Array<{ employee_id: string; manager_id: string }>;
  _count: { assignments: number };
}

interface Employee {
  empid: string;
  name: string;
  email: string;
  position: string | null;
  employee_type: string | null;
  roleId: number | null;
  rbacRole: {
    id: number;
    name: string;
    type: "SUPER_ADMIN" | "CUSTOM";
    parentId: number | null;
  } | null;
}

interface PositionOption {
  name: string;
  departmentId: number | null;
}

interface Options {
  templates: Array<{ id: number; name: string; code: string }>;
  employees: Employee[];
  managerCandidatesByEmployee: Record<string, Employee[]>;
  positions: PositionOption[];
  departments: Array<{ id: number; name: string }>;
  employeeTypes: string[];
  roles: Array<{ id: number; name: string; type: "SUPER_ADMIN" | "CUSTOM" }>;
}

interface CycleForm {
  name: string;
  description: string;
  cycleType: CycleType;
  templateId: string;
  reviewStart: string;
  reviewEnd: string;
  selfAssessmentDeadline: string;
  managerReviewDeadline: string;
  requiresDepartmentHeadReview: boolean;
  employeeIds: string[];
  departmentIds: string[];
  designations: string[];
  employeeTypes: string[];
  roleIds: string[];
}

const emptyForm: CycleForm = {
  name: "",
  description: "",
  cycleType: "ANNUAL",
  templateId: "",
  reviewStart: "",
  reviewEnd: "",
  selfAssessmentDeadline: "",
  managerReviewDeadline: "",
  requiresDepartmentHeadReview: false,
  employeeIds: [],
  departmentIds: [],
  designations: [],
  employeeTypes: [],
  roleIds: [],
};

const cycleTypes: Array<{ value: CycleType; label: string }> = [
  { value: "ANNUAL", label: "Annual" },
  { value: "HALF_YEARLY", label: "Half-yearly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "PROBATION", label: "Probation" },
];

function dateValue(value: string | null | undefined) {
  return value ? value.slice(0, 10) : "";
}

function getErrorMessage(data: { error?: string; message?: string }) {
  return data.error || data.message || "The appraisal cycle request failed.";
}

function MultiSelect({
  label,
  values,
  options,
  onChange,
}: {
  label: string;
  values: string[];
  options: Array<{ value: string; label: string }>;
  onChange: (values: string[]) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <select
        multiple
        value={values}
        onChange={(event) =>
          onChange(Array.from(event.currentTarget.selectedOptions, (option) => option.value))
        }
        className="min-h-28 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs text-slate-500">Use Ctrl or Cmd to select multiple values.</span>
    </label>
  );
}

export default function AppraisalCyclesClient({ canManage, canApprove }: { canManage: boolean; canApprove: boolean }) {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [options, setOptions] = useState<Options | null>(null);
  const [form, setForm] = useState<CycleForm>(emptyForm);
  const [managerAssignments, setManagerAssignments] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rejectModal, setRejectModal] = useState<{ cycleId: number; cycleName: string } | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [cycleResponse, optionsResponse] = await Promise.all([
        fetch("/api/appraisals/cycles"),
        fetch("/api/appraisals/cycle-options"),
      ]);
      const [cycleResult, optionsResult] = await Promise.all([
        cycleResponse.json(),
        optionsResponse.json(),
      ]);
      console.log(cycleResult, optionsResult);
      if (!cycleResponse.ok || !cycleResult.success) {
        throw new Error(getErrorMessage(cycleResult));
      }
      if (!optionsResponse.ok || !optionsResult.success) {
        throw new Error(getErrorMessage(optionsResult));
      }
      setCycles(cycleResult.data);
      setOptions(optionsResult.data);
    } catch (error) {
      console.error("Failed to load appraisal cycles:", error);
      toast.error(error instanceof Error ? error.message : "Unable to load appraisal cycles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  const eligibleEmployees = useMemo(() => {
    if (!options) return [];
    const selectedDeptIds = new Set(form.departmentIds.map(Number));
    const positionDeptMap = new Map(
      options.positions.map((p) => [p.name, p.departmentId])
    );
    return options.employees.filter((employee) => {
      if (form.employeeIds.includes(employee.empid)) return true;
      if (employee.position && form.designations.includes(employee.position)) return true;
      if (employee.employee_type && form.employeeTypes.includes(employee.employee_type)) return true;
      if (employee.roleId !== null && form.roleIds.includes(String(employee.roleId))) return true;
      if (selectedDeptIds.size > 0 && employee.position) {
        const deptId = positionDeptMap.get(employee.position);
        if (deptId != null && selectedDeptIds.has(deptId)) return true;
      }
      return false;
    });
  }, [form, options]);

  const eligibility = useMemo(
    () => [
      ...form.employeeIds.map((value) => ({ criterion: "EMPLOYEE" as const, value })),
      ...form.departmentIds.map((value) => ({ criterion: "DEPARTMENT" as const, value })),
      ...form.designations.map((value) => ({ criterion: "DESIGNATION" as const, value })),
      ...form.employeeTypes.map((value) => ({ criterion: "EMPLOYEE_TYPE" as const, value })),
      ...form.roleIds
        .map((id) => options?.roles.find((r) => String(r.id) === id)?.name)
        .filter((name): name is string => Boolean(name))
        .map((value) => ({ criterion: "ROLE" as const, value })),
    ],
    [form, options],  
  );

  const setField = <K extends keyof CycleForm>(key: K, value: CycleForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

 const editCycle = (cycle: Cycle) => {
  setEditingId(cycle.id);
  setManagerAssignments(
    Object.fromEntries(cycle.assignments.map((a) => [a.employee_id, a.manager_id]))
  );
  setForm({
    name: cycle.name,
    description: cycle.description || "",
    cycleType: cycle.cycle_type,
    templateId: String(cycle.template_id),
    reviewStart: dateValue(cycle.review_start),
    reviewEnd: dateValue(cycle.review_end),
    selfAssessmentDeadline: dateValue(cycle.self_assessment_deadline),
    managerReviewDeadline: dateValue(cycle.manager_review_deadline),
    requiresDepartmentHeadReview: cycle.requires_department_head_review,
    employeeIds: cycle.eligibility.filter((rule) => rule.criterion === "EMPLOYEE").map((rule) => rule.value),
    departmentIds: cycle.eligibility.filter((rule) => rule.criterion === "DEPARTMENT").map((rule) => rule.value),
    designations: cycle.eligibility.filter((rule) => rule.criterion === "DESIGNATION").map((rule) => rule.value),
    employeeTypes: cycle.eligibility.filter((rule) => rule.criterion === "EMPLOYEE_TYPE").map((rule) => rule.value),
    roleIds: cycle.eligibility
      .filter((rule) => rule.criterion === "ROLE")
      .map((rule) => {
        const role = options?.roles.find((r) => r.name === rule.value);
        return role ? String(role.id) : "";
      })
      .filter(Boolean),
  });
  document.getElementById("cycle-editor")?.scrollIntoView({ behavior: "smooth" });
};

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyForm);
    setManagerAssignments({});
  };

  const payload = () => ({
    ...(editingId ? { cycleId: editingId } : {}),
    name: form.name,
    description: form.description,
    cycleType: form.cycleType,
    templateId: Number(form.templateId),
    reviewStart: form.reviewStart,
    reviewEnd: form.reviewEnd,
    selfAssessmentDeadline: form.selfAssessmentDeadline || null,
    managerReviewDeadline: form.managerReviewDeadline || null,
    requiresDepartmentHeadReview: form.requiresDepartmentHeadReview,
    eligibility,
    managerAssignments: Object.fromEntries(
    Object.entries(managerAssignments).filter(([, v]) => v.trim())
  ),
  });

  const saveDraft = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!form.name.trim() || !form.templateId || !form.reviewStart || !form.reviewEnd) {
      toast.error("Complete the cycle name, template, start date, and end date.");
      return null;
    }
    if (form.reviewEnd < form.reviewStart) {
      toast.error("The appraisal end date must be on or after the start date.");
      return null;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/cycles", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
      const savedId = result.data.id as number;
      setEditingId(savedId);
      await loadData();
      toast.success(editingId ? "Draft cycle updated." : "Draft cycle created.");
      return savedId;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save the cycle.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const publishCycle = async (cycle: Cycle) => {
  setSaving(true);
  try {
    const response = await fetch("/api/appraisals/cycles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "publish", cycleId: cycle.id }),
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
    toast.success(`Cycle published for ${result.data._count.assignments} employees.`);
    await loadData();
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Unable to publish the cycle.");
  } finally {
    setSaving(false);
  }
};
  const submitForApproval = async (cycle: Cycle) => {
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submit_for_approval", cycleId: cycle.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
      toast.success("Cycle submitted for approval.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to submit cycle for approval.");
    } finally {
      setSaving(false);
    }
  };

  const approveCycle = async (cycle: Cycle) => {
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_cycle", cycleId: cycle.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
      toast.success("Cycle approved.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to approve cycle.");
    } finally {
      setSaving(false);
    }
  };

  const confirmReject = async () => {
    if (!rejectModal) return;
    if (!rejectReason.trim()) { toast.error("A rejection reason is required."); return; }
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject_cycle", cycleId: rejectModal.cycleId, reason: rejectReason.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
      toast.success("Cycle rejected. The creator can edit and resubmit.");
      setRejectModal(null);
      setRejectReason("");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to reject cycle.");
    } finally {
      setSaving(false);
    }
  };

  const closeCycle = async (cycle: Cycle) => {
    const confirm = await swalConfirm(`Close "${cycle.name}"? Existing appraisal records will be preserved.`);
    if (!confirm) return;
    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", cycleId: cycle.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(getErrorMessage(result));
      toast.success("Appraisal cycle closed.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to close the cycle.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Performance</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Appraisal Cycles</h1>
            <p className="mt-1 text-sm text-slate-600">Create cycles, define eligible employees, then publish reviewer assignments.</p>
          </div>
          <button
            type="button"
            onClick={() => { setLoading(true); void loadData(); }}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </header>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold text-slate-900">Cycle history</h2>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading appraisal cycles...</div>
          ) : cycles.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No appraisal cycles have been created.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Cycle</th>
                    <th className="px-5 py-3">Period</th>
                    <th className="px-5 py-3">Template</th>
                    <th className="px-5 py-3">Employees</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cycles.map((cycle) => (
                    <tr key={cycle.id} className="hover:bg-slate-50">
                      <td className="px-5 py-4">
                        <div className="font-medium text-slate-900">{cycle.name}</div>
                        <div className="text-xs text-slate-500">{cycleTypes.find((type) => type.value === cycle.cycle_type)?.label}</div>
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {dateValue(cycle.review_start)} – {dateValue(cycle.review_end)}
                      </td>
                      <td className="px-5 py-4 text-slate-600">{cycle.template.name}</td>
                      <td className="px-5 py-4 text-slate-600">{cycle._count.assignments}</td>
                      <td className="px-5 py-4">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${cycle.status === "DRAFT" ? "bg-amber-100 text-amber-800" :
                            cycle.status === "PENDING_APPROVAL" ? "bg-blue-100 text-blue-800" :
                              cycle.status === "IN_PROGRESS" ? "bg-sky-100 text-sky-800" :
                                cycle.status === "CLOSED" ? "bg-slate-200 text-slate-700" :
                                  "bg-emerald-100 text-emerald-800"
                          }`}>{cycle.status.replace(/_/g, " ")}</span>
                        {cycle.status === "DRAFT" && cycle.rejection_reason && (
                          <p className="mt-1 text-xs text-rose-600" title={cycle.rejection_reason}>
                            Rejected: {cycle.rejection_reason.length > 60 ? cycle.rejection_reason.slice(0, 60) + "…" : cycle.rejection_reason}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          {cycle.status === "DRAFT" && canManage && (
                            <>
                              <button type="button" onClick={() => editCycle(cycle)} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
                                <Pencil size={13} /> Edit
                              </button>
                              <button type="button" onClick={() => void submitForApproval(cycle)} disabled={saving} className="inline-flex items-center gap-1 rounded-md border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50">
                                <Send size={13} /> Submit for Approval
                              </button>
                            </>
                          )}
                          {cycle.status === "PENDING_APPROVAL" && canApprove && (
                            <>
                              <button type="button" onClick={() => void approveCycle(cycle)} disabled={saving} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
                                <ThumbsUp size={13} /> Approve
                              </button>
                              <button type="button" onClick={() => { setRejectModal({ cycleId: cycle.id, cycleName: cycle.name }); setRejectReason(""); }} disabled={saving} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                                <ThumbsDown size={13} /> Reject
                              </button>
                            </>
                          )}
                          {cycle.status === "OPEN" && canManage && (
                            <button
                              type="button"
                              onClick={() => void publishCycle(cycle)}
                              disabled={saving}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                            >
                              <Check size={13} /> Publish
                            </button>
                          )}
                          {(cycle.status === "OPEN" || cycle.status === "IN_PROGRESS") && canManage && (
                            <button type="button" onClick={() => void closeCycle(cycle)} disabled={saving} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                              <LockKeyhole size={13} /> Close
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {canManage && (
        <section id="cycle-editor" className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-semibold text-slate-900">{editingId ? "Edit draft cycle" : "Create appraisal cycle"}</h2>
              <p className="mt-1 text-xs text-slate-500">Published cycles are locked to protect their employee records and history.</p>
            </div>
            {editingId && <button type="button" onClick={resetForm} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Clear editor"><X size={18} /></button>}
          </div>

          {!options ? (
            <div className="p-6 text-sm text-slate-500">Cycle setup options are unavailable.</div>
          ) : (
            <form onSubmit={(event) => { void saveDraft(event); }} className="space-y-6 p-5">
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">Cycle name</span>
                  <input value={form.name} onChange={(event) => setField("name", event.target.value)} required maxLength={191} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" placeholder="FY 2026 Annual Review" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">Cycle type</span>
                  <select value={form.cycleType} onChange={(event) => setField("cycleType", event.target.value as CycleType)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                    {cycleTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">Appraisal template</span>
                  <select value={form.templateId} onChange={(event) => setField("templateId", event.target.value)} required className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                    <option value="">Select an active template</option>
                    {options.templates.map((template) => <option key={template.id} value={template.id}>{template.name} ({template.code})</option>)}
                  </select>
                </label>
                <DateField label="Appraisal start date" value={form.reviewStart} onChange={(value) => setField("reviewStart", value)} required />
                <DateField label="Appraisal end date" value={form.reviewEnd} onChange={(value) => setField("reviewEnd", value)} required min={form.reviewStart} />
                <DateField label="Self-assessment deadline" value={form.selfAssessmentDeadline} onChange={(value) => setField("selfAssessmentDeadline", value)} min={form.reviewStart} />
                <DateField label="Manager-review deadline" value={form.managerReviewDeadline} onChange={(value) => setField("managerReviewDeadline", value)} min={form.selfAssessmentDeadline || form.reviewStart} />
              </div>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Description</span>
                <textarea value={form.description} onChange={(event) => setField("description", event.target.value)} rows={2} maxLength={5000} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
              </label>

              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={form.requiresDepartmentHeadReview}
                  onChange={(event) => setField("requiresDepartmentHeadReview", event.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600"
                />
                <span>
                  <span className="block font-medium text-slate-900">Require Department Head review</span>
                  <span className="mt-0.5 block text-xs text-slate-500">When enabled, approval proceeds through Department Head, HR, then final management approval.</span>
                </span>
              </label>

              <div className="border-t border-slate-100 pt-5">
                <div className="mb-4">
                  <h3 className="font-medium text-slate-900">Eligible employees and groups</h3>
                  <p className="mt-1 text-xs text-slate-500">Selection rules are combined. Only active employees in this company are included at publication.</p>
                </div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <MultiSelect label="Employees" values={form.employeeIds} options={options.employees.map((employee) => ({ value: employee.empid, label: `${employee.name} (${employee.empid})` }))} onChange={(values) => setField("employeeIds", values)} />
                  <MultiSelect label="Departments" values={form.departmentIds} options={options.departments.map((department) => ({ value: String(department.id), label: department.name }))} onChange={(values) => setField("departmentIds", values)} />
                  <MultiSelect label="Designations" values={form.designations} options={options.positions.map((position) => ({ value: position.name, label: position.name }))} onChange={(values) => setField("designations", values)} />
                  <MultiSelect label="Employee types" values={form.employeeTypes} options={options.employeeTypes.map((type) => ({ value: type, label: type.replace("_", " ") }))} onChange={(values) => setField("employeeTypes", values)} />
                  <MultiSelect
                    label="Roles"
                    values={form.roleIds}
                    options={options.roles.map((role) => ({
                      value: String(role.id),
                      label: role.type === "SUPER_ADMIN" ? `${role.name} (super admin)` : role.name,
                    }))}
                    onChange={(values) => setField("roleIds", values)}
                  />
                </div>
              </div>

              {eligibleEmployees.length > 0 && (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between bg-slate-50 px-4 py-3">
                    <div className="text-sm font-medium text-slate-800">Manager reviewers</div>
                    <div className="text-xs text-slate-500">{eligibleEmployees.length} active employees resolved</div>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {eligibleEmployees.map((employee) => (
                      <div key={employee.empid} className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_1fr] sm:items-center">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-800">{employee.name}</div>
                          <div className="truncate text-xs text-slate-500">{employee.empid} · {employee.position || "No designation"}</div>
                        </div>
                        <select
                          value={managerAssignments[employee.empid] || ""}
                          onChange={(event) => setManagerAssignments((current) => ({ ...current, [employee.empid]: event.target.value }))}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                          aria-label={`Manager reviewer for ${employee.name}`}
                        >
                          <option value="">Select manager reviewer</option>
                          {(options.managerCandidatesByEmployee[employee.empid]?.length
                            ? options.managerCandidatesByEmployee[employee.empid]
                            : options.employees.filter((e) => e.empid !== employee.empid)
                          ).map(
                            (candidate) => (
                              <option key={candidate.empid} value={candidate.empid}>
                                {candidate.name} ({candidate.empid})
                              </option>
                            )
                          )}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-4">
                <button type="submit" disabled={saving || !options.templates.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  {editingId ? <Pencil size={15} /> : <CirclePlus size={16} />}
                  {saving ? "Saving..." : editingId ? "Save draft" : "Create draft"}
                </button>
                {editingId && (
                  <button type="button" onClick={resetForm} className="rounded-lg px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
                )}
              </div>
            </form>
          )}
        </section>
        )}
              {rejectModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
          onClick={() => { if (!saving) { setRejectModal(null); setRejectReason(""); } }}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="reject-modal-title" className="text-lg font-semibold text-slate-900">
              Reject cycle
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Rejecting <span className="font-medium">{rejectModal.cycleName}</span> returns it to draft
              so the creator can rework and resubmit.
            </p>

            <label className="mt-4 block">
              <span className="mb-1.5 block text-sm font-medium text-slate-700">
                Rejection reason <span className="text-rose-600">*</span>
              </span>
              <textarea
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                rows={3}
                maxLength={1000}
                autoFocus
                placeholder="Explain what needs to change before resubmission…"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setRejectModal(null); setRejectReason(""); }}
                disabled={saving}
                className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmReject()}
                disabled={saving || !rejectReason.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ThumbsDown size={15} />
                {saving ? "Rejecting…" : "Reject cycle"}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </main>
  );
}

function DateField({
  label,
  value,
  onChange,
  min,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <span className="relative block">
        <CalendarDays size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input type="date" value={value} min={min || undefined} onChange={(event) => onChange(event.target.value)} required={required} className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
      </span>
    </label>
  );
}