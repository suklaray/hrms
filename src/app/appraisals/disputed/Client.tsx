

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, AlertTriangle } from "lucide-react";
import { toast } from "react-toastify";
import { useRouter } from "@/lib/compatRouter";

type DisputedAppraisal = {
  id: number;
  company_id: number | string;
  employee_id: string;
  employee_name_snapshot: string;
  employee_position_snapshot: string | null;
  status: string;
  final_rating: number | null;
  acknowledgment_status: "DISPUTED";
  acknowledgment_sent_at: string | null;
  acknowledged_at: string | null;
  acknowledgment_comment: string | null;
  cycle: {
    name: string;
    cycle_type: string;
    review_start: string;
    review_end: string;
  };
};

function formatDate(value: string | null) {
  if (!value) return "Not available";

  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function DisputedAppraisalsClient() {
  const router = useRouter();

  const [records, setRecords] = useState<DisputedAppraisal[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadRecords = useCallback(async () => {
    try {
      const res = await fetch("/api/appraisals/disputed", {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
        },
      });

      if (res.status === 401) {
        router.replace("/login");
        return;
      }

      const result = await res.json();

      if (res.status === 403) {
        throw new Error(
          result.error ||
            "You do not have permission to view disputed appraisals."
        );
      }

      if (!res.ok || !result.success) {
        throw new Error(
          result.error || "Unable to load disputed appraisals."
        );
      }

      setRecords(result.data || []);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to load disputed appraisals."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return records;

    return records.filter((record) =>
      [
        record.employee_name_snapshot,
        record.employee_id,
        record.employee_position_snapshot || "",
        record.cycle.name,
        String(record.id),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [records, search]);

  const refresh = () => {
    setRefreshing(true);
    void loadRecords();
  };

  if (loading) {
    return (
      <main className="p-8 text-center text-sm text-slate-500">
        Loading disputed appraisals...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-red-600">
              Performance Management
            </p>

            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              Disputed Appraisals
            </h1>

            <p className="mt-1 text-sm text-slate-600">
              Review employee disagreements with finalized appraisal outcomes.
            </p>
          </div>

          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={refreshing ? "animate-spin" : ""}
            />
            Refresh
          </button>
        </header>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Total disputed appraisals
            </p>
            <p className="mt-2 text-3xl font-bold text-red-600">
              {records.length}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-500">
              Currently displayed
            </p>
            <p className="mt-2 text-3xl font-bold text-slate-900">
              {filteredRecords.length}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="relative">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee, employee ID, cycle or appraisal ID..."
              className="w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        </section>

        {filteredRecords.length === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white p-12 text-center">
            <AlertTriangle
              size={32}
              className="mx-auto text-slate-400"
            />

            <h2 className="mt-3 font-semibold text-slate-900">
              {records.length === 0
                ? "No disputed appraisals"
                : "No matching records"}
            </h2>

            <p className="mt-1 text-sm text-slate-500">
              {records.length === 0
                ? "There are currently no employee-disputed appraisals."
                : "Try another employee name, ID or appraisal cycle."}
            </p>
          </section>
        ) : (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">Employee</th>
                    <th className="px-5 py-4">Appraisal cycle</th>
                    <th className="px-5 py-4">Final rating</th>
                    <th className="px-5 py-4">Disputed on</th>
                    <th className="px-5 py-4">Status</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredRecords.map((record) => (
                    <tr
                      key={record.id}
                      className="align-top hover:bg-slate-50"
                    >
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">
                          {record.employee_name_snapshot}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {record.employee_id}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {record.employee_position_snapshot ||
                            "Position not specified"}
                        </p>

                        <p className="mt-1 text-xs text-slate-400">
                          Appraisal #{record.id}
                        </p>
                      </td>

                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-800">
                          {record.cycle.name}
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                          {record.cycle.cycle_type.replaceAll("_", " ")}
                        </p>
                      </td>

                      <td className="px-5 py-4 font-semibold text-slate-800">
                        {record.final_rating == null
                          ? "Not available"
                          : Number(record.final_rating).toFixed(2)}
                      </td>

                      <td className="px-5 py-4 text-slate-600">
                        {formatDate(record.acknowledged_at)}
                      </td>

                      <td className="px-5 py-4">
                        <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
                          DISPUTED
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {filteredRecords.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Employee dispute comments
            </h2>

            {filteredRecords.map((record) => (
              <article
                key={record.id}
                className="rounded-xl border border-red-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      {record.employee_name_snapshot}
                    </h3>

                    <p className="mt-1 text-xs text-slate-500">
                      {record.employee_id} · {record.cycle.name}
                    </p>
                  </div>

                  <span className="text-xs text-slate-500">
                    Disputed on {formatDate(record.acknowledged_at)}
                  </span>
                </div>

                <div className="mt-4 rounded-lg bg-red-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-red-700">
                    Employee's reason for dispute
                  </p>

                  <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                    {record.acknowledgment_comment?.trim() ||
                      "No dispute comment was provided."}
                  </p>
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
}
