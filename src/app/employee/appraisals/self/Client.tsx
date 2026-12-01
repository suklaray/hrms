"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { useRouter } from "@/lib/compatRouter";
import { swalConfirm } from "@/utils/confirmDialog";

type RatingDraft = { rating: string; comment: string };

type Band = { rating_value: number; label: string; description: string | null };

type Kpi = {
  id: number;
  name: string;
  description: string | null;
  evaluation_criteria: string | null;
  weight: number;
  is_required: boolean;
};

type Assessment = {
  id: number;
  assessment_type: "SELF" | "MANAGER";
  status: string;
  overall_rating: number | null;
  overall_comment: string | null;
  achievements: string | null;
  completed_goals: string | null;
  submitted_at: string | null;
  ratings: Array<{
    kpi_id: number;
    rating: number;
    weight_snapshot: number;
    rating_label_snapshot: string;
    comment: string | null;
  }>;
};

type Appraisal = {
  id: number;
  employee_name_snapshot: string;
  employee_position_snapshot: string | null;
  status: string;
  acknowledgment_sent_at: string | null;
    acknowledgment_status:
    | "PENDING"
    | "ACKNOWLEDGED"
    | "DISPUTED"
    | "NOT_REQUIRED";
    acknowledged_at: string | null;
    acknowledgment_comment: string | null;
  cycle: {
    name: string;
    cycle_type: string;
    review_start: string;
    review_end: string;
    self_assessment_deadline: string | null;
    status: string;
  };
  template: {
    name: string;
    version: number;
    sections: Array<{
      id: number;
      name: string;
      description: string | null;
      kpis: Kpi[];
    }>;
    ratingScale: {
      name: string;
      bands: Band[];
    };
  };
  assessments: Assessment[];
  approvals: Array<{
    decision: string;
    returned_to: "EMPLOYEE" | "MANAGER" | null;
    comment: string | null;
    acted_at: string;
  }>;
};

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "Not set";
}

function ReadOnlyText({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{value || "Not provided"}</p>
    </div>
  );
}

function TextArea({
  label,
  value,
  onChange,
  disabled,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  placeholder: string;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <textarea
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-100"
      />
    </label>
  );
}

