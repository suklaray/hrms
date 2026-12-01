"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { CheckCircle2, Download, Eye, FileText, RefreshCw } from "lucide-react";
import { swalConfirm } from "@/utils/confirmDialog";
import DocumentGeneratorModal from "@/Components/Documents/DocumentGeneratorModal";
import { getTemplate } from "@/lib/documents/documentRegistry";
import { PERMISSION_KEYS, PERMISSIONS } from "@/lib/rbacPermissions";

type Stage = "DEPARTMENT_HEAD" | "HR" | "FINAL";
type ReturnTarget = "EMPLOYEE" | "MANAGER";
type Outcome = "PROMOTION" | "SALARY_REVISION" | "BONUS" | "PIP" | "NO_CHANGE" | "OTHER";
type ApprovalRecord = {
  id: number;
  stage: number;
  stage_name: Stage | null;
  decision: string;
  returned_to: ReturnTarget | null;
  comment: string | null;
  acted_at: string;
  actor: { empid: string; name: string };
};
type Assessment = {
  assessment_type: "SELF" | "MANAGER";
  status: string;
  overall_rating: number | null;
  overall_comment: string | null;
  achievements: string | null;
  completed_goals: string | null;
  strengths: string | null;
  improvement_areas: string | null;
  development_recommendations: string | null;
  promotion_recommendation: string | null;
  salary_increment_recommendation: string | null;
  submitted_at: string | null;
  reviewer: { empid: string; name: string };
  ratings: Array<{
    kpi_id: number;
    kpi_name_snapshot: string;
    rating: number;
    rating_label_snapshot: string;
    weight_snapshot: number;
    comment: string | null;
  }>;
};
type Appraisal = {
  id: number;
  status: string;
  readOnly: boolean;
  current_approval_stage: Stage | null;
  final_rating: number | null;
  outcome: Outcome | null;
  compensation_recommendation: number | null;
  acknowledgment_status: "PENDING" | "ACKNOWLEDGED" | "DISPUTED" | "NOT_REQUIRED";
  acknowledgment_sent_at: string | null;
  acknowledgment_sent_by: string | null;
  employee: { empid: string; name: string; position: string | null };
  cycle: { name: string; cycle_type: string; requires_department_head_review: boolean };
  template: { name: string; version: number };
  assessments: Assessment[];
  approvals: ApprovalRecord[];
};

type ApprovalForm = {
  comment: string;
  returnTo: ReturnTarget;
  outcome: Outcome;
  outcomeComment: string;
  compensationRecommendation: string;
  pipStart: string;
  pipEnd: string;
  pipSummary: string;
  pipGoalTitle: string;
  pipGoalMeasure: string;
  pipGoalDueDate: string;
};

const initialForm: ApprovalForm = {
  comment: "",
  returnTo: "MANAGER",
  outcome: "NO_CHANGE",
  outcomeComment: "",
  compensationRecommendation: "",
  pipStart: "",
  pipEnd: "",
  pipSummary: "",
  pipGoalTitle: "",
  pipGoalMeasure: "",
  pipGoalDueDate: "",
};
type AppraisalDocument = {
  id: number;
  title: string;
  file_name?: string | null;
  generatedAt?: string | null;
  createdAt: string;
  previewUrl: string;
  downloadUrl: string;
};
function messageFrom(data: { error?: string; message?: string }) {
  return data.error || data.message || "The approval request failed.";
}

function stageLabel(stage: Stage | null) {
  if (stage === "DEPARTMENT_HEAD") return "Department Head";
  if (stage === "HR") return "HR Review";
  if (stage === "FINAL") return "Final Approval";
  return "Complete";
}

function dateTime(value: string) {
  return new Date(value).toLocaleString();
}

