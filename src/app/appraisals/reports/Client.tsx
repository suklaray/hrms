"use client";

import { FormEvent, useState } from "react";

type ReportRow = {
  appraisalId: number;
  cycleId: number;
  cycle: string;
  employeeId: string;
  employee: string;
  department: string | null;
  designation: string | null;
  manager: string | null;
  managerId: string | null;
  status: string;
  finalRating: number | null;
  outcome: string | null;
  compensationRecommendation?: number | null;
  salaryIncrementRecommendation?: string | null;
  payrollImplementationStatus?: string;
  promotionRecommendation?: string | null;
  acknowledgmentStatus: string;
  finalizedAt: string | null;
};

const fields = [
  ["cycleId", "Cycle ID"],
  ["departmentId", "Department ID"],
  ["designation", "Designation"],
  ["employee", "Employee name or ID"],
  ["manager", "Manager employee ID"],
  ["status", "Status"],
  ["finalRating", "Final rating (1–5)"],
] as const;

export default function AppraisalReportsClient() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function queryString(exportCsv = false) {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value.trim()) params.set(key, value.trim());
    });
    if (exportCsv) params.set("format", "csv");
    return params.toString();
  }

  async function loadReports(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/appraisals/reports?${queryString()}`, {
        credentials: "include",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to load reports.");
      setReports(result.reports);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Appraisal reports</h1>
          <p className="mt-1 text-sm text-slate-600">Filter appraisal outcomes and export authorized report fields.</p>
        </div>
        <a
          href={`/api/appraisals/reports?${queryString(true)}`}
          className="rounded-lg border bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50"
        >
          Export CSV
        </a>
      </header>

      <form onSubmit={loadReports} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        {fields.map(([name, label]) => (
          <label key={name} className="text-sm font-medium text-slate-700">
            {label}
            {name === "status" ? (
              <select
                value={filters[name] ?? ""}
                onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
                className="mt-1 block w-full rounded-lg border px-3 py-2 font-normal"
              >
                <option value="">All statuses</option>
                {["SELF_ASSESSMENT", "MANAGER_ASSESSMENT", "PENDING_APPROVAL", "RETURNED", "REJECTED", "FINALIZED", "CANCELLED"].map((status) => <option key={status}>{status}</option>)}
              </select>
            ) : (
              <input
                type={name === "cycleId" || name === "departmentId" || name === "finalRating" ? "number" : "text"}
                min={name === "finalRating" ? 1 : name === "cycleId" || name === "departmentId" ? 1 : undefined}
                max={name === "finalRating" ? 5 : undefined}
                step={name === "finalRating" ? "0.01" : "1"}
                value={filters[name] ?? ""}
                onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
                className="mt-1 block w-full rounded-lg border px-3 py-2 font-normal"
              />
            )}
          </label>
        ))}
        <div className="flex items-end">
          <button disabled={loading} className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {loading ? "Loading..." : "Apply filters"}
          </button>
        </div>
      </form>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-3">Cycle</th>
              <th className="px-3 py-3">Employee</th>
              <th className="px-3 py-3">Department</th>
              <th className="px-3 py-3">Designation</th>
              <th className="px-3 py-3">Manager</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Final rating</th>
              <th className="px-3 py-3">Outcome</th>
              {reports.some((row) => "compensationRecommendation" in row) && <th className="px-3 py-3">Compensation</th>}
              {reports.some((row) => "promotionRecommendation" in row) && <th className="px-3 py-3">Promotion</th>}
            </tr>
          </thead>
          <tbody>
            {reports.map((row) => (
              <tr className="border-t" key={row.appraisalId}>
                <td className="px-3 py-3">{row.cycle}<span className="block text-xs text-slate-500">#{row.cycleId}</span></td>
                <td className="px-3 py-3">{row.employee}<span className="block text-xs text-slate-500">{row.employeeId}</span></td>
                <td className="px-3 py-3">{row.department ?? "—"}</td>
                <td className="px-3 py-3">{row.designation ?? "—"}</td>
                <td className="px-3 py-3">{row.manager ?? row.managerId ?? "—"}</td>
                <td className="px-3 py-3">{row.status.replaceAll("_", " ")}</td>
                <td className="px-3 py-3">{row.finalRating ?? "—"}</td>
                <td className="px-3 py-3">{row.outcome?.replaceAll("_", " ") ?? "—"}</td>
                {"compensationRecommendation" in row && <td className="px-3 py-3">{row.compensationRecommendation ?? row.salaryIncrementRecommendation ?? "—"}<span className="block text-xs text-slate-500">{row.payrollImplementationStatus ?? ""}</span></td>}
                {"promotionRecommendation" in row && <td className="px-3 py-3">{row.promotionRecommendation || "—"}</td>}
              </tr>
            ))}
            {!reports.length && !loading && <tr><td className="px-3 py-5 text-slate-500" colSpan={10}>Apply filters to view appraisal reports.</td></tr>}
          </tbody>
        </table>
      </section>
      <p className="text-xs text-slate-500">The report is capped at 5,000 records. Use filters to narrow larger results.</p>
    </main>
  );
}
