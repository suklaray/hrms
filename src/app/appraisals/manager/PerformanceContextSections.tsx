"use client";

import type { AppraisalPerformanceContext } from "@/lib/appraisals/moduleIntegrations";

function Metric({
  label,
  value,
}: {
  label: string;
  value: number | string | null;
}) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900">
        {value === null ? "Not available" : value}
      </p>
    </div>
  );
}

function displayDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
  });
}

export default function PerformanceContextSections({
  context,
}: {
  context: AppraisalPerformanceContext;
}) {
  return (
    <div className="grid gap-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="font-semibold text-slate-900">Attendance</h3>
          <p className="mt-1 text-xs text-slate-500">
            Attendance context for the appraisal period, using existing HRMS attendance rules.
          </p>
        </div>
        {!context.attendance.available ? (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            {context.attendance.unavailableReason}
          </p>
        ) : (
          <>
          {
            console.log("Attendance context:", context.leave
              
            )
          }
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Elapsed working days" value={context.attendance.totalWorkingDays} />
              <Metric label="Days marked present" value={context.attendance.presentDays} />
              <Metric label="Payroll-rule absent days" value={context.attendance.absentDays} />
              <Metric label="Approved regularizations" value={context.attendance.approvedRegularizations} />
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {context.attendance.measuredThrough
                ? `Counts are measured through ${context.attendance.measuredThrough}. `
                : ""}
              The current attendance records do not define late/early thresholds or an individual appraisal-period percentage. This information is supporting context only and does not change appraisal ratings.
            </p>
            {context.attendance.unavailableReason && (
              <p className="mt-2 text-xs text-amber-700">{context.attendance.unavailableReason}</p>
            )}
          </>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="font-semibold text-slate-900">Leave</h3>
          <p className="mt-1 text-xs text-slate-500">
            Approved, pending, and rejected leave requests remain separate from performance scoring.
          </p>
        </div>
        {!context.leave.available ? (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            {context.leave.unavailableReason}
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Approved requests" value={context.leave.approvedCount} />
              <Metric label="Pending requests" value={context.leave.pendingCount} />
              <Metric label="Rejected requests" value={context.leave.rejectedCount} />
              <Metric label="Approved unpaid leave" value={context.leave.unpaidApprovedCount} />
            </div>
            {context.leave.requests.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Leave type</th>
                      <th className="py-2 pr-3 font-medium">Dates</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium">Pay treatment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {context.leave.requests.map((request, index) => (
                      <tr key={`${request.type}-${request.fromDate}-${index}`} className="border-b border-slate-100 last:border-0">
                        <td className="py-2.5 pr-3">{request.type}</td>
                        <td className="py-2.5 pr-3">{displayDate(request.fromDate)} – {displayDate(request.toDate)}</td>
                        <td className="py-2.5 pr-3">{request.status}</td>
                        <td className="py-2.5">{request.unpaid === null ? "Not specified" : request.unpaid ? "Unpaid" : "Paid"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500">No visible leave requests overlap this appraisal period.</p>
            )}
            {context.leave.balances.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h4 className="text-sm font-medium text-slate-800">Current leave balance snapshot</h4>
                <div className="mt-2 flex flex-wrap gap-2">
                  {context.leave.balances.map((balance, index) => (
                    <span key={`${balance.type}-${index}`} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700">
                      {balance.type}: {balance.remaining ?? "—"} remaining
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h3 className="font-semibold text-slate-900">Task performance</h3>
          <p className="mt-1 text-xs text-slate-500">
            Tasks assigned during this period; statuses reflect the current task records.
          </p>
        </div>
        {!context.tasks.available ? (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            {context.tasks.unavailableReason}
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Metric label="Assigned tasks" value={context.tasks.totalAssigned} />
              <Metric label="Completed" value={context.tasks.completed} />
              <Metric label="Pending" value={context.tasks.pending} />
              <Metric label="In progress" value={context.tasks.inProgress} />
              <Metric label="Currently overdue" value={context.tasks.overdueNow} />
            </div>
            {context.tasks.records.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Task</th>
                      <th className="py-2 pr-3 font-medium">Priority</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium">Deadline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {context.tasks.records.map((task, index) => (
                      <tr key={`${task.title}-${task.deadline}-${index}`} className="border-b border-slate-100 last:border-0">
                        <td className="py-2.5 pr-3">{task.title}</td>
                        <td className="py-2.5 pr-3">{task.priority}</td>
                        <td className="py-2.5 pr-3">{task.status}</td>
                        <td className="py-2.5">{displayDate(task.deadline)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500">No tasks assigned during this appraisal period.</p>
            )}
            <p className="mt-3 text-xs text-slate-500">
              The task module does not retain completion timestamps, reopen history, or quality-review feedback, so those metrics are not inferred.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