export default function AppraisalApprovalsClient() {
  const [records, setRecords] = useState<Appraisal[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [form, setForm] = useState<ApprovalForm>(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [documents, setDocuments] = useState<AppraisalDocument[]>([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [capabilities, setCapabilities] = useState({
    recommendIncrement: false,
    recommendPromotion: false,
    managePip: false,
    downloadDocuments: false,
    viewCompensation: false,
    generateDocuments: false,
    sendForAcknowledgment: false,
  });
  const [activeDoc, setActiveDoc] = useState<{
    permission: string;
    record: Appraisal;
  } | null>(null);
  const loadRecords = useCallback(async () => {
    try {
      const response = await fetch("/api/appraisals/approvals", {
        credentials: "include",
      });
      if (response.status === 401) {
        window.location.assign("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      const items: Appraisal[] = result.data;
      setCapabilities(result.capabilities || {
        recommendIncrement: false,
        recommendPromotion: false,
        managePip: false,
        downloadDocuments: false,
        viewCompensation: false,
        sendForAcknowledgment: false,
        generateDocuments: false,
      });
      setRecords(items);
      if (!items.some((item: Appraisal) => item.id === activeId)) {
        setActiveId(items[0]?.id ?? null);
      }
    } catch (error) {
      console.error("Failed to load appraisal approvals:", error);
      toast.error(error instanceof Error ? error.message : "Unable to load approvals.");
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void Promise.resolve().then(loadRecords);
  }, [loadRecords]);

  const appraisal = records.find((item) => item.id === activeId) || null;

  const stage = appraisal?.current_approval_stage;

  const pending =
    appraisal?.status === "PENDING_APPROVAL" &&
    (
      stage === "HR" ||
      stage === "FINAL" ||
      stage === "DEPARTMENT_HEAD"
    );

  const isReadOnly = appraisal?.readOnly === true;
  const self = appraisal?.assessments.find((assessment) => assessment.assessment_type === "SELF");
  const manager = appraisal?.assessments.find((assessment) => assessment.assessment_type === "MANAGER");
  const setField = <K extends keyof ApprovalForm>(key: K, value: ApprovalForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const decide = async (decision: "FORWARDED" | "APPROVED" | "RETURNED" | "REJECTED") => {
    if (!appraisal) return;
    if ((decision === "RETURNED" || decision === "REJECTED") && !form.comment.trim()) {
      toast.error("A reason is required to return or reject an appraisal.");
      return;
    }
    if (decision === "APPROVED" && form.outcome === "PIP" && (
      !form.pipStart || !form.pipEnd || !form.pipGoalTitle.trim() ||
      !form.pipGoalMeasure.trim() || !form.pipGoalDueDate
    )) {
      toast.error("Complete the PIP period and one measurable goal before approval.");
      return;
    }
    const confirmation =
      decision === "FORWARDED" ? `Forward this appraisal to Final Approval?` :
      decision === "APPROVED" ? "Finalize this appraisal? You can send it to the employee for acknowledgment afterward." :
      decision === "RETURNED" ? `Return this appraisal to the ${form.returnTo === "EMPLOYEE" ? "employee" : "manager"} for correction?` :
      "Reject this appraisal?";
    const confirmed = await swalConfirm(confirmation);

    if (!confirmed) return;


    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/approvals", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appraisalId: appraisal.id,
          decision,
          comment: form.comment,
          ...(decision === "RETURNED" ? { returnTo: form.returnTo } : {}),
          ...(decision === "APPROVED" ? {
            outcome: form.outcome,
            outcomeComment: form.outcomeComment,
            compensationRecommendation: form.compensationRecommendation || null,
            ...(form.outcome === "PIP" ? {
              pip: {
                startDate: form.pipStart,
                endDate: form.pipEnd,
                summary: form.pipSummary,
                goals: [{
                  title: form.pipGoalTitle,
                  measure: form.pipGoalMeasure,
                  dueDate: form.pipGoalDueDate,
                }],
              },
            } : {}),
          } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      toast.success(
        decision === "FORWARDED" ? "Appraisal forwarded." :
        decision === "APPROVED" ? "Appraisal finalized." :
        decision === "RETURNED" ? "Appraisal returned for correction." : "Appraisal rejected."
      );
      setForm(initialForm);
      await loadRecords();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to record approval.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <main className="p-8 text-center text-sm text-slate-500">Loading appraisal approvals...</main>;
  }
 const openAppraisalLetter = () => {
  if (!appraisal) return;

  const template = getTemplate(
    PERMISSIONS.APPRAISAL.DOWNLOAD_DOCUMENT
  );

  if (!template) {
    toast.error("Appraisal letter template not found.");
    return;
  }

  setActiveDoc({
    permission: template.id,
    record: appraisal,
  });
};
const sendForAcknowledgment = async () => {
  if (!appraisal) return;

  if (appraisal.status !== "FINALIZED") {
    toast.error("Only finalized appraisals can be sent for acknowledgment.");
    return;
  }

  if (appraisal.acknowledgment_sent_at) {
    toast.info("This appraisal has already been sent for acknowledgment.");
    return;
  }

  const confirmed = await swalConfirm(
    `Send ${appraisal.employee.name}'s finalized appraisal for acknowledgment?`
  );

  if (!confirmed) return;

  setSaving(true);

  try {
    const response = await fetch(
      `/api/appraisals/${appraisal.id}/acknowledgment`,
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(messageFrom(result));
    }

    toast.success("Appraisal sent to the employee for acknowledgment.");

    await loadRecords();
  } catch (error) {
    toast.error(
      error instanceof Error
        ? error.message
        : "Unable to send appraisal for acknowledgment."
    );
  } finally {
    setSaving(false);
  }
};
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Performance</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Appraisal Approvals</h1>
            <p className="mt-1 text-sm text-slate-600">Pending decisions, reviewer comments, and immutable approval history.</p>
          </div>
          <button type="button" onClick={() => { setLoading(true); void loadRecords(); }} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700">
            <RefreshCw size={15} /> Refresh
          </button>
        </header>

        {records.length === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="font-semibold text-slate-900">No pending approvals or history</h2>
            <p className="mt-1 text-sm text-slate-600">Appraisals awaiting your approval will appear here.</p>
          </section>
        ) : (
          <>
            <label className="block rounded-xl border border-slate-200 bg-white p-4 text-sm font-medium text-slate-700">
              Appraisal
              <select value={appraisal?.id || ""} onChange={(event) => {
                setActiveId(Number(event.target.value));
                setForm(initialForm);
              }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                {records.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.employee.name} · {item.cycle.name} · {item.status.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>

            {appraisal && (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{appraisal.cycle.cycle_type.replaceAll("_", " ")}</p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">{appraisal.employee.name}</h2>
                      <p className="mt-1 text-sm text-slate-600">{appraisal.employee.position || "Position not specified"} · {appraisal.cycle.name}</p>
                      <p className="mt-1 text-xs text-slate-500">{appraisal.template.name} · v{appraisal.template.version}</p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{appraisal.status.replaceAll("_", " ")}</span>
                        {isReadOnly ? (
                          <p className="mt-2 text-xs font-semibold text-amber-700">
                            Forwarded to Final Approval — Read Only
                          </p>
                        ) : (
                          pending && (
                            <p className="mt-2 text-xs font-medium text-indigo-700">
                              Current stage: {stageLabel(stage)}
                            </p>
                          )
                        )}                    
                    </div>
                  </div>
                  <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                    <div><p className="text-xs text-slate-500">Self-assessment score</p><p className="text-sm font-semibold text-slate-800">{self?.overall_rating == null ? "Not scored" : self.overall_rating.toFixed(2)}</p></div>
                    <div><p className="text-xs text-slate-500">Manager evaluation score</p><p className="text-sm font-semibold text-slate-800">{manager?.overall_rating == null ? "Not scored" : manager.overall_rating.toFixed(2)}</p></div>
                    <div><p className="text-xs text-slate-500">Final score</p><p className="text-sm font-semibold text-indigo-700">{appraisal.final_rating == null ? "Pending final approval" : appraisal.final_rating.toFixed(2)}</p></div>
                  </div>
                </section>

                <section className="grid gap-5 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="font-semibold text-slate-900">Employee self-assessment</h3>
                    <ReadOnly label="Achievements" value={self?.achievements} />
                    <ReadOnly label="Completed goals" value={self?.completed_goals} />
                    <ReadOnly label="Employee comments" value={self?.overall_comment} />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h3 className="font-semibold text-slate-900">Manager evaluation</h3>
                    <ReadOnly label="Manager" value={manager?.reviewer.name} />
                    <ReadOnly label="Strengths" value={manager?.strengths} />
                    <ReadOnly label="Improvement areas" value={manager?.improvement_areas} />
                    <ReadOnly label="Development recommendations" value={manager?.development_recommendations} />
                    <ReadOnly label="Promotion recommendation" value={manager?.promotion_recommendation} />
                    <ReadOnly label="Salary increment recommendation" value={manager?.salary_increment_recommendation} />
                    <ReadOnly label="Overall manager feedback" value={manager?.overall_comment} />
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-4">
                    <h3 className="font-semibold text-slate-900">KPI ratings and reviewer comments</h3>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {(manager?.ratings || []).map((rating) => {
                      const selfRating = self?.ratings.find((item) => item.kpi_id === rating.kpi_id);
                      return (
                        <article key={rating.kpi_id} className="grid gap-3 p-4 md:grid-cols-3">
                          <div><p className="text-sm font-medium text-slate-900">{rating.kpi_name_snapshot}</p><p className="text-xs text-slate-500">{rating.weight_snapshot}% weight</p></div>
                          <div><p className="text-xs font-semibold text-blue-700">Employee: {selfRating ? `${selfRating.rating} · ${selfRating.rating_label_snapshot}` : "Not rated"}</p><p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{selfRating?.comment || "No comment"}</p></div>
                          <div><p className="text-xs font-semibold text-indigo-700">Manager: {rating.rating} · {rating.rating_label_snapshot}</p><p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{rating.comment || "No comment"}</p></div>
                        </article>
                      );
                    })}
                    {(!manager?.ratings.length) && <p className="p-5 text-sm text-slate-500">No KPI ratings available.</p>}
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="font-semibold text-slate-900">Approval history</h3>
                  {appraisal.approvals.length ? (
                    <ol className="mt-3 space-y-3">
                      {appraisal.approvals.map((approval) => (
                        <li key={approval.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-medium text-slate-800">{approval.stage_name ? stageLabel(approval.stage_name) : `Approval stage ${approval.stage}`} · {approval.decision.replaceAll("_", " ")}{approval.returned_to ? ` to ${approval.returned_to === "EMPLOYEE" ? "employee" : "manager"}` : ""}</p>
                            <time className="text-xs text-slate-500">{dateTime(approval.acted_at)}</time>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">By {approval.actor.name} ({approval.actor.empid})</p>
                          {approval.comment && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{approval.comment}</p>}
                        </li>
                      ))}
                    </ol>
                  ) : <p className="mt-2 text-sm text-slate-500">No approval decisions recorded yet.</p>}
                </section>

                {capabilities.downloadDocuments && (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold text-slate-900">Appraisal documents</h3>
                        <p className="mt-1 text-xs text-slate-500">Official letters are available after final approval. Salary and promotion letters also require their approved payroll or designation details.</p>
                      </div>
                      {appraisal.status === "FINALIZED" && capabilities.generateDocuments && (
                        <div className="flex flex-wrap gap-2">
                          {/* <DocumentButton busy={documentBusy} label="Evaluation letter" onClick={() => void generateDocument("APPRAISAL_EVALUATION")} /> */}
                          {/* <DocumentButton busy={documentBusy} label="Appraisal summary" onClick={() => void generateDocument("SUMMARY")} /> */}
                          {appraisal.outcome === "SALARY_REVISION" && capabilities.viewCompensation && (
                              <DocumentButton
                                busy={documentBusy}
                                label="Appraisal Letter"
                                onClick={openAppraisalLetter}
                              />
                          )}
                          {/* {appraisal.outcome === "PROMOTION" && capabilities.recommendPromotion && (
                            <DocumentButton busy={documentBusy} label="Promotion letter" onClick={() => void generateDocument("PROMOTION")} />
                          )} */}
                          {/* {appraisal.outcome === "PIP" && capabilities.managePip && (
                            <DocumentButton busy={documentBusy} label="PIP letter" onClick={() => void generateDocument("PIP")} />
                          )} */}
                        </div>
                      )}
                    </div>
                    {documentsLoading ? (
                      <p className="mt-4 text-sm text-slate-500">Loading documents...</p>
                    ) : documents.length ? (
                      <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
                        {documents.map((document) => (
                          <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <FileText size={16} className="text-indigo-600" />
                              <div>
                                <p className="text-sm font-medium text-slate-800">{document.title}</p>
                                <p className="text-xs text-slate-500">{document.file_name || "PDF"} · {dateTime(document.generatedAt || document.createdAt)}</p>
                              </div>
                            </div>
                            <div className="flex gap-3">
                              <a href={document.previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"><Eye size={14} /> Preview</a>
                              <a href={document.downloadUrl} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"><Download size={14} /> Download</a>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-4 text-sm text-slate-500">No appraisal documents have been generated.</p>}
                  </section>
                )}

                {pending && !isReadOnly && (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="font-semibold text-slate-900">{stageLabel(stage)} decision</h3>
                    <label className="mt-4 block text-sm font-medium text-slate-700">
                      Reviewer comment{stage === "FINAL" ? "" : " (required for return or rejection)"}
                      <textarea value={form.comment} onChange={(event) => setField("comment", event.target.value)} rows={3} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Add a review comment or required return/rejection reason." />
                    </label>
                    <label className="mt-3 block text-sm font-medium text-slate-700">
                      Return for correction to
                      <select value={form.returnTo} onChange={(event) => setField("returnTo", event.target.value as ReturnTarget)} className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                        <option value="MANAGER">Reporting manager</option>
                        <option value="EMPLOYEE">Employee</option>
                      </select>
                    </label>
                    {stage === "FINAL" && (
                      <div className="mt-4 space-y-4 rounded-lg bg-slate-50 p-4">
                        <label className="block text-sm font-medium text-slate-700">Final outcome
                          <select value={form.outcome} onChange={(event) => setField("outcome", event.target.value as Outcome)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                            <option value="NO_CHANGE">No change</option>
                            {capabilities.recommendPromotion && <option value="PROMOTION">Promotion</option>}
                            <option value="SALARY_REVISION">Salary revision</option>
                            <option value="BONUS">Bonus</option>
                            {capabilities.managePip && <option value="PIP">Performance improvement plan</option>}
                            <option value="OTHER">Other</option>
                          </select>
                        </label>
                        <label className="block text-sm font-medium text-slate-700">Outcome notes
                          <textarea value={form.outcomeComment} onChange={(event) => setField("outcomeComment", event.target.value)} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                        </label>
                        {capabilities.recommendIncrement && <label className="block text-sm font-medium text-slate-700">Salary increment recommendation (optional)
                          <input type="number" min="0" step="0.01" value={form.compensationRecommendation} onChange={(event) => setField("compensationRecommendation", event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                          <span className="mt-1 block text-xs text-slate-500">This is a recommendation only; it does not change payroll.</span>
                        </label>}
                        {form.outcome === "PIP" && capabilities.managePip && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <DateField label="PIP start date" value={form.pipStart} onChange={(value) => setField("pipStart", value)} />
                            <DateField label="PIP end date" value={form.pipEnd} onChange={(value) => setField("pipEnd", value)} />
                            <label className="block text-sm font-medium text-slate-700 sm:col-span-2">PIP summary
                              <textarea value={form.pipSummary} onChange={(event) => setField("pipSummary", event.target.value)} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            </label>
                            <label className="block text-sm font-medium text-slate-700">Goal title
                              <input value={form.pipGoalTitle} onChange={(event) => setField("pipGoalTitle", event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            </label>
                            <label className="block text-sm font-medium text-slate-700">Goal due date
                              <input type="date" value={form.pipGoalDueDate} onChange={(event) => setField("pipGoalDueDate", event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            </label>
                            <label className="block text-sm font-medium text-slate-700 sm:col-span-2">Measurable success criteria
                              <textarea value={form.pipGoalMeasure} onChange={(event) => setField("pipGoalMeasure", event.target.value)} rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" />
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="mt-5 flex flex-wrap justify-end gap-3">
                      <button type="button" disabled={saving} onClick={() => void decide("REJECTED")} className="rounded-lg border border-rose-200 px-4 py-2.5 text-sm font-semibold text-rose-700 disabled:opacity-50">Reject</button>
                      <button type="button" disabled={saving} onClick={() => void decide("RETURNED")} className="rounded-lg border border-amber-200 px-4 py-2.5 text-sm font-semibold text-amber-800 disabled:opacity-50">Return for correction</button>
                      {stage !== "FINAL" ? (
                        <button type="button" disabled={saving} onClick={() => void decide("FORWARDED")} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Forward to next stage</button>
                      ) : (
                        <button type="button" disabled={saving} onClick={() => void decide("APPROVED")} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><CheckCircle2 size={16} /> Final approve</button>
                      )}
                    </div>
                  </section>
                )}
                  {appraisal.status === "FINALIZED" && (
                    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <h3 className="font-semibold text-slate-900">
                            Employee Acknowledgment
                          </h3>

                          <p className="mt-1 text-sm text-slate-500">
                            Send the finalized appraisal to the employee for acknowledgment.
                          </p>

                          {appraisal.acknowledgment_sent_at ? (
                            <p className="mt-2 text-sm font-medium text-emerald-700">
                              Sent for acknowledgment on{" "}
                              {dateTime(appraisal.acknowledgment_sent_at)}
                            </p>
                          ) : (
                            <p className="mt-2 text-sm text-amber-700">
                              Not yet sent to the employee.
                            </p>
                          )}

                          {appraisal.acknowledgment_sent_at && (
                            <p className="mt-1 text-xs text-slate-500">
                              Employee response:{" "}
                              {appraisal.acknowledgment_status.replaceAll("_", " ")}
                            </p>
                          )}
                        </div>

                        {capabilities.sendForAcknowledgment &&
                          !appraisal.acknowledgment_sent_at && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void sendForAcknowledgment()}
                              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {saving ? "Sending..." : "Send for Acknowledgment"}
                            </button>
                          )}
                      </div>
                    </section>
                  )}
              </>
            )}
          </>
        )}
        {activeDoc && (() => {
          const template = getTemplate(activeDoc.permission);

          if (!template) return null;

          return (
            <DocumentGeneratorModal
              template={template}
              record={activeDoc.record}
              onClose={() => setActiveDoc(null)}
              onSaved={() => {
                setActiveDoc(null);
              }}
            />
          );
        })()}
      </div>
    </main>
  );
}

function ReadOnly({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="mt-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{value || "Not provided"}</p>
    </div>
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">{label}
      <input type="date" required value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" />
    </label>
  );
}

function DocumentButton({
  busy,
  label,
  onClick,
}: {
  busy: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
    >
      {busy ? "Generating..." : label}
    </button>
  );
}
