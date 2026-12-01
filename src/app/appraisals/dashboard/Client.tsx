"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type DashboardPayload = {
  scope: "company" | "manager" | "employee";
  counts: Record<string, number | null>;
  management: {
    departmentStats: Array<{
      department: string;
      appraisals: number;
      finalized: number;
      averageFinalRating: number | null;
    }>;
    ratingDistribution: Record<string, number>;
  } | null;
  appraisals: Array<{
    id: number;
    employeeId: string;
    employeeName: string;
    designation: string | null;
    department: string | null;
    status: string;
    cycle: { name: string; self_assessment_deadline: string | null };
    finalRating: number | null;
    outcome: string | null;
    currentApprovalStage: string | null;
    acknowledgmentStatus: string;
    compensationRecommendation?: number | null;
    payrollImplementationStatus?: string;
    promotionRecommended?: boolean;
  }>;
};

const countLabels: Record<string, string> = {
  totalCycles: "Appraisal cycles",
  activeCycles: "Active cycles",
  totalAppraisals: "Assigned appraisals",
  pendingSelfAssessment: "Pending self-assessments",
  pendingManagerEvaluation: "Pending manager evaluations",
  submittedManagerEvaluations: "Submitted manager evaluations",
  pendingApprovals: "Pending approvals",
  completedAppraisals: "Completed appraisals",
  pendingAcknowledgment: "Pending acknowledgment",
  incrementRecommendations: "Increment recommendations",
  promotionRecommendations: "Promotion recommendations",
};

function displayDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "Not set";
}

export default function AppraisalDashboardClient() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/appraisals/dashboard", { credentials: "include" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load dashboard.");
        if (active) setData(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load dashboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <main className="p-6 text-slate-600">Loading appraisal dashboard...</main>;
  if (error) return <main className="p-6 text-red-700">{error}</main>;
  if (!data) return <main className="p-6 text-slate-600">No appraisal data available.</main>;

  const visibleCounts = Object.entries(data.counts).filter(([, value]) => value !== null);
  const title =
    data.scope === "employee"
      ? "My Appraisal Dashboard"
      : data.scope === "manager"
        ? "Manager Appraisal Dashboard"
        : "Appraisal Dashboard";

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">
            Appraisal progress and actions available to your account.
          </p>
        </div>
        <div className="flex gap-2">
          {data.scope === "company" && (
            <Link className="rounded-lg border px-4 py-2 text-sm font-medium hover:bg-slate-50" href="/appraisals/reports">
              Reports
            </Link>
          )}
          {data.scope === "manager" && (
            <Link className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700" href="/appraisals/manager">
              Review appraisals
            </Link>
          )}
          {data.scope === "employee" && (
            <Link className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700" href="/employee/appraisals/self">
              Open self-assessment
            </Link>
          )}
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visibleCounts.map(([key, value]) => (
          <article key={key} className="rounded-xl border bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-600">{countLabels[key] ?? key}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
          </article>
        ))}
      </section>

      {data.management && (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="overflow-hidden rounded-xl border bg-white">
            <h2 className="border-b px-4 py-3 font-semibold">Department performance</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr><th className="px-4 py-3">Department</th><th className="px-4 py-3">Appraisals</th><th className="px-4 py-3">Completed</th><th className="px-4 py-3">Average rating</th></tr>
                </thead>
                <tbody>
                  {data.management.departmentStats.map((row) => (
                    <tr className="border-t" key={row.department}>
                      <td className="px-4 py-3">{row.department}</td>
                      <td className="px-4 py-3">{row.appraisals}</td>
                      <td className="px-4 py-3">{row.finalized}</td>
                      <td className="px-4 py-3">{row.averageFinalRating ?? "—"}</td>
                    </tr>
                  ))}
                  {!data.management.departmentStats.length && <tr><td className="px-4 py-4 text-slate-500" colSpan={4}>No appraisal data yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <div className="rounded-xl border bg-white p-4">
            <h2 className="font-semibold">Final rating distribution</h2>
            <div className="mt-3 space-y-2">
              {Object.entries(data.management.ratingDistribution).sort(([a], [b]) => Number(a) - Number(b)).map(([rating, total]) => (
                <div key={rating} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span>{rating}</span><span className="font-semibold">{total}</span>
                </div>
              ))}
              {!Object.keys(data.management.ratingDistribution).length && <p className="text-sm text-slate-500">No finalized ratings yet.</p>}
            </div>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border bg-white">
        <h2 className="border-b px-4 py-3 font-semibold">
          {data.scope === "employee" ? "Appraisal history" : data.scope === "manager" ? "Assigned employees" : "Recent appraisals"}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                {data.scope !== "employee" && <th className="px-4 py-3">Employee</th>}
                <th className="px-4 py-3">Cycle</th>
                <th className="px-4 py-3">Status</th>
                {data.scope !== "employee" && <th className="px-4 py-3">Department / designation</th>}
                <th className="px-4 py-3">Final rating</th>
                {data.scope === "employee" && <th className="px-4 py-3">Deadline</th>}
                {data.scope === "employee" && <th className="px-4 py-3">Acknowledgment</th>}
              </tr>
            </thead>
            <tbody>
              {data.appraisals.map((appraisal) => (
                <tr className="border-t" key={appraisal.id}>
                  {data.scope !== "employee" && <td className="px-4 py-3">{appraisal.employeeName}<span className="block text-xs text-slate-500">{appraisal.employeeId}</span></td>}
                  <td className="px-4 py-3">{appraisal.cycle.name}</td>
                  <td className="px-4 py-3">{appraisal.status.replaceAll("_", " ")}</td>
                  {data.scope !== "employee" && <td className="px-4 py-3">{appraisal.department ?? appraisal.designation ?? "—"}</td>}
                  <td className="px-4 py-3">{appraisal.finalRating ?? "—"}</td>
                  {data.scope === "employee" && <td className="px-4 py-3">{displayDate(appraisal.cycle.self_assessment_deadline)}</td>}
                  {data.scope === "employee" && <td className="px-4 py-3">{appraisal.acknowledgmentStatus.replaceAll("_", " ")}</td>}
                </tr>
              ))}
              {!data.appraisals.length && <tr><td className="px-4 py-5 text-slate-500" colSpan={data.scope === "employee" ? 4 : 5}>No appraisals have been assigned yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
