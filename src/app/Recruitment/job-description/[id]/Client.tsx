"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import SideBar from "@/Components/SideBar";
import { ChevronDown, Clock, AlertCircle } from "lucide-react";
import MultiSelect from "@/Components/MultiSelect";

interface HRUser {
  empid: string;
  name: string;
  role?: string;
  isActive?: "ACTIVE" | "INACTIVE" ;
  rbacRole?: { name?: string | null } | null;
}
interface Department {
  id: number | string;
  name: string;
}

interface JobDescription {
  id?: number;
  title: string;
  department: string;
  employment_type: string;
  work_mode: string;
  location: string;
  openings: number | string;
  experience: string;
  education: string;
  required_skills: string[];
  preferred_skills: string[];
  responsibilities: string;
  summary: string;
  salary_min?: string;
  salary_max?: string;
  benefits?: string;
  deadline: string;
  hiring_manager?: string;
  hiring_manager_id?: string | null;
  interview_process?: string;
  keywords?: string;
  status: string;
  approval_status?: string;
  approval_comment?: string | null;
  created_at: string;
  updated_at: string;
}

function Label({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-semibold text-gray-700 mb-1.5">
      {children}
      {required && <span className="text-red-500 ml-0.5">*</span>}
    </label>
  );
}

function Input(
  props: React.InputHTMLAttributes<HTMLInputElement>
) {
  return (
    <input
      {...props}
      className="w-full px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-transparent placeholder-gray-400 text-gray-800"
    />
  );
}

function Select({
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        {...props}
        className="w-full appearance-none px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-transparent text-gray-700 cursor-pointer pr-9"
      >
        {children}
      </select>

      <ChevronDown className="absolute right-3 top-3 w-4 h-4 text-gray-400 pointer-events-none" />
    </div>
  );
}

function Textarea({
  rows = 4,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      {...props}
      className="w-full px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-transparent placeholder-gray-400 text-gray-800 resize-none"
    />
  );
}

function SectionCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 mb-5">
      <div className="mb-5 pb-4 border-b border-gray-100">
        <h2 className="text-base font-bold text-gray-800">{title}</h2>

        {subtitle && (
          <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>
        )}
      </div>

      {children}
    </div>
  );
}

