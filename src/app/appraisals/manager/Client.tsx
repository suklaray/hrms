"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { useRouter } from "@/lib/compatRouter";
import PerformanceContextSections from "./PerformanceContextSections";
import type { AppraisalPerformanceContext } from "@/lib/appraisals/moduleIntegrations";
import { swalConfirm } from "@/utils/confirmDialog";

type RatingDraft = { rating: string; comment: string };
type Assessment = {
  id: number;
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
    rating: number;
    weight_snapshot: number;
    rating_label_snapshot: string;
    comment: string | null;
  }>;
};
type Kpi = {
  id: number;
  name: string;
  description: string | null;
  evaluation_criteria: string | null;
  weight: number;
  is_required: boolean;
};
type Appraisal = {
  id: number;
  employee_name_snapshot: string;
  employee_position_snapshot: string | null;
  status: string;
  returned_to: "EMPLOYEE" | "MANAGER" | null;
  performanceContext: AppraisalPerformanceContext;
  cycle: {
    name: string;
    cycle_type: string;
    review_start: string;
    review_end: string;
    manager_review_deadline: string | null;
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
      bands: Array<{ rating_value: number; label: string; description: string | null }>;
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

function messageFrom(data: { error?: string; message?: string }) {
  return data.error || data.message || "The appraisal request failed.";
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "Not set";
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
  onChange: (value: string) => void;
  disabled: boolean;
  placeholder: string;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {label}
      <textarea
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-100"
      />
    </label>
  );
}

export default function ManagerAppraisalsClient() {
  const router = useRouter();
  const [appraisals, setAppraisals] = useState<Appraisal[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [ratings, setRatings] = useState<Record<number, RatingDraft>>({});
  const [overallComment, setOverallComment] = useState("");
  const [strengths, setStrengths] = useState("");
  const [improvementAreas, setImprovementAreas] = useState("");
  const [developmentRecommendations, setDevelopmentRecommendations] = useState("");
  const [promotionRecommendation, setPromotionRecommendation] = useState("");
  const [salaryIncrementRecommendation, setSalaryIncrementRecommendation] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const applyAppraisal = useCallback((appraisal: Appraisal) => {
    setActiveId(appraisal.id);
    const managerAssessment = appraisal.assessments.find(
      (assessment) => assessment.assessment_type === "MANAGER"
    );
    setRatings(
      Object.fromEntries(
        (managerAssessment?.ratings || []).map((rating) => [
          rating.kpi_id,
          { rating: String(rating.rating), comment: rating.comment || "" },
        ])
      )
    );
    setOverallComment(managerAssessment?.overall_comment || "");
    setStrengths(managerAssessment?.strengths || "");
    setImprovementAreas(managerAssessment?.improvement_areas || "");
    setDevelopmentRecommendations(managerAssessment?.development_recommendations || "");
    setPromotionRecommendation(managerAssessment?.promotion_recommendation || "");
    setSalaryIncrementRecommendation(
      managerAssessment?.salary_increment_recommendation || ""
    );
  }, []);

  const loadAppraisals = useCallback(async () => {
    try {
      const response = await fetch("/api/appraisals/manager", {
        credentials: "include",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      const records: Appraisal[] = result.data;
      setAppraisals(records);
      if (records.length) {
        const selected =
          records.find((item) => item.id === activeId) ||
          records.find(
            (item) =>
              item.status === "MANAGER_ASSESSMENT" ||
              (item.status === "RETURNED" && item.returned_to === "MANAGER")
          ) ||
          records[0];
        applyAppraisal(selected);
      } else {
        setActiveId(null);
      }
    } catch (error) {
      console.error("Failed to load manager appraisals:", error);
      toast.error(error instanceof Error ? error.message : "Unable to load assigned appraisals.");
    } finally {
      setLoading(false);
    }
  }, [activeId, applyAppraisal, router]);

  useEffect(() => {
    void Promise.resolve().then(loadAppraisals);
  }, [loadAppraisals]);

  const appraisal = appraisals.find((item) => item.id === activeId) || null;
  const selfAssessment = appraisal?.assessments.find(
    (assessment) => assessment.assessment_type === "SELF"
  );
  const managerAssessment = appraisal?.assessments.find(
    (assessment) => assessment.assessment_type === "MANAGER"
  );
  const editable = Boolean(
    appraisal &&
      ((appraisal.status === "MANAGER_ASSESSMENT" &&
        managerAssessment?.status !== "SUBMITTED") ||
        (appraisal.status === "RETURNED" &&
          appraisal.returned_to === "MANAGER"))
  );
  const deadlinePassed = Boolean(
    appraisal?.cycle.manager_review_deadline &&
      new Date(
        `${appraisal.cycle.manager_review_deadline.slice(0, 10)}T23:59:59`
      ) < new Date()
  );
  const allKpis = appraisal?.template.sections.flatMap((section) => section.kpis) || [];
  const managerScore = allKpis.reduce(
    (total, kpi) =>
      total + Number(ratings[kpi.id]?.rating || 0) * kpi.weight / 100,
    0
  );
  const selfScore = selfAssessment?.overall_rating;
  const latestReturn = appraisal?.approvals.find(
    (approval) =>
      approval.decision === "RETURNED" && approval.returned_to === "MANAGER"
  );

  const updateRating = (kpiId: number, update: Partial<RatingDraft>) => {
    setRatings((current) => ({
      ...current,
      [kpiId]: {
        rating: current[kpiId]?.rating || "",
        comment: current[kpiId]?.comment || "",
        ...update,
      },
    }));
  };

  const saveEvaluation = async (submit: boolean) => {
    if (!appraisal || !editable) {
      toast.error("This manager evaluation is read-only.");
      return;
    }
    if (deadlinePassed) {
      toast.error("The manager-review deadline has passed.");
      return;
    }
    if (submit) {
      if (!overallComment.trim()) {
        toast.error("Add overall manager feedback before submitting.");
        return;
      }
      const missing = allKpis.find(
        (kpi) =>
          kpi.is_required &&
          (!ratings[kpi.id]?.rating || !ratings[kpi.id]?.comment.trim())
      );
      if (missing) {
        toast.error(`Add a rating and comment for required KPI: ${missing.name}.`);
        return;
      }
      const confirmed = await swalConfirm(
        "Submit this manager evaluation for approval? It will become read-only"
      );

      if (!confirmed) return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/appraisals/manager", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appraisalId: appraisal.id,
          ratings: Object.entries(ratings)
            .filter(([, value]) => value.rating !== "")
            .map(([kpiId, value]) => ({
              kpiId: Number(kpiId),
              rating: Number(value.rating),
              comment: value.comment,
            })),
          overallComment,
          strengths,
          improvementAreas,
          developmentRecommendations,
          promotionRecommendation,
          salaryIncrementRecommendation,
          submit,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(messageFrom(result));
      toast.success(submit ? "Manager evaluation submitted for approval." : "Draft saved.");
      await loadAppraisals();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save the manager evaluation.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <main className="p-8 text-center text-sm text-slate-500">Loading assigned appraisals...</main>;
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Performance</p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">Manager Evaluations</h1>
            <p className="mt-1 text-sm text-slate-600">Review your assigned employees and submit evaluations for approval.</p>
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
            <p className="mt-1 text-sm text-slate-600">Appraisals assigned to you as manager will appear here.</p>
          </section>
        ) : (
          <>
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <label className="block text-sm font-medium text-slate-700">
                Assigned employee
                <select
                  value={appraisal?.id || ""}
                  onChange={(event) => {
                    const selected = appraisals.find(
                      (item) => item.id === Number(event.target.value)
                    );
                    if (selected) applyAppraisal(selected);
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {appraisals.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.employee_name_snapshot} · {item.cycle.name} · {item.status.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            {appraisal && (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">{appraisal.cycle.cycle_type.replaceAll("_", " ")}</p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">{appraisal.employee_name_snapshot}</h2>
                      <p className="mt-1 text-sm text-slate-600">{appraisal.employee_position_snapshot || "Position not specified"} · {appraisal.cycle.name}</p>
                      <p className="mt-1 text-xs text-slate-500">{formatDate(appraisal.cycle.review_start)} – {formatDate(appraisal.cycle.review_end)}</p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{appraisal.status.replaceAll("_", " ")}</span>
                      <p className={`mt-2 text-xs ${deadlinePassed ? "text-rose-700" : "text-slate-500"}`}>
                        Manager-review deadline: {formatDate(appraisal.cycle.manager_review_deadline)}{deadlinePassed ? " · passed" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                    <div><p className="text-xs text-slate-500">Template</p><p className="text-sm font-medium text-slate-800">{appraisal.template.name} · v{appraisal.template.version}</p></div>
                    <div><p className="text-xs text-slate-500">Employee self-score</p><p className="text-sm font-medium text-slate-800">{selfScore === null || selfScore === undefined ? "Not submitted" : Number(selfScore).toFixed(2)}</p></div>
                    <div><p className="text-xs text-slate-500">Manager weighted score</p><p className="text-sm font-medium text-indigo-700">{editable || managerAssessment?.overall_rating == null ? managerScore.toFixed(2) : Number(managerAssessment.overall_rating).toFixed(2)}</p></div>
                  </div>
                </section>

                {appraisal.status === "RETURNED" &&
                  appraisal.returned_to === "MANAGER" && (
                  <section className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <h3 className="text-sm font-semibold text-amber-900">Changes requested</h3>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-amber-800">{latestReturn?.comment || "Please review and update this evaluation."}</p>
                  </section>
                )}

                <PerformanceContextSections context={appraisal.performanceContext} />

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="font-semibold text-slate-900">Employee self-assessment</h3>
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    <ReadOnlyText label="Achievements" value={selfAssessment?.achievements} />
                    <ReadOnlyText label="Completed goals" value={selfAssessment?.completed_goals} />
                    <div className="md:col-span-2"><ReadOnlyText label="Employee comments" value={selfAssessment?.overall_comment} /></div>
                  </div>
                </section>

                <section className="space-y-5">
                  {appraisal.template.sections.map((section) => (
                    <div key={section.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                      <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
                        <h3 className="font-semibold text-slate-900">{section.name}</h3>
                        {section.description && <p className="mt-1 text-sm text-slate-600">{section.description}</p>}
                      </div>
                      <div className="divide-y divide-slate-100">
                        {section.kpis.map((kpi) => {
                          const selfRating = selfAssessment?.ratings.find((rating) => rating.kpi_id === kpi.id);
                          return (
                            <article key={kpi.id} className="space-y-3 p-5">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                  <h4 className="font-medium text-slate-900">{kpi.name}{kpi.is_required && <span className="ml-1 text-rose-600" aria-label="mandatory">*</span>}</h4>
                                  <p className="mt-0.5 text-xs text-slate-500">{kpi.weight}% weight · {kpi.is_required ? "Mandatory rating and comment" : "Optional"}</p>
                                </div>
                                <div className="grid w-full max-w-xl gap-3 sm:grid-cols-2">
                                  <div className="rounded-md bg-blue-50 p-3">
                                    <p className="text-xs font-semibold text-blue-900">Employee self-rating</p>
                                    <p className="mt-1 text-sm text-blue-800">{selfRating ? `${selfRating.rating} · ${selfRating.rating_label_snapshot}` : "Not rated"}</p>
                                    {selfRating?.comment && <p className="mt-1 whitespace-pre-wrap text-xs text-blue-800">{selfRating.comment}</p>}
                                  </div>
                                  <label className="text-xs font-medium text-slate-700">Manager rating
                                    <select disabled={!editable || deadlinePassed} value={ratings[kpi.id]?.rating || ""} onChange={(event) => updateRating(kpi.id, { rating: event.target.value })} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100">
                                      <option value="">Select rating</option>
                                      {appraisal.template.ratingScale.bands.map((band) => <option key={band.rating_value} value={band.rating_value}>{band.rating_value} – {band.label}</option>)}
                                    </select>
                                  </label>
                                </div>
                              </div>
                              {kpi.description && <p className="text-sm text-slate-600">{kpi.description}</p>}
                              {kpi.evaluation_criteria && <div className="rounded-md bg-indigo-50 p-3"><p className="text-xs font-semibold text-indigo-900">Evaluation criteria</p><p className="mt-1 whitespace-pre-wrap text-sm text-indigo-800">{kpi.evaluation_criteria}</p></div>}
                              <label className="block text-xs font-medium text-slate-700">Manager comment{kpi.is_required ? " (required)" : ""}
                                <textarea disabled={!editable || deadlinePassed} value={ratings[kpi.id]?.comment || ""} onChange={(event) => updateRating(kpi.id, { comment: event.target.value })} rows={2} className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-100" placeholder="Explain the rating with examples and feedback." />
                              </label>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div><h3 className="font-semibold text-slate-900">Manager feedback and recommendations</h3><p className="mt-1 text-xs text-slate-500">Recommendations are advisory; they do not automatically change promotion or payroll records.</p></div>
                    <div className="rounded-lg bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800">Weighted score: {managerScore.toFixed(2)}</div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <TextArea label="Strengths" value={strengths} onChange={setStrengths} disabled={!editable || deadlinePassed} placeholder="Summarize demonstrated strengths." />
                    <TextArea label="Improvement areas" value={improvementAreas} onChange={setImprovementAreas} disabled={!editable || deadlinePassed} placeholder="Describe areas for growth with constructive detail." />
                    <TextArea label="Training and development recommendations" value={developmentRecommendations} onChange={setDevelopmentRecommendations} disabled={!editable || deadlinePassed} placeholder="Recommend relevant training, mentoring, or development plans." />
                    <TextArea label="Promotion recommendation (advisory)" value={promotionRecommendation} onChange={setPromotionRecommendation} disabled={!editable || deadlinePassed} placeholder="Record a recommendation and rationale, or leave blank." />
                    <TextArea label="Salary increment recommendation (advisory)" value={salaryIncrementRecommendation} onChange={setSalaryIncrementRecommendation} disabled={!editable || deadlinePassed} placeholder="Record a proposed adjustment and rationale, or leave blank." />
                    <TextArea label="Overall manager feedback (required)" value={overallComment} onChange={setOverallComment} disabled={!editable || deadlinePassed} placeholder="Provide a summary for the approval stage." />
                  </div>
                  {managerAssessment?.submitted_at && <p className="mt-4 text-xs text-slate-500">Submitted {formatDate(managerAssessment.submitted_at)} by {managerAssessment.reviewer.name}.</p>}
                </section>

                {editable && (
                  <div className="sticky bottom-0 flex flex-wrap justify-end gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
                    <button type="button" onClick={() => void saveEvaluation(false)} disabled={saving || deadlinePassed} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">{saving ? "Saving..." : "Save draft"}</button>
                    <button type="button" onClick={() => void saveEvaluation(true)} disabled={saving || deadlinePassed} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><CheckCircle2 size={16} /> Submit for approval</button>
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

function ReadOnlyText({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{value || "Not provided"}</p>
    </div>
  );
}