export default function SelfAssessmentClient() {
  const router = useRouter();
  const [appraisals, setAppraisals] = useState<Appraisal[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [ratings, setRatings] = useState<Record<number, RatingDraft>>({});
  const [overallComment, setOverallComment] = useState("");
  const [achievements, setAchievements] = useState("");
  const [completedGoals, setCompletedGoals] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [acknowledgmentComment, setAcknowledgmentComment] = useState("");
  const [acknowledgmentBusy, setAcknowledgmentBusy] = useState(false);
  const applyAppraisal = useCallback((appraisal: Appraisal) => {
    setActiveId(appraisal.id);
    const self = appraisal.assessments.find((a) => a.assessment_type === "SELF");
    setRatings(
      Object.fromEntries(
        (self?.ratings || []).map((r) => [
          r.kpi_id,
          { rating: String(r.rating), comment: r.comment || "" },
        ])
      )
    );
    setOverallComment(self?.overall_comment || "");
    setAchievements(self?.achievements || "");
    setCompletedGoals(self?.completed_goals || "");
  }, []);

  const loadAppraisals = useCallback(async () => {
    try {
      const res = await fetch("/api/employee/appraisals/self", { credentials: "include" });
      if (res.status === 401) { router.replace("/login"); return; }
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || "Unable to load appraisals.");
      const records: Appraisal[] = result.data;
      setAppraisals(records);
      if (records.length) {
        const selected =
          records.find((a) => a.id === activeId) ||
          records.find(
            (a) =>
              a.status === "SELF_ASSESSMENT" ||
              (a.status === "RETURNED" &&
                a.approvals.some((ap) => ap.decision === "RETURNED" && ap.returned_to === "EMPLOYEE"))
          ) ||
          records[0];
        applyAppraisal(selected);
      } else {
        setActiveId(null);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to load self-assessments.");
    } finally {
      setLoading(false);
    }
  }, [activeId, applyAppraisal, router]);

  useEffect(() => {
    void Promise.resolve().then(loadAppraisals);
  }, [loadAppraisals]);

  const appraisal = appraisals.find((a) => a.id === activeId) || null;
  const selfAssessment = appraisal?.assessments.find((a) => a.assessment_type === "SELF");
  const managerAssessment = appraisal?.assessments.find((a) => a.assessment_type === "MANAGER");

  const editable = Boolean(
    appraisal &&
      ((appraisal.status === "SELF_ASSESSMENT" && selfAssessment?.status !== "SUBMITTED") ||
        (appraisal.status === "RETURNED" &&
          appraisal.approvals.some(
            (ap) => ap.decision === "RETURNED" && ap.returned_to === "EMPLOYEE"
          )))
  );

  const deadlinePassed = Boolean(
    appraisal?.cycle.self_assessment_deadline &&
      new Date(`${appraisal.cycle.self_assessment_deadline.slice(0, 10)}T23:59:59`) < new Date()
  );

  const allKpis = appraisal?.template.sections.flatMap((s) => s.kpis) || [];
  const selfScore = allKpis.reduce(
    (total, kpi) => total + (Number(ratings[kpi.id]?.rating) || 0) * (kpi.weight / 100),
    0
  );

  const latestReturn = appraisal?.approvals.find(
    (ap) => ap.decision === "RETURNED" && ap.returned_to === "EMPLOYEE"
  );

  const updateRating = (kpiId: number, update: Partial<RatingDraft>) => {
    setRatings((prev) => ({
      ...prev,
      [kpiId]: { rating: prev[kpiId]?.rating || "", comment: prev[kpiId]?.comment || "", ...update },
    }));
  };

  const saveAssessment = async (submit: boolean) => {
    if (!appraisal || !editable) { toast.error("This self-assessment is read-only."); return; }
    if (deadlinePassed) { toast.error("The self-assessment deadline has passed."); return; }
    if (submit) {
      if (!overallComment.trim()) { toast.error("Add overall comments before submitting."); return; }
      const missing = allKpis.find(
        (kpi) => kpi.is_required && (!ratings[kpi.id]?.rating || !ratings[kpi.id]?.comment.trim())
      );
      if (missing) { toast.error(`Add a rating and comment for required KPI: ${missing.name}.`); return; }
      const confirmed = await swalConfirm(
        "Submit this self-assessment? It will become read-only after submission."
      );

      if (!confirmed) return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/employee/appraisals/self", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appraisalId: appraisal.id,
          ratings: Object.entries(ratings)
            .filter(([, v]) => v.rating !== "")
            .map(([kpiId, v]) => ({ kpiId: Number(kpiId), rating: Number(v.rating), comment: v.comment })),
          overallComment,
          achievements,
          completedGoals,
          submit,
        }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || "Unable to save.");
      toast.success(submit ? "Self-assessment submitted successfully." : "Draft saved.");
      await loadAppraisals();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to save the self-assessment.");
    } finally {
      setSaving(false);
    }
  };
  const submitAcknowledgment = async (
  decision: "ACKNOWLEDGED" | "DISPUTED"
) => {
  if (!appraisal) return;

  if (!appraisal.acknowledgment_sent_at) {
    toast.error("This appraisal has not been sent for acknowledgment.");
    return;
  }

  if (appraisal.acknowledgment_status !== "PENDING") {
    toast.error("You have already responded to this appraisal.");
    return;
  }

  if (decision === "DISPUTED" && !acknowledgmentComment.trim()) {
    toast.error("Please provide a comment explaining your disagreement.");
    return;
  }

  const confirmed = await swalConfirm(
    decision === "ACKNOWLEDGED"
      ? "Confirm that you have reviewed the final appraisal?"
      : "Are you sure you want to dispute this appraisal?"
  );

  if (!confirmed) return;

  setAcknowledgmentBusy(true);

  try {
    const res = await fetch("/api/employee/appraisals/self/acknowledgment", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        appraisalId: appraisal.id,
        decision,
        comment: acknowledgmentComment.trim() || null,
      }),
    });

    const result = await res.json();

    if (!res.ok || !result.success) {
      throw new Error(
        result.error || "Unable to submit appraisal acknowledgment."
      );
    }

    toast.success(
      decision === "ACKNOWLEDGED"
        ? "Appraisal acknowledged successfully."
        : "Appraisal disputed successfully."
    );

    setAcknowledgmentComment("");

    await loadAppraisals();
  } catch (error) {
    toast.error(
      error instanceof Error
        ? error.message
        : "Unable to submit acknowledgment."
    );
  } finally {
    setAcknowledgmentBusy(false);
  }
};
  if (loading) {
    return <main className="p-8 text-center text-sm text-slate-500">Loading your appraisals...</main>;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Performance</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Self Assessment</h1>
            <p className="mt-1 text-sm text-slate-600">
              Rate yourself against each KPI and submit for manager review.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { setLoading(true); void loadAppraisals(); }}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </header>

        {appraisals.length === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="font-semibold text-slate-900">No appraisals assigned</h2>
            <p className="mt-1 text-sm text-slate-600">
              Your manager will assign an appraisal cycle to you. Check back later.
            </p>
          </section>
        ) : (
          <>
            {/* Appraisal selector */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <label className="block text-sm font-medium text-slate-700">
                Select appraisal cycle
                <select
                  value={appraisal?.id || ""}
                  onChange={(e) => {
                    const selected = appraisals.find((a) => a.id === Number(e.target.value));
                    if (selected) applyAppraisal(selected);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {appraisals.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.cycle.name} · {a.status.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {appraisal && (
              <>
                {/* Appraisal info */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                        {appraisal.cycle.cycle_type.replaceAll("_", " ")}
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">{appraisal.cycle.name}</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {appraisal.employee_position_snapshot || "Position not specified"}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatDate(appraisal.cycle.review_start)} – {formatDate(appraisal.cycle.review_end)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                        {appraisal.status.replaceAll("_", " ")}
                      </span>
                      <p className={`mt-2 text-xs ${deadlinePassed ? "text-rose-700" : "text-slate-500"}`}>
                        Self-assessment deadline: {formatDate(appraisal.cycle.self_assessment_deadline)}
                        {deadlinePassed ? " · passed" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">Template</p>
                      <p className="text-sm font-medium text-slate-800">
                        {appraisal.template.name} · v{appraisal.template.version}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Your weighted score</p>
                      <p className="text-sm font-medium text-indigo-700">
                        {editable || selfAssessment?.overall_rating == null
                          ? selfScore.toFixed(2)
                          : Number(selfAssessment.overall_rating).toFixed(2)}
                      </p>
                    </div>
                    {managerAssessment?.overall_rating != null && (
                      <div>
                        <p className="text-xs text-slate-500">Manager score</p>
                        <p className="text-sm font-medium text-slate-800">
                          {Number(managerAssessment.overall_rating).toFixed(2)}
                        </p>
                      </div>
                    )}
                  </div>
                </section>
                  {/* Final Appraisal Acknowledgment */}
                  {appraisal.acknowledgment_sent_at && (
                    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="font-semibold text-slate-900">
                            Final Appraisal Acknowledgment
                          </h3>

                          <p className="mt-1 text-sm text-slate-600">
                            HR has sent your finalized appraisal for acknowledgment.
                          </p>

                          <p className="mt-1 text-xs text-slate-500">
                            Sent on: {formatDate(appraisal.acknowledgment_sent_at)}
                          </p>
                        </div>

                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${appraisal.acknowledgment_status === "ACKNOWLEDGED"
                              ? "bg-green-100 text-green-700"
                              : appraisal.acknowledgment_status === "DISPUTED"
                                ? "bg-red-100 text-red-700"
                                : "bg-amber-100 text-amber-700"
                            }`}
                        >
                          {appraisal.acknowledgment_status.replaceAll("_", " ")}
                        </span>
                      </div>

                      {appraisal.acknowledgment_status === "PENDING" && (
                        <div className="mt-5 space-y-4 border-t border-slate-100 pt-4">
                          <p className="text-sm text-slate-700">
                            Please review your final appraisal and select whether you
                            acknowledge or dispute the outcome.
                          </p>

                          <TextArea
                            label="Comment (required if disputing)"
                            value={acknowledgmentComment}
                            onChange={setAcknowledgmentComment}
                            disabled={acknowledgmentBusy}
                            placeholder="Enter your comments if you disagree with the appraisal."
                          />

                          <div className="flex flex-wrap justify-end gap-3">
                            <button
                              type="button"
                              disabled={acknowledgmentBusy}
                              onClick={() => void submitAcknowledgment("DISPUTED")}
                              className="rounded-lg border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              Dispute Appraisal
                            </button>

                            <button
                              type="button"
                              disabled={acknowledgmentBusy}
                              onClick={() => void submitAcknowledgment("ACKNOWLEDGED")}
                              className="rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                            >
                              {acknowledgmentBusy ? "Submitting..." : "Acknowledge Appraisal"}
                            </button>
                          </div>
                        </div>
                      )}

                      {appraisal.acknowledgment_status !== "PENDING" && (
                        <div className="mt-4 border-t border-slate-100 pt-4">
                          <p className="text-sm text-slate-600">
                            {appraisal.acknowledgment_status === "ACKNOWLEDGED"
                              ? `You acknowledged this appraisal on ${formatDate(appraisal.acknowledged_at)}.`
                              : appraisal.acknowledgment_status === "DISPUTED"
                                ? `You disputed this appraisal on ${formatDate(appraisal.acknowledged_at)}.`
                                : "Acknowledgment is not required."}
                          </p>

                          {appraisal.acknowledgment_comment && (
                            <div className="mt-3 rounded-lg bg-slate-50 p-3">
                              <p className="text-xs font-semibold text-slate-600">
                                Your comment
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                                {appraisal.acknowledgment_comment}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  )}
                {/* Returned notice */}
                {latestReturn && (
                  <section className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <h3 className="text-sm font-semibold text-amber-900">Changes requested</h3>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-amber-800">
                      {latestReturn.comment || "Please review and update your self-assessment."}
                    </p>
                  </section>
                )}

                {/* KPI sections */}
                <section className="space-y-5">
                  {appraisal.template.sections.map((section) => (
                    <div
                      key={section.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
                    >
                      <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
                        <h3 className="font-semibold text-slate-900">{section.name}</h3>
                        {section.description && (
                          <p className="mt-1 text-sm text-slate-600">{section.description}</p>
                        )}
                      </div>
                      <div className="divide-y divide-slate-100">
                        {section.kpis.map((kpi) => (
                          <article key={kpi.id} className="space-y-3 p-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <h4 className="font-medium text-slate-900">
                                  {kpi.name}
                                  {kpi.is_required && (
                                    <span className="ml-1 text-rose-600" aria-label="mandatory">*</span>
                                  )}
                                </h4>
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {kpi.weight}% weight · {kpi.is_required ? "Mandatory rating and comment" : "Optional"}
                                </p>
                              </div>
                              <label className="w-full max-w-xs text-xs font-medium text-slate-700">
                                Your rating
                                <select
                                  disabled={!editable || deadlinePassed}
                                  value={ratings[kpi.id]?.rating || ""}
                                  onChange={(e) => updateRating(kpi.id, { rating: e.target.value })}
                                  className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                                >
                                  <option value="">Select rating</option>
                                  {appraisal.template.ratingScale.bands.map((band) => (
                                    <option key={band.rating_value} value={band.rating_value}>
                                      {band.rating_value} – {band.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            {kpi.description && (
                              <p className="text-sm text-slate-600">{kpi.description}</p>
                            )}
                            {kpi.evaluation_criteria && (
                              <div className="rounded-md bg-indigo-50 p-3">
                                <p className="text-xs font-semibold text-indigo-900">Evaluation criteria</p>
                                <p className="mt-1 whitespace-pre-wrap text-sm text-indigo-800">
                                  {kpi.evaluation_criteria}
                                </p>
                              </div>
                            )}
                            <label className="block text-xs font-medium text-slate-700">
                              Your comment{kpi.is_required ? " (required)" : ""}
                              <textarea
                                disabled={!editable || deadlinePassed}
                                value={ratings[kpi.id]?.comment || ""}
                                onChange={(e) => updateRating(kpi.id, { comment: e.target.value })}
                                rows={2}
                                placeholder="Describe your performance with specific examples."
                                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-100"
                              />
                            </label>
                            {/* Show manager rating if available */}
                            {managerAssessment && (() => {
                              const mr = managerAssessment.ratings.find((r) => r.kpi_id === kpi.id);
                              return mr ? (
                                <div className="rounded-md bg-green-50 p-3">
                                  <p className="text-xs font-semibold text-green-900">
                                    Manager rating: {mr.rating} · {mr.rating_label_snapshot}
                                  </p>
                                  {mr.comment && (
                                    <p className="mt-1 whitespace-pre-wrap text-xs text-green-800">{mr.comment}</p>
                                  )}
                                </div>
                              ) : null;
                            })()}
                          </article>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>

                {/* Overall comments */}
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-slate-900">Overall self-assessment</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Summarise your performance, achievements, and goals for this review period.
                      </p>
                    </div>
                    <div className="rounded-lg bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800">
                      Weighted score: {selfScore.toFixed(2)}
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <TextArea
                      label="Key achievements"
                      value={achievements}
                      onChange={setAchievements}
                      disabled={!editable || deadlinePassed}
                      placeholder="List your key achievements during this review period."
                    />
                    <TextArea
                      label="Completed goals"
                      value={completedGoals}
                      onChange={setCompletedGoals}
                      disabled={!editable || deadlinePassed}
                      placeholder="Describe the goals you completed."
                    />
                    <div className="md:col-span-2">
                      <TextArea
                        label="Overall comments (required to submit)"
                        value={overallComment}
                        onChange={setOverallComment}
                        disabled={!editable || deadlinePassed}
                        placeholder="Provide an overall summary of your performance."
                      />
                    </div>
                  </div>
                  {selfAssessment?.submitted_at && (
                    <p className="mt-4 text-xs text-slate-500">
                      Submitted on {formatDate(selfAssessment.submitted_at)}.
                    </p>
                  )}
                </section>

                {/* Action bar */}
                {editable && (
                  <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
                    <button
                      type="button"
                      onClick={() => void saveAssessment(false)}
                      disabled={saving || deadlinePassed}
                      className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save draft"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveAssessment(true)}
                      disabled={saving || deadlinePassed}
                      className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <CheckCircle2 size={16} /> Submit self-assessment
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