export default function EditJobDescriptionClient({
  canPublish,
}: {
  canPublish: boolean;
}) {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;

  const [form, setForm] = useState<JobDescription | null>(null);
  const [fetching, setFetching] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pendingAudit, setPendingAudit] = useState<{ uid: string } | null>(null);
  const [hrUsers, setHrUsers] = useState<HRUser[]>([]);
  const [userRole, setUserRole] = useState("");
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  
  useEffect(() => {
    document.title = "Edit Job Description - HRMS";

    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((data) =>
        setUserRole(data.user?.role?.toLowerCase() || "")
      );

    if (!id || !/^\d+$/.test(id)) return;

    fetch(`/api/recruitment/job-description/${id}`)
      .then((response) => response.json())
      .then((data: JobDescription) => {
        setForm({
          ...data,
          hiring_manager_id: data.hiring_manager_id || "",
          deadline: data.deadline
            ? new Date(data.deadline).toISOString().split("T")[0]
            : "",
        });

        setFetching(false);
      })
      .catch(() => {
        setError("Failed to load job description.");
        setFetching(false);
      });

    fetch("/api/hr/users")
      .then((response) => response.json())
      .then((data) => {
        const users: HRUser[] = Array.isArray(data?.users)
          ? data.users
          : [];

        setHrUsers(
          users.filter(
            (user) =>
              (user.role?.toLowerCase() === "hr" ||
              /\bhr\b/i.test(user.rbacRole?.name || "")) &&
              user.isActive === "ACTIVE"
          )
        );
      });

    fetch("/api/settings/departments")
      .then(async (res) => {
        const data = await res.json();
        setDepartments(
          Array.isArray(data)
            ? data
            : Array.isArray(data.departments)
            ? data.departments
            : []
        );
      })
      .catch((err) => console.error("Department fetch failed:", err));

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
     
  }, [id]);

  const set =
    (field: keyof JobDescription) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >
    ) => {
      setForm((current) =>
        current
          ? {
              ...current,
              [field]: event.target.value,
            }
          : current
      );

      setSaved(false);
    };

  const handleUpdate = async (event?: React.FormEvent<HTMLFormElement>, auditUid?: string) => {
    event?.preventDefault();
    if (!form) return;

    setError("");
    setSaved(false);
    setLoading(true);

    try {
      const response = await fetch(`/api/recruitment/job-description/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          hiring_manager_id: form.hiring_manager_id,
          ...(auditUid ? { auditUid } : {}),
        }),
      });

      const data = await response.json();

      if (response.status === 202 && data.requiresApproval) {
        setPendingAudit({ uid: data.auditUid });
        //setForm((current) => current ? { ...current, approval_status: "PENDING" } : current);
        // Persist so the JD list can show "Pending Publish" badge
        try {
          const stored = JSON.parse(localStorage.getItem("pendingUpdateAudits") || "[]");
          stored.push({ auditUid: data.auditUid, jobId: id, form, ts: Date.now() });
          localStorage.setItem("pendingUpdateAudits", JSON.stringify(stored));
        } catch {}
        pollApproval(data.auditUid);
        return;
      }

      if (!response.ok) {
        setError(data.message || "Something went wrong.");
        setPendingAudit(null);
        return;
      }

      setPendingAudit(null);
      setForm((current) => current ? {
        ...current,
        status: data.status || current.status,
        approval_status: data.approval_status || "APPROVED",
        approval_comment: null,
      } : current);
      setSaved(true);
    } catch {
      setError("Something went wrong.");
      setPendingAudit(null);
    } finally {
      setLoading(false);
    }
  };

  const pollApproval = (uid: string) => {
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    const interval = setInterval(async () => {
      pollIntervalRef.current = interval;
      try {
        const res = await fetch(`/api/audit/logs/${uid}/status`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.currentStatus === "APPROVED") {
          clearInterval(interval);
          pollIntervalRef.current = null;
          try {
            const stored = JSON.parse(localStorage.getItem("pendingUpdateAudits") || "[]");
            localStorage.setItem("pendingUpdateAudits", JSON.stringify(stored.filter((e: { auditUid: string }) => e.auditUid !== uid)));
          } catch {}
          handleUpdate(undefined, uid);
        } else if (data.currentStatus === "REJECTED") {
          clearInterval(interval);
          pollIntervalRef.current = null;
          try {
            const stored = JSON.parse(localStorage.getItem("pendingUpdateAudits") || "[]");
            localStorage.setItem("pendingUpdateAudits", JSON.stringify(stored.filter((e: { auditUid: string }) => e.auditUid !== uid)));
          } catch {}
          setPendingAudit(null);
          setForm((current) => current ? {
            ...current,
            status: "Rejected",
            approval_status: "REJECTED",
            approval_comment: data.reviewComment || null,
          } : current);
          setError(data.reviewComment
            ? `Your update request was rejected by the auditor: ${data.reviewComment}`
            : "Your update request was rejected by the auditor.");
        }
      } catch {}
    }, 5000);
  };

  if (fetching) {
    return (
      <div className="flex min-h-screen bg-gray-50">
        <SideBar />

        <div className="flex-1 flex items-center justify-center">
          <p className="text-gray-400 text-sm">Loading...</p>
        </div>
      </div>
    );
  }

  if (!form) {
    return (
      <div className="flex min-h-screen bg-gray-50">
        <SideBar />

        <div className="flex-1 flex items-center justify-center">
          <p className="text-red-500 text-sm">
            {error || "Job not found."}
          </p>
        </div>
      </div>
    );
  }

  const isRejected = form.status === "Rejected" || form.approval_status?.toUpperCase() === "REJECTED";
  const isPendingApproval = form.status === "Pending Publish" || form.approval_status?.toUpperCase() === "PENDING";
  const isLocked = isRejected || isPendingApproval;
  const isClosed = form.status?.toLowerCase() === "closed";
  const isAwaitingPublishApproval =form?.status === "Pending Publish" && form?.approval_status?.toUpperCase() === "PENDING"; 
  const isReadOnly = isLocked || isClosed;
  
  return (
    <div className="flex min-h-screen bg-gray-50">
      <SideBar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-gray-100 px-8 py-4 flex items-center justify-between shadow-sm flex-shrink-0">
          <div>
            <nav className="flex items-center gap-2 text-xs text-gray-400 mb-1">
              {userRole === "recruiter" ? (
                <span>Recruitment</span>
              ) : (
                <Link
                  href="/Recruitment/recruitment"
                  className="hover:text-indigo-600 transition-colors"
                >
                  Recruitment
                </Link>
              )}

              <span>/</span>

              <Link
                href="/Recruitment/job-description"
                className="hover:text-indigo-600 transition-colors"
              >
                Job Descriptions
              </Link>

              <span>/</span>

              <span className="text-gray-600 font-medium">
                Edit Job
              </span>
            </nav>

            <h1 className="text-xl font-bold text-gray-900">
              Edit Job Description
            </h1>

            <p className="text-sm text-gray-400 mt-0.5">
              Update and manage this job description.
            </p>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-8">
          {isRejected ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-4 mb-6 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-red-800">This job description was rejected and cannot be edited.</p>
                {form.approval_comment && (
                  <p className="text-sm text-red-700 mt-1">Reason: {form.approval_comment}</p>
                )}
              </div>
            </div>
          ) : isPendingApproval ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-6 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-amber-800">This job description is pending auditor approval.</p>
                <p className="text-xs text-amber-700 mt-1">Editing is disabled until the request is reviewed.</p>
              </div>
            </div>
          ) : form.status?.toLowerCase() === "published" ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-amber-800">You are editing a live job description</p>
                  <p className="text-xs text-amber-600 mt-0.5">Changes will reflect immediately.</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-amber-600">
                <Clock className="w-3.5 h-3.5" />
                Last updated:{" "}
                {new Date(form.updated_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
              </div>
            </div>
          ) : form.status?.toLowerCase() === "rejected" ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-4 mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
                <p className="text-sm font-semibold text-red-800">This job description has been rejected.</p>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-red-400">
                <Clock className="w-3.5 h-3.5" />
                Last updated:{" "}
                {new Date(form.updated_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
              </div>
            </div> 
          ) : isClosed ? (
          <div className="bg-gray-100 border border-gray-200 rounded-2xl px-5 py-4 mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-gray-500 flex-shrink-0" />
              <p className="text-sm font-semibold text-gray-700">
                This job description is closed and cannot be edited.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500">
              <Clock className="w-3.5 h-3.5" />
              Last updated:{" "}
              {new Date(form.updated_at).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </div>
          </div>
        ) :  (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0" />
                <p className="text-sm font-semibold text-amber-800">This job description is currently in draft and has not been published yet.</p>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-amber-600">
                <Clock className="w-3.5 h-3.5" />
                Last updated:{" "}
                {new Date(form.updated_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
              </div>
            </div>
          )}

          {pendingAudit && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 mb-6 flex items-start gap-3">
              <span className="text-base leading-none mt-0.5">⏳</span>
              <div>
                <p className="text-sm font-semibold text-amber-800">Waiting for Auditor Approval</p>
                <p className="text-xs text-amber-600 mt-0.5">Your update request has been submitted. Once an auditor approves it, the changes will be saved.</p>
              </div>
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-5 py-3 mb-5">
              {error}
            </div>
          )}

          {saved && (
            <div className="bg-green-50 border border-green-200 rounded-2xl px-5 py-4 mb-6 flex items-center gap-3">
              <div className="w-5 h-5 rounded-full bg-green-500 flex items-center justify-center flex-shrink-0">
                <svg
                  className="w-3 h-3 text-white"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={3}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              </div>

              <p className="text-sm font-semibold text-green-800">
                Job description updated successfully.
              </p>
            </div>
          )}

          <form onSubmit={(e) => handleUpdate(e)}>
            <fieldset disabled={isReadOnly} className="min-w-0">
            <SectionCard
              title="Basic Information"
              subtitle="General details about the job position"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="md:col-span-2">
                  <Label required>Job Title</Label>
                  <Input
                    placeholder="e.g. Senior Frontend Developer"
                    value={form.title}
                    onChange={set("title")}
                  />
                </div>

                <div>
                  <Label required>Department</Label>
                  <Select
                    value={form.department}
                    onChange={set("department")}
                  >
                    <option value="">Select department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label required>Employment Type</Label>
                  <Select
                    value={form.employment_type}
                    onChange={set("employment_type")}
                  >
                    <option value="">
                      Select employment type
                    </option>
                    <option>Full-time</option>
                    <option>Part-time</option>
                    <option>Contract</option>
                    <option>Internship</option>
                  </Select>
                </div>

                <div>
                  <Label required>Work Mode</Label>
                  <Select
                    value={form.work_mode}
                    onChange={set("work_mode")}
                  >
                    <option value="">Select work mode</option>
                    <option>On-site</option>
                    <option>Remote</option>
                    <option>Hybrid</option>
                  </Select>
                </div>

                <div>
                  <Label required>Job Location</Label>
                  <Input
                    placeholder="e.g. Bangalore, India"
                    value={form.location}
                    onChange={set("location")}
                  />
                </div>

                <div>
                  <Label required>Number of Openings</Label>
                  <Input
                    type="number"
                    min="1"
                    placeholder="e.g. 2"
                    value={form.openings}
                    onChange={set("openings")}
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Requirements"
              subtitle="Skills, qualifications and experience needed"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <Label required>Experience Required</Label>
                  <Input
                    placeholder="e.g. 3-5 Years"
                    value={form.experience}
                    onChange={set("experience")}
                  />
                </div>

                <div>
                  <Label required>
                    Educational Qualification
                  </Label>
                  <Input
                    placeholder="e.g. B.Tech / B.E. in Computer Science"
                    value={form.education}
                    onChange={set("education")}
                  />
                </div>

                <div className="md:col-span-2">
                  <Label required>Required Skills</Label>

                  <MultiSelect
                    selected={form.required_skills || []}
                    onChange={(value: string[]) => {
                      setForm((current) =>
                        current
                          ? {
                              ...current,
                              required_skills: value,
                            }
                          : current
                      );

                      setSaved(false);
                    }}
                    placeholder="Search and select required skills..."
                  />
                </div>

                <div className="md:col-span-2">
                  <Label>Preferred Skills</Label>

                  <MultiSelect
                    selected={form.preferred_skills || []}
                    onChange={(value: string[]) => {
                      setForm((current) =>
                        current
                          ? {
                              ...current,
                              preferred_skills: value,
                            }
                          : current
                      );

                      setSaved(false);
                    }}
                    placeholder="Search and select preferred skills..."
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Job Details"
              subtitle="Describe the role responsibilities and summary"
            >
              <div className="space-y-5">
                <div>
                  <Label required>Job Responsibilities</Label>

                  <Textarea
                    rows={5}
                    placeholder="List the key responsibilities for this role..."
                    value={form.responsibilities}
                    onChange={set("responsibilities")}
                  />
                </div>

                <div>
                  <Label required>Job Summary</Label>

                  <Textarea
                    rows={4}
                    placeholder="Write a brief summary about this job position..."
                    value={form.summary}
                    onChange={set("summary")}
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Compensation"
              subtitle="Salary and benefits information (optional)"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <Label>Salary Range (Min)</Label>

                  <Input
                    placeholder="e.g. ₹8,00,000"
                    value={form.salary_min || ""}
                    onChange={set("salary_min")}
                  />
                </div>

                <div>
                  <Label>Salary Range (Max)</Label>

                  <Input
                    placeholder="e.g. ₹14,00,000"
                    value={form.salary_max || ""}
                    onChange={set("salary_max")}
                  />
                </div>

                <div className="md:col-span-2">
                  <Label>Benefits & Perks</Label>

                  <Textarea
                    rows={3}
                    placeholder="e.g. Health insurance, flexible hours..."
                    value={form.benefits || ""}
                    onChange={set("benefits")}
                  />
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Hiring Information"
              subtitle="Deadline, process and job status"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <Label required>Application Deadline</Label>

                  <Input
                    type="date"
                    value={form.deadline}
                    onChange={set("deadline")}
                    min={new Date().toISOString().split("T")[0]}
                  />
                </div>

                <div>
                  <Label required>Hiring Manager</Label>

                  <Select
                    value={
                      form.hiring_manager_id ||
                      hrUsers.find((user) => user.name === form.hiring_manager)?.empid ||
                      ""
                    }
                    onChange={(event) => {
                      const hiringManagerId = event.target.value;
                      const selectedManager = hrUsers.find((user) => user.empid === hiringManagerId);
                      setForm((current) =>
                        current
                          ? {
                              ...current,
                              hiring_manager_id: hiringManagerId,
                              hiring_manager: selectedManager?.name || current.hiring_manager,
                            }
                          : current
                      );
                      setSaved(false);
                    }}
                  >
                    <option value="">
                      Select HR hiring manager
                    </option>

                    {form.hiring_manager &&
                      !form.hiring_manager_id &&
                      !hrUsers.some(
                        (user) => user.name === form.hiring_manager
                      ) && (
                        <option value={form.hiring_manager}>
                          {form.hiring_manager}
                        </option>
                      )}

                    {hrUsers.map((user) => (
                      <option
                        key={user.empid}
                        value={user.empid}
                      >
                        {user.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="md:col-span-2">
                  <Label>Interview Process</Label>

                  <Textarea
                    rows={3}
                    placeholder="e.g. Round 1: HR Screening..."
                    value={form.interview_process || ""}
                    onChange={set("interview_process")}
                  />
                </div>

                <div>
                  <Label>Keywords / Tags</Label>

                  <Input
                    placeholder="e.g. react, frontend, remote"
                    value={form.keywords || ""}
                    onChange={set("keywords")}
                  />
                </div>

                <div>
                  <Label required>Job Status</Label>

                  <Select
                    value={form.status}
                    onChange={set("status")}
                  >
                    {form.status.toLowerCase() !== "published" &&
                      form.status.toLowerCase() !== "closed" && (
                        <option value="Draft">Draft</option>
                      )}

                    {(canPublish || form.status.toLowerCase() === "published") && (
                      <option value="Published">Publish</option>
                    )} 

                    {form.status.toLowerCase() === "closed" && (
                      <option value="Closed">Closed</option>
                    )}
                  </Select>
                </div>
              </div>
            </SectionCard>
            </fieldset>

            <div className="flex items-center justify-between pt-2 pb-6">
              <p className="text-xs text-gray-400">
                Created:{" "}
                {new Date(form.created_at).toLocaleDateString(
                  "en-IN",
                  {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  }
                )}{" "}
                &nbsp;·&nbsp; Job ID: #{id}
              </p>

              <div className="flex items-center gap-3">
                <Link href="/Recruitment/job-description">
                  <button
                    type="button"
                    className="px-5 py-2.5 text-sm font-medium text-gray-600 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors cursor-pointer shadow-sm"
                  >
                    Cancel
                  </button>
                </Link>

                <button
                  type="submit"
                  disabled={loading || !!pendingAudit || isLocked || isAwaitingPublishApproval || isClosed}
                  title={isRejected ? "This job description was rejected and cannot be edited." : isPendingApproval ? "This job description is awaiting auditor approval.": isClosed ? "This job description is closed and cannot be edited." : undefined}
                  className="px-6 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors cursor-pointer shadow-sm shadow-indigo-200 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? "Saving..." : pendingAudit || isAwaitingPublishApproval ? "Awaiting Approval..." : "Update Job"}
                
                </button>
              </div>
            </div>
          </form>
        </main>
      </div>
    </div>
  );
}