"use client";

import { Suspense, useEffect, useState,useRef } from "react";
import { useRouter } from "@/lib/compatRouter";
import Head from "@/lib/compatHead";
import Pageheader from "@/Components/PageHeader";
import { PayrollDetailsSkeleton } from "@/Components/Skeletons";
import axios from "axios";
import {
  Copy,
  RefreshCw,
  Eye,
  EyeOff,
  User,
  FileText,
  Mail,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  Upload,
  Search,
  Check,
  X,
  Save,
  RotateCcw,
  Loader2,
  Download,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "react-toastify";
import { swalConfirm } from "@/utils/confirmDialog";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { PERMISSIONS } from "@/rbac/permissions";
import { experienceLetterTemplate } from "@/lib/documents/templates/experienceLetter";
import { getBase64ImageFromUrl, htmlToPdfBase64 } from "@/utils/pdf";
import { formatOrdinalDate } from "@/utils/dateTime";
interface EmployeeRecord {
  isExit?: boolean;
  exitDate?: string | null;
  exitReason?: string | null;
  exitApprovalStatus?: "PENDING" | "REJECTED" | "APPROVED" | null;
  exitRejectionReason?: string | null;
  experience_letter_html?: string | null;
  experience_letter_ref_no?: string | null;
  experience_letter_date?: string | null;
  experience_letter_sent_at?: string | null; 
  aadhar_card?: string | null;
  pan_card?: string | null;
  resume?: string | null;
  experience_certificate?: string | null;
  tenth_certificate?: string | null;
  twelfth_certificate?: string | null;
  degree_certificate?: string | null;
  aadhar_number?: string | null;
  pan_number?: string | null;
  highest_qualification?: string | null;
  education_certificates?: string | null;
  dob?: string | null;
  gender?: string | null;
  contact_no?: string | null;
  [key: string]: unknown;
}

interface RbacRole {
  id?: number;
  name?: string;
  description?: string;
  [key: string]: unknown;
}

interface EmployeeUser {
  id?: number;
  role?: string;
  roleId?: number;
  verified?: string;
  rbacRole?: RbacRole;
  position?: string | null;
  employee_type?: string | null;
  contact_number?: string | null;
  name?: string;
  email?: string;
  empid?: string;
  password?: string;
  [key: string]: unknown;
}

interface AddressRecord {
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  country?: string | null;
  [key: string]: unknown;
}

interface BankDetailRecord {
  account_holder_name?: string | null;
  bank_name?: string | null;
  branch_name?: string | null;
  account_number?: string | null;
  ifsc_code?: string | null;
  checkbook_document?: string | null;
  [key: string]: unknown;
}

interface EmployeeData {
  user?: EmployeeUser;
  employee?: EmployeeRecord;
  canReviewExit?: boolean;
  addresses?: AddressRecord[];
  bankDetails?: BankDetailRecord[];
  [key: string]: unknown;
}
interface CompanyDetails {
  name: string;
  address: string;
  website: string;
  phone: string;
  cin: string;
}
function ViewEmployee({
  canRequestResubmission = false,
}: {
  canRequestResubmission?: boolean;
}) {
  const router = useRouter();
  const { id } = router.query;

  const [data, setData] = useState<EmployeeData | null>(null);
  const [loading, setLoading] = useState(true);
  // const [role, setRole] = useState("");
  // const [userPermissions, setUserPermissions] = useState<string[]>([]);
  // const [isSuperAdminUser, setIsSuperAdminUser] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [position, setPosition] = useState("");
  const [isOpen, setIsOpen] = useState(true);
  const [isOpen1, setIsOpen1] = useState(true);
  const [isOpen2, setIsOpen2] = useState(true);
  const [isOpen3, setIsOpen3] = useState(true);
  const [positions, setPositions] = useState<any[]>([]);
  const [rolesList, setRolesList] = useState<any[]>([]);
  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const [roleSearchTerm, setRoleSearchTerm] = useState("");
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [resubmitStates, setResubmitStates] = useState<Record<string, boolean | string>>({});
  const [resubmitReason, setResubmitReason] = useState<Record<string, string>>({});
  const [showExitForm, setShowExitForm] = useState(false);
  const [exitDate, setExitDate] = useState("");
  const [exitReason, setExitReason] = useState("");
  const [isSavingExit, setIsSavingExit] = useState(false);
  const [exitReviewReason, setExitReviewReason] = useState("");
  const [showExitRejectForm, setShowExitRejectForm] = useState(false);
  const [expLetterOpen, setExpLetterOpen] = useState(false);
  const [expLetterHtml, setExpLetterHtml] = useState<string | null>(null);
  const [expLetterDirty, setExpLetterDirty] = useState(false);
  const [expLetterSaving, setExpLetterSaving] = useState(false);
  const [expLetterSending, setExpLetterSending] = useState(false);
  const expLetterRef = useRef<HTMLDivElement>(null);
  const [expLetterHydrated, setExpLetterHydrated] = useState(false);
  const [companyDetails, setCompanyDetails] = useState<CompanyDetails | null>(null);
  const [expLetterDownloading, setExpLetterDownloading] = useState(false);
  const hasPerm = (permissionKey: string) => isSuperAdminUser || userPermissions.includes(permissionKey);

 
  const {
    user: currentUser,
    permissions: userPermissions,
    loading: authLoading,
    initialized,
  } = useAppSelector((state) => state.auth);

  const role = currentUser?.role || "";
  const isSuperAdminUser = !!currentUser?.isSuperAdmin;
  const canEditEmployee = hasPerm("employee.edit");
  const canAssignRoles = hasPerm(PERMISSION_KEYS.RBAC_ROLE_ASSIGN);
  const hasResubmissionPermission =
    canRequestResubmission &&
    hasPerm(PERMISSION_KEYS.COMPLIANCE_REQUEST_RESUBMISSION);

  useEffect(() => {
    const fetchEverything = async () => {
      try {
        if (canAssignRoles) {
          // Fetch roles from roles table
          try {
            const rolesRes = await axios.get("/api/settings/employee-types", { withCredentials: true });
            const available = rolesRes.data?.assignableRoles || rolesRes.data?.roles || [];
            setRolesList(available);
          } catch (rErr: any) {
            console.log("Could not fetch roles list:", rErr?.message);
            setRolesList([]);
          }

        }

        if (canEditEmployee) {
          // Fetch positions
          try {
            const posRes = await axios.get("/api/settings/positions?purpose=employee-edit");
            setPositions(posRes.data);
          } catch (posError: any) {
            console.log("Could not fetch positions:", posError?.message);
            setPositions([]);
          }
        }

        if (id) {
          const empRes = await axios.get(`/api/auth/employee/view/${id}`);
          setData(empRes.data);
          setPosition(empRes.data?.user?.position || "");
          setPhoneNumber(empRes.data?.user?.contact_number || "");
        }
      } catch (err) {
        console.error("Error fetching data:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchEverything();
  }, [id, canAssignRoles, canEditEmployee]);
  // 1) Only seed innerHTML when the editor opens or the saved doc changes
useEffect(() => {
  if (!expLetterOpen || !expLetterHydrated || !expLetterRef.current) return;
  if (expLetterHtml !== null) {
    expLetterRef.current.innerHTML = expLetterHtml;
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [expLetterOpen, expLetterHydrated]);   // <-- expLetterHtml intentionally omitted
  if (loading) {
    return (
      <>
        <Head>
          <title>Employee Details - HRMS</title>
        </Head>
        <div className="flex min-h-screen bg-gray-50">
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-gray-200 mx-auto"></div>
                <div className="w-16 h-16 rounded-full border-4 border-indigo-500 border-t-transparent animate-spin absolute top-0 left-1/2 transform -translate-x-1/2"></div>
              </div>
              <p className="text-gray-600 mt-4 font-medium text-lg">
                Loading employee details...
              </p>
            </div>
          </div>
        </div>
      </>
    );
  }
  if (!data) {
    return (
      <>
        <Head>
          <title>Employee Details - HRMS</title>
        </Head>
        <div className="flex min-h-screen bg-gray-50">
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <p className="text-red-600 text-lg font-medium mb-4">
                Employee not found
              </p>
              <button
                onClick={() => router.push("/employeeList")}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors cursor-pointer"
              >
                Back to Employee List
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  const { user, employee: employees, addresses, bankDetails } = data || {};
  const name = user?.name as string | undefined;
  const email = user?.email as string | undefined;
  const empid = user?.empid as string | undefined;
  const expLetterLocked = !!employees?.experience_letter_sent_at;
// ── Experience Letter prefill ──────────────────────────────────────────
const buildExperienceValues = () => {
  const fmt = (d?: string | Date | null) => {
    if (!d) return "";

    const date = new Date(d);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  };

  return {
    employeeName: name ?? "",
    designation: user?.position ?? user?.rbacRole?.name ?? "",

    // Joining date from employee record
    employmentStartDate: fmt(
      user?.date_of_joining as string | null
    ),

    // Exit date from employee record
    employmentEndDate: fmt(
      (employees?.exitDate || employees?.exit_date) as string | null
    ),

    referenceNo: empid ? `RASS/C/0426/${empid}` : "",
    letterDate: fmt(new Date()),

    responsibilities:
      "designing, developing, and maintaining web applications, handling both front-end and back-end technologies.",

    signatoryName: "Sukla Manna",
    signatoryDesignation: "HR Director",
  };
};
// Open editor: load saved HTML if present, else render template fresh
const openExperienceLetter = async () => {
  setExpLetterOpen(true);
  setExpLetterHydrated(false);

  try {
    // Fetch dynamic company details
    const companyRes = await axios.get("/api/company/companies", {
      withCredentials: true,
    });

    const companyRecord = Array.isArray(companyRes.data?.data)
      ? companyRes.data.data[0]
      : companyRes.data?.data;

    if (!companyRecord) {
      throw new Error("Company details not found.");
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
      website: companyRecord.website ?? "",
      phone: companyRecord.phone ?? "",
      cin: companyRecord.cin ?? "",
    };

    setCompanyDetails(details);

    // Render the experience letter with employee + company details
    const freshHtml = experienceLetterTemplate.render({
      ...buildExperienceValues(),
      company: details,
    } as any);

    // Load previously saved editable HTML, if available
    const res = await axios.get(
      `/api/hr/experience-letter/${encodeURIComponent(empid ?? "")}`,
      { withCredentials: true }
    );

    const saved = res.data?.experienceLetter;

    setExpLetterHtml(
      saved?.rendered_html
        ? String(saved.rendered_html)
        : freshHtml
    );

    setExpLetterDirty(false);
  } catch (err) {
    console.error("Could not load experience letter:", err);

    // Do not silently generate a letter with missing company details
    toast.error("Unable to load company details or experience letter.");
    setExpLetterHtml(null);
  } finally {
    setExpLetterHydrated(true);
  }
};
// 2) On input, just record the HTML — do NOT reassign innerHTML
const handleExpLetterInput = () => {
  if (!expLetterRef.current) return;
  setExpLetterHtml(expLetterRef.current.innerHTML);
  setExpLetterDirty(true);
};
// Reset to template defaults
const resetExpLetterToTemplate = async () => {
  const confirmed = await swalConfirm(
    "Discard manual edits and re-render from the template defaults?"
  );
  if (!confirmed) return;
  const fresh = experienceLetterTemplate.render({
    ...buildExperienceValues(),
    company: companyDetails,
  } as any);
  setExpLetterHtml(fresh);
  setExpLetterDirty(false);
  if (expLetterRef.current) expLetterRef.current.innerHTML = fresh;
  toast.info("Reverted to template defaults");
};

// Save edited HTML to DB
const handleSaveExperienceLetter = async () => {
  if (!empid) return;
  if (expLetterLocked) { toast.error("This experience letter has already been sent."); return; }
  const html = expLetterRef.current?.innerHTML ?? expLetterHtml ?? "";
  if (!html.trim()) {
    toast.error("Experience letter is empty.");
    return;
  }

  const vals = buildExperienceValues();
  setExpLetterSaving(true);

  try {
    const res = await axios.post(
      `/api/hr/experience-letter/${encodeURIComponent(empid)}`,
      {
        renderedHtml: html,
        referenceNo: vals.referenceNo,   
        letterDate: vals.letterDate,     
        department: user?.rbacRole?.name, 
      },
      { withCredentials: true }
    );

    // API returns the FINAL ref no + date (may have been generated server-side)
    const saved = res.data?.employee;

    if (saved?.experience_letter_html) {
      const finalHtml = String(saved.experience_letter_html);
      setExpLetterHtml(finalHtml);
      if (expLetterRef.current) expLetterRef.current.innerHTML = finalHtml;
    }
    setExpLetterDirty(false);
    toast.success("Experience letter saved.");
  } catch (err: any) {
    console.error("Save failed:", err);
    toast.error(err?.response?.data?.error || "Failed to save experience letter.");
  } finally {
    setExpLetterSaving(false);
  }
};

// Render edited HTML → PDF → email
  const handleSendExperienceLetter = async () => {
    if (!empid) return;
    if (expLetterLocked) { toast.error("This experience letter has already been sent."); return; }
    if (!email) { toast.error("Employee email is missing."); return; }

    const confirmed = await swalConfirm(
      `Send the experience letter to ${email}?\n\nUnsaved edits will be included.`
    );
    if (!confirmed) return;

    setExpLetterSending(true);
    try {
      let html = expLetterRef.current?.innerHTML ?? expLetterHtml ?? "";
      try {
        const logoBase64 = await getBase64ImageFromUrl("/LOGO.png");
        html = html.replace(/src=["']\/LOGO\.png["']/gi, `src="${logoBase64}"`);
      } catch (e) {
        console.warn("Logo preload failed — PDF will render without it", e);
      }

      const pdfBase64 = await htmlToPdfBase64(html);
      const vals = buildExperienceValues();

      const res = await axios.post(
        `/api/hr/experience-letter/${encodeURIComponent(empid)}/send`,
        {
          pdfBase64,
          renderedHtml: html,
          referenceNo: vals.referenceNo,
          letterDate: vals.letterDate,
        },
        { withCredentials: true }
      );

      const saved = res.data?.employee;

      // ✅ Sync the editor with final HTML AND update the sent timestamp locally
      setData((prev) => {
        if (!prev?.employee) return prev;
        return {
          ...prev,
          employee: {
            ...prev.employee,
            experience_letter_html:
              saved?.experience_letter_html ?? prev.employee.experience_letter_html,
            experience_letter_ref_no:
              saved?.experience_letter_ref_no ?? prev.employee.experience_letter_ref_no,
            experience_letter_date:
              saved?.experience_letter_date ?? prev.employee.experience_letter_date,
            experience_letter_sent_at:
              saved?.experience_letter_sent_at ??
              new Date().toISOString(),           // ✅ lock immediately
          },
        };
      });

      if (saved?.experience_letter_html) {
        const finalHtml = String(saved.experience_letter_html);
        setExpLetterHtml(finalHtml);
        if (expLetterRef.current) expLetterRef.current.innerHTML = finalHtml;
      }

      toast.success(`Experience letter sent to ${email}.`);
      setExpLetterOpen(false);
    } catch (err: any) {
      console.error("Send mail failed:", err);
      toast.error(err?.response?.data?.error || "Failed to send experience letter.");
    } finally {
      setExpLetterSending(false);
    }
  };
// Render edited HTML → PDF → download to user's machine
const handleDownloadExperienceLetter = async () => {
  if (!empid) return;

  setExpLetterDownloading(true);
  try {
    let html = expLetterRef.current?.innerHTML ?? expLetterHtml ?? "";
    if (!html.trim()) { toast.error("Experience letter is empty."); return; }

    try {
      const logoBase64 = await getBase64ImageFromUrl("/LOGO.png");
      html = html.replace(/src=["']\/LOGO\.png["']/gi, `src="${logoBase64}"`);
    } catch (e) {
      console.warn("Logo preload failed — PDF will render without it", e);
    }

    const pdfBase64 = await htmlToPdfBase64(html);

    // base64 -> Uint8Array -> Blob
    const binary = atob(pdfBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "application/pdf" });

    // Build a friendly filename
    const safeName = (name || empid || "Employee")
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_+|_+$/g, "");
    const fileName = `Experience_Letter_${safeName}.pdf`;

    // Trigger download
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    toast.success("Experience letter downloaded.");
  } catch (err: any) {
    console.error("Download failed:", err);
    toast.error(
      err?.response?.data?.error || "Failed to generate PDF for download."
    );
  } finally {
    setExpLetterDownloading(false);
  }
};
// exist function
  const handleEmployeeExit = async () => {
    if (!empid) {
      toast.error("Employee ID is missing.");
      return;
    }

    if (!exitDate) {
      toast.error("Please select the exit date.");
      return;
    }

    if (!exitReason.trim()) {
      toast.error("Please enter the reason for exit.");
      return;
    }

    const confirmed = await swalConfirm(
      `Submit an employee exit request for ${name || empid}?\n\nExit date: ${exitDate}\nReason: ${exitReason}`
    );

    if (!confirmed) return;

    setIsSavingExit(true);

    try {
      const response = await axios.post(
        `/api/hr/employees/exit/${encodeURIComponent(empid)}`,
        {
          exitDate,
          exitReason: exitReason.trim(),
        },
        { withCredentials: true }
      );

      setData((prev) => {
        if (!prev?.employee) return prev;

        return {
          ...prev,
          canReviewExit: false,
          employee: {
            ...prev.employee,
            ...response.data.employee,
          },
        };
      });

      setShowExitForm(false);
      toast.success("Employee exit request sent for approval.");
    } catch (error: any) {
      toast.error(
        error?.response?.data?.error ||
        error?.response?.data?.message ||
        "Failed to record employee exit."
      );
    } finally {
      setIsSavingExit(false);
    }
  };
  const handleExitReview = async (action: "approve" | "reject") => {
    if (!empid) {
      toast.error("Employee ID is missing.");
      return;
    }
    if (action === "reject" && !exitReviewReason.trim()) {
      toast.error("Please provide a reason for rejection.");
      return;
    }

    if (action === "approve") {
      const confirmed = await swalConfirm(
        `Approve the exit request for ${name || empid}? The employee account will be deactivated.`
      );
      if (!confirmed) return;
    }

    setIsSavingExit(true);
    try {
      const response = await axios.patch(
        `/api/hr/employees/exit/${encodeURIComponent(empid)}`,
        {
          action,
          rejectionReason: action === "reject" ? exitReviewReason.trim() : undefined,
        },
        { withCredentials: true }
      );

      setData((prev) => {
        if (!prev?.employee) return prev;
        return {
          ...prev,
          employee: {
            ...prev.employee,
            ...response.data.employee,
          },
        };
      });
      setShowExitRejectForm(false);
      setExitReviewReason("");
      toast.success(response.data.message || "Exit request updated.");
    } catch (error: unknown) {
      const errorMessage = axios.isAxiosError<{
        error?: string;
        message?: string;
      }>(error)
        ? error.response?.data?.error || error.response?.data?.message
        : undefined;
      toast.error(
        errorMessage ||
          "Failed to review employee exit request."
      );
    } finally {
      setIsSavingExit(false);
    }
  };
  const handleSelectRole = async (selectedRole: any) => {
    setIsUpdatingRole(true);
    try {
      const res = await axios.put(
        `/api/auth/employee/update-role/${empid}`,
        { roleId: selectedRole.id },
        {
          headers: {
            "Content-Type": "application/json",
          },
          withCredentials: true,
        }
      );

      if (res.status === 200) {
        setData((prev) => ({
          ...prev,
          user: {
            ...prev?.user,
            roleId: selectedRole.id,
            role: res.data?.updatedUser?.role || selectedRole.name,
            rbacRole: selectedRole,
          },
        }));
        setIsRoleDropdownOpen(false);
        setRoleSearchTerm("");
        toast.success(`User role updated to ${selectedRole.name}`);
      }
    } catch (err: any) {
      console.error("Failed to update role:", err);
      toast.error(err.response?.data?.message || "Failed to update role.");
    } finally {
      setIsUpdatingRole(false);
    }
  };

  const handleRoleChange = async (newRole: string) => {
    try {
      const res = await axios.patch(
        `/api/auth/employee/update-role/${empid}`,
        { role: newRole },
        {
          headers: {
            "Content-Type": "application/json",
          },
          withCredentials: true,
        }
      );

      if (res.status === 200) {
        setData((prev) => ({
          ...prev,
          user: {
            ...prev?.user,
            role: newRole,
          },
        }));
        toast.success("Employee role updated successfully.");
      }
    } catch (err) {
      console.error("Failed to update role:", err);
    }
  };

  const handleEmployeeTypeChange = async (newType: string) => {
    try {
      const res = await axios.put(
        `/api/auth/employee/update-type/${empid}`,
        { employee_type: newType },
        {
          headers: {
            "Content-Type": "application/json",
          },
          withCredentials: true,
        }
      );

      if (res.status === 200) {
        setData((prev) => ({
          ...prev,
          user: {
            ...prev?.user,
            employee_type: newType,
          },
        }));
        toast.success("Employment type updated successfully.");
      }
    } catch (err) {
      console.error("Failed to update employee type:", err);
    }
  };

  const handlePositionUpdate = async () => {
    if (!position.trim()) {
      toast.error("Please enter a valid position");
      return;
    }

    try {
      const res = await axios.put(
        `/api/auth/employee/update-position/${empid}`,
        { position },
        {
          headers: {
            "Content-Type": "application/json",
          },
          withCredentials: true,
        }
      );

      if (res.status === 200) {
        setData((prev) => ({
          ...prev,
          user: {
            ...prev?.user,
            position: position,
          },
        }));
        toast.success("Position updated successfully.");
      }
    } catch (err) {
      console.error("Failed to update position:", err);
      toast.error("Failed to update position. Please try again.");
    }
  };

  const handlePasswordReset = async () => {
    if (!user?.id) return;

    setIsResetting(true);
    try {
      const res = await axios.post("/api/auth/reset-employee-password", {
        userId: user.id,
      });

      if (res.status === 200) {
        setNewPassword(res.data.newPassword);
        setShowPassword(false);
        toast.success("Password reset successfully!");
      }
    } catch (err) {
      console.error("Failed to reset password:", err);
      toast.error("Failed to reset password. Please try again.");
    } finally {
      setIsResetting(false);
    }
  };

  const handleSendCredentials = async () => {
    if (!newPassword || !empid) {
      toast.error("No password available to send. Please reset password first.");
      return;
    }

    setIsSending(true);
    try {
      const res = await axios.post("/api/employee/sendCredentials", {
        empid: empid,
        password: newPassword,
        role: user?.role,
      });

      if (res.status === 200) {
        toast.success("Credentials sent successfully to employee email!");
      }
    } catch (err) {
      console.error("Failed to send credentials:", err);
      toast.error("Failed to send credentials. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  const handleRequestResubmission = async (documentType: string, reason: string) => {
    const confirmed = await swalConfirm(
      `Are you sure you want to request resubmission of ${getDocumentDisplayName(documentType)}?\n\nThis will notify the employee to upload a new document.`
    );

    if (!confirmed) {
      return;
    }

    setResubmitStates((prev) => ({ ...prev, [documentType]: true }));

    try {
      const response = await fetch("/api/employee/request-resubmission", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          empid: empid,
          documentType: documentType,
          reason,
        }),
        credentials: "include",
      });

      if (response.ok) {
        const result = await response.json();
        toast.success(`Resubmission request sent to ${result.employeeName}`);

        setTimeout(() => {
          setResubmitStates((prev) => ({ ...prev, [documentType]: "sent" }));
        }, 1000);
      } else {
        const error = await response.json();
        toast.error(error.error || "Failed to send resubmission request");
        setResubmitStates((prev) => ({ ...prev, [documentType]: false }));
      }
    } catch (error) {
      console.error("Error requesting resubmission:", error);
      toast.error("Failed to send resubmission request");
      setResubmitStates((prev) => ({ ...prev, [documentType]: false }));
    }
  };

  const getDocumentDisplayName = (documentType: string) => {
    const names: Record<string, string> = {
      aadhar_card: "Aadhar Card",
      pan_card: "PAN Card",
      resume: "Resume",
      experience_certificate: "Experience Certificate",
      education_certificates: "Education Certificates",
      profile_photo: "Profile Photo",
      checkbook_document: "Checkbook Document",
    };

    return names[documentType] || documentType;
  };

  const handleResubmitDocument = async (documentType: string, file: File) => {
    if (!file) {
      toast.error("Please select a file to upload");
      return;
    }

    setResubmitStates((prev) => ({ ...prev, [documentType]: true }));

    try {
      const formData = new FormData();
      formData.append("document", file);
      formData.append("empid", String(id));
      formData.append("documentType", documentType);

      const response = await fetch("/api/employee/upload-document", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      if (response.ok) {
        const result = await response.json();
        toast.success("Document resubmitted successfully!");

        setData((prev) => {
          const newData = { ...prev };
          if (documentType === "checkbook_document") {
            if (newData.bankDetails && newData.bankDetails[0]) {
              newData.bankDetails[0][documentType] = result.filePath;
            }
          } else {
            if (newData.employee) {
              newData.employee[documentType] = result.filePath;
            }
          }
          return newData;
        });

        const fileInput = document.getElementById(`file-${documentType}`) as HTMLInputElement | null;
        if (fileInput) fileInput.value = "";
      } else {
        const error = await response.json();
        toast.error(error.error || "Failed to resubmit document");
      }
    } catch (error) {
      console.error("Error resubmitting document:", error);
      toast.error("Failed to resubmit document");
    } finally {
      setResubmitStates((prev) => ({ ...prev, [documentType]: false }));
    }
  };

  const handleVerifyEmployee = async () => {
    if (!empid) return;

    setIsVerifying(true);
    try {
      const isCurrentlyVerified = user?.verified === "verified";
      const updatedVerificationStatus = !isCurrentlyVerified;

      const res = await axios.put("/api/auth/employee/updateVerification", {
        empid: empid,
        verificationStatus: updatedVerificationStatus,
      });

      if (res.status === 200) {
        setData((prev) => ({
          ...prev,
          user: {
            ...prev?.user,
            verified: updatedVerificationStatus ? "verified" : "not_verified",
          },
        }));
        toast.success(`Employee ${updatedVerificationStatus ? "verified" : "unverified"} successfully!`);
      }
    } catch (err) {
      console.error("Failed to update verification:", err);
      toast.error("Failed to update verification. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <>
      <Head>
        <title>{name ? `${name} - Employee Details` : "Employee Details - HRMS"}</title>
      </Head>
      <div className="flex min-h-screen bg-gray-50">
        <div className="flex-1 overflow-auto p-6">
          <Pageheader
            title="View Employee Profile"
            description="View and manage employee profile and documents"
            href="/employeeList"
          />

          {loading ? (
            <PayrollDetailsSkeleton />
          ) : !data ? (
            <div className="bg-white shadow-sm border border-gray-200 p-12 text-center">
              <p className="text-red-600 text-sm font-medium mb-3">Employee not found</p>
              <Link
                href="/employeeList"
                className="inline-flex items-center px-4 py-2 bg-indigo-600 text-white rounded text-xs font-medium hover:bg-indigo-700 transition-colors"
              >
                Back to Employee List
              </Link>
            </div>
          ) : (
            <div className="bg-white shadow-sm border border-gray-200 p-6 mb-6">
              {/* Top Subheader Bar */}
              <div className="h-10 bg-gray-100 border-b border-gray-300 flex items-center justify-between px-4">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-[#333]">
                    {name || "Employee"}
                  </span>

                  <span className="text-[12px] text-[#777]">/</span>

                  <span className="text-[12px] text-[#666]">
                    {empid}
                  </span>

                  {user?.position && (
                    <>
                      <span className="text-[12px] text-[#777]">/</span>
                      <span className="text-[12px] text-[#666]">
                        {user.position}
                      </span>
                    </>
                  )}
                </div>

                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      {/* Exit Employee */}
                      {!employees?.isExit &&
                        employees?.exitApprovalStatus !== "PENDING" &&
                        hasPerm(PERMISSION_KEYS.EMPLOYEE_EXIT) && (
                        <button
                          type="button"
                          onClick={() => {
                            const priorDate = employees?.exitDate
                              ? new Date(employees.exitDate).toISOString().slice(0, 10)
                              : "";
                            setExitDate(priorDate || new Date().toISOString().slice(0, 10));
                            setExitReason(employees?.exitReason || "");
                            setShowExitForm(true);
                          }}
                          className="px-3 py-1.5 text-[11px] font-medium rounded-md bg-red-600 text-white hover:bg-red-700"
                        >
                          {employees?.exitApprovalStatus === "REJECTED"
                            ? "Resubmit Exit Request"
                            : "Request Employee Exit"}
                        </button>
                      )}
                      
                      {/* Full & Final Settlement: only after exit */}
                      {employees?.isExit === true &&
                        (hasPerm(PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT) ||
                          hasPerm(PERMISSION_KEYS.PAYSLIP_INITIATE) ||
                          hasPerm(PERMISSION_KEYS.PAYSLIP_DISBURSED)) && (
                          <button
                            type="button"
                            onClick={() =>
                              router.push(
                                `/documents/generate?template=${encodeURIComponent(
                                  PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT
                                )}&empid=${encodeURIComponent(empid || "")}`
                              )
                            }
                            className="px-3 py-1.5 text-[11px] font-medium rounded-md bg-indigo-600 text-white hover:bg-indigo-700"
                          >
                            Full & Final Settlement
                          </button>
                        )}

                      {employees?.isExit === true &&
                        hasPerm(PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER) && (
                          <button
                            type="button"
                            onClick={openExperienceLetter}
                            className="px-3 py-1.5 text-[11px] font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            Generate Experience Letter
                          </button>
                        )}
                      {/* Exit status */}
                      {employees?.isExit === true && (
                        <span className="px-2.5 py-1 text-[11px] font-semibold rounded-full bg-red-100 text-red-700 border border-red-200">
                          Exited
                        </span>
                      )}

                      {/* Existing verification section */}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#777]">Verification</span>
                        <span
                          className={`px-2.5 py-1 text-[11px] font-semibold ${user?.verified === "verified"
                              ? "text-lime-700 bg-lime-200 border border-lime-400 rounded-full"
                              : "text-red-700 bg-red-200 border border-red-400 rounded-full"
                            }`}
                        >
                          {user?.verified === "verified" ? "Verified" : "Not Verified"}
                        </span>
                      </div>

                      {hasPerm("employee.verify") && (
                        <button
                          onClick={handleVerifyEmployee}
                          disabled={isVerifying}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${user?.verified === "verified"
                              ? "bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300"
                              : "bg-lime-100 hover:bg-lime-200 text-lime-800 border border-lime-300"
                            }`}
                        >
                          <CheckCircle
                            size={12}
                            className={isVerifying ? "animate-spin" : ""}
                          />
                          <span>
                            {isVerifying
                              ? user?.verified === "verified"
                                ? "Unverifying..."
                                : "Verifying..."
                              : user?.verified === "verified"
                                ? "Unverify"
                                : "Verify Employee"}
                          </span>
                        </button>
                      )}
                    </div>
              </div>

              {!employees?.isExit &&
                (employees?.exitApprovalStatus === "PENDING" ||
                  employees?.exitApprovalStatus === "REJECTED") && (
                  <div
                    className={`mt-3 border p-3 ${
                      employees.exitApprovalStatus === "PENDING"
                        ? "border-amber-300 bg-amber-50"
                        : "border-red-300 bg-red-50"
                    }`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p
                          className={`text-sm font-semibold ${
                            employees.exitApprovalStatus === "PENDING"
                              ? "text-amber-900"
                              : "text-red-900"
                          }`}
                        >
                          {employees.exitApprovalStatus === "PENDING"
                            ? "Exit request pending approval"
                            : "Exit request rejected"}
                        </p>
                        {employees.exitApprovalStatus === "REJECTED" &&
                          employees.exitRejectionReason && (
                            <p className="mt-1 text-xs text-red-800">
                              Reason: {employees.exitRejectionReason}
                            </p>
                          )}
                        {employees.exitDate && (
                          <p className="mt-1 text-xs text-gray-700">
                            Requested exit date: {employees.exitDate.slice(0, 10)}
                          </p>
                        )}
                        {employees.exitReason && (
                          <p className="mt-1 text-xs text-gray-700">
                            Request reason: {employees.exitReason}
                          </p>
                        )}
                      </div>
                      {employees.exitApprovalStatus === "PENDING" &&
                        data?.canReviewExit === true &&
                        hasPerm(PERMISSION_KEYS.EMPLOYEE_EXIT_APPROVE) && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleExitReview("approve")}
                              disabled={isSavingExit}
                              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {isSavingExit ? "Processing..." : "Approve Exit"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowExitRejectForm((open) => !open)}
                              disabled={isSavingExit}
                              className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                    </div>
                    {showExitRejectForm &&
                      data?.canReviewExit === true &&
                      employees.exitApprovalStatus === "PENDING" && (
                      <div className="mt-3 space-y-2">
                        <label
                          htmlFor="exit-rejection-reason"
                          className="block text-xs font-medium text-gray-700"
                        >
                          Reason for rejection
                        </label>
                        <textarea
                          id="exit-rejection-reason"
                          value={exitReviewReason}
                          onChange={(event) => setExitReviewReason(event.target.value)}
                          maxLength={2000}
                          rows={3}
                          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-red-500 focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setShowExitRejectForm(false);
                              setExitReviewReason("");
                            }}
                            disabled={isSavingExit}
                            className="rounded border border-gray-300 px-3 py-1.5 text-xs text-gray-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExitReview("reject")}
                            disabled={isSavingExit || !exitReviewReason.trim()}
                            className="rounded bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isSavingExit ? "Rejecting..." : "Confirm Rejection"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {/* Main Content */}
              <div className="mt-4">
                {/* Complete Registration Notice */}
                {(!employees ||
                  !employees.contact_no ||
                  !addresses?.length ||
                  !bankDetails?.length) && (
                  <div className="border border-amber-300 bg-amber-50/80 p-3 mb-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-5 h-5 text-amber-600 flex-shrink-0" />
                      <div>
                        <span className="text-[12px] font-semibold text-amber-900 mr-2">
                          Incomplete Profile:
                        </span>
                        <span className="text-[12px] text-amber-800">
                          Some registration details are missing. Please complete the registration form.
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        const formUrl = `/employee/upload-documents/${empid}?name=${encodeURIComponent(
                          name || ""
                        )}&email=${encodeURIComponent(email || "")}`;
                        window.open(formUrl, "_blank");
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Complete Form</span>
                    </button>
                  </div>
                )}

                {/* Profile Avatar & Header Card */}
                <div className="border border-gray-200 mb-4 bg-white p-3">
                  <div className="flex items-center gap-4">
                    <div className="flex-shrink-0">
                      {employees?.profile_photo ? (
                        <Image
                          src={`/api/hr/view-document/${empid}?type=profile_photo`}
                          alt="Profile"
                          width={56}
                          height={56}
                          className="w-14 h-14 rounded-full object-cover border border-gray-300"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                            (e.currentTarget.nextElementSibling as HTMLElement).style.display = "flex";
                          }}
                        />
                      ) : null}
                      <div
                        className="w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 border border-gray-300"
                        style={{
                          display: employees?.profile_photo ? "none" : "flex",
                        }}
                      >
                        <User className="w-6 h-6" />
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h2 className="text-[14px] font-semibold text-[#222]">{name}</h2>
                        <p className="text-[12px] text-[#666]">{email}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 text-[11px] font-medium bg-gray-100 text-gray-700 border border-gray-300 rounded">
                          ID: {empid}
                        </span>
                        <span className="px-2.5 py-0.5 text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded capitalize">
                          Role: {user?.rbacRole?.name || user?.role || "N/A"}
                        </span>
                        <span className="px-2.5 py-0.5 text-[11px] font-medium bg-purple-50 text-purple-700 border border-purple-200 rounded capitalize">
                          Type: {user?.employee_type || "N/A"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Personal & Address 2-Column Grid */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
                  {/* Personal Information */}
                  <div className="border border-gray-200">
                    <div className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center px-3">
                      <span className="text-[12px] font-semibold text-[#333]">
                        Personal & Employment Information
                      </span>
                    </div>

                    <div className="bg-white">
                      {/* Employee ID */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Employee ID
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {empid}
                        </div>
                      </div>

                      {/* Name */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Full Name
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {name}
                        </div>
                      </div>

                      {/* Email */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Email Address
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {email}
                        </div>
                      </div>

                      {/* Contact Number */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Contact Number
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {employees?.contact_no || phoneNumber || "N/A"}
                        </div>
                      </div>

                      {/* DOB */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Date of Birth
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {employees?.dob ? new Date(employees.dob as string).toLocaleDateString() : "N/A"}
                        </div>
                      </div>

                      {/* Gender */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Gender
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          {employees?.gender || "N/A"}
                        </div>
                      </div>

                      {/* Position */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Position
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          <div>{user?.position || "N/A"}</div>
                          {canEditEmployee && (
                            <div className="mt-1.5 flex items-center gap-1.5">
                              <select
                                value={position}
                                onChange={(e) => setPosition(e.target.value)}
                                className="px-2 py-1 border border-gray-300 rounded text-[11px] bg-white text-[#333] focus:outline-none focus:border-indigo-500"
                              >
                                <option value="">Select Position</option>
                                {positions.map((pos) => (
                                  <option key={pos.id} value={pos.position_name}>
                                    {pos.position_name}
                                  </option>
                                ))}
                              </select>
                              <button
                                onClick={handlePositionUpdate}
                                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium rounded transition-colors cursor-pointer"
                              >
                                Update
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Employment Type */}
                      <div className="flex min-h-[42px] border-b border-[#ededed]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          Employment Type
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                          <div className="capitalize">{user?.employee_type || "N/A"}</div>
                          {canAssignRoles && (
                            <select
                              value={user?.employee_type || ""}
                              onChange={(e) => handleEmployeeTypeChange(e.target.value)}
                              className="mt-1.5 px-2 py-1 border border-gray-300 rounded text-[11px] bg-white text-[#333] focus:outline-none focus:border-indigo-500"
                            >
                              <option value="" disabled>Change Employment Type</option>
                              <option value="Intern">Intern</option>
                              <option value="Full_time">Full-time</option>
                              <option value="Contractor">Contractor</option>
                            </select>
                          )}
                        </div>
                      </div>

                      {/* User Role */}
                      <div className="flex min-h-[42px]">
                        <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                          User Role
                        </div>
                        <div className="flex-1 px-3 py-2 text-[12px] text-[#222] relative">
                          <div className="capitalize">{user?.rbacRole?.name || user?.role || "N/A"}</div>
                          {hasPerm("employee.edit") && (
                            <div className="mt-1.5 relative max-w-[220px]">
                              <button
                                type="button"
                                onClick={() => setIsRoleDropdownOpen(!isRoleDropdownOpen)}
                                className="w-full flex items-center justify-between px-2.5 py-1 border border-gray-300 rounded bg-white text-left text-[11px] font-medium text-gray-700 hover:bg-gray-50 focus:outline-none cursor-pointer"
                              >
                                <span className="truncate">
                                  {user?.rbacRole?.name || (user?.role ? user.role.toUpperCase() : "Change User Role")}
                                </span>
                                <ChevronDown className={`w-3.5 h-3.5 ml-1 transition-transform ${isRoleDropdownOpen ? "rotate-180" : ""}`} />
                              </button>

                              {isRoleDropdownOpen && (
                                <div className="absolute z-50 mt-1 w-full bg-white border border-gray-200 rounded shadow-md max-h-56 overflow-hidden flex flex-col min-w-[200px]">
                                  <div className="p-1.5 border-b border-gray-100 bg-gray-50 flex items-center gap-1.5">
                                    <Search className="w-3 h-3 text-gray-400 flex-shrink-0" />
                                    <input
                                      type="text"
                                      placeholder="Search role..."
                                      value={roleSearchTerm}
                                      onChange={(e) => setRoleSearchTerm(e.target.value)}
                                      className="w-full text-[11px] bg-transparent focus:outline-none"
                                      autoFocus
                                    />
                                  </div>

                                  <div className="overflow-y-auto max-h-44 divide-y divide-gray-50">
                                    {rolesList.filter((r) =>
                                      r.name.toLowerCase().includes(roleSearchTerm.toLowerCase()) ||
                                      (r.description && r.description.toLowerCase().includes(roleSearchTerm.toLowerCase()))
                                    ).length === 0 ? (
                                      <div className="p-2 text-[11px] text-gray-500 text-center">
                                        No matching roles
                                      </div>
                                    ) : (
                                      rolesList
                                        .filter((r) =>
                                          r.name.toLowerCase().includes(roleSearchTerm.toLowerCase()) ||
                                          (r.description && r.description.toLowerCase().includes(roleSearchTerm.toLowerCase()))
                                        )
                                        .map((r) => (
                                          <button
                                            key={r.id}
                                            type="button"
                                            disabled={isUpdatingRole}
                                            onClick={() => handleSelectRole(r)}
                                            className={`w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-indigo-50 hover:text-indigo-600 transition-colors flex items-center justify-between cursor-pointer ${
                                              user?.roleId === r.id || user?.rbacRole?.name === r.name
                                                ? "bg-indigo-50 font-semibold text-indigo-600"
                                                : "text-gray-700"
                                            }`}
                                          >
                                            <div>
                                              <div className="font-medium">{r.name}</div>
                                              {r.description && (
                                                <div className="text-[10px] text-gray-400 truncate max-w-[170px]">
                                                  {r.description}
                                                </div>
                                              )}
                                            </div>
                                            {(user?.roleId === r.id || user?.rbacRole?.name === r.name) && (
                                              <Check className="w-3 h-3 text-indigo-600 flex-shrink-0" />
                                            )}
                                          </button>
                                        ))
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Address Information */}
                  <div className="border border-gray-200">
                    <div
                      onClick={() => setIsOpen(!isOpen)}
                      className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center justify-between px-3 cursor-pointer select-none"
                    >
                      <span className="text-[12px] font-semibold text-[#333]">
                        Residential Address Information
                      </span>
                      {isOpen ? <ChevronUp size={14} className="text-[#666]" /> : <ChevronDown size={14} className="text-[#666]" />}
                    </div>

                    {isOpen && (
                      <div className="bg-white">
                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Address Line 1
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.address_line1 || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Address Line 2
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.address_line2 || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            City
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.city || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            State
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.state || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            PIN Code
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.pincode || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Country
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {addresses?.[0]?.country || "N/A"}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bank Details */}
                <div className="border border-gray-200 mb-4">
                  <div
                    onClick={() => setIsOpen3(!isOpen3)}
                    className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center justify-between px-3 cursor-pointer select-none"
                  >
                    <span className="text-[12px] font-semibold text-[#333]">
                      Banking & Payment Details
                    </span>
                    {isOpen3 ? <ChevronUp size={14} className="text-[#666]" /> : <ChevronDown size={14} className="text-[#666]" />}
                  </div>

                  {isOpen3 && (
                    <div className="bg-white">
                      <div className="grid grid-cols-1 md:grid-cols-2">
                        <div className="flex min-h-[42px] border-b md:border-r border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Account Holder
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {bankDetails?.[0]?.account_holder_name || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Bank Name
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {bankDetails?.[0]?.bank_name || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b md:border-r border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Branch Name
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {bankDetails?.[0]?.branch_name || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Account Number
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {bankDetails?.[0]?.account_number || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px] border-b md:border-b-0 md:border-r border-[#ededed]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            IFSC Code
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px] text-[#222]">
                            {bankDetails?.[0]?.ifsc_code || "N/A"}
                          </div>
                        </div>

                        <div className="flex min-h-[42px]">
                          <div className="w-[42%] bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-r border-[#ededed]">
                            Checkbook / Passbook
                          </div>
                          <div className="flex-1 px-3 py-2 text-[12px]">
                            <FileDetail
                              label=""
                              file={bankDetails?.[0]?.checkbook_document}
                              documentType="checkbook_document"
                              empid={empid}
                              onResubmit={handleResubmitDocument}
                              onRequestResubmission={handleRequestResubmission}
                              canRequestResubmission={hasResubmissionPermission}
                              isResubmitting={resubmitStates.checkbook_document}
                              userRole={role}
                              resubmitStates={resubmitStates}
                              resubmitReason={resubmitReason}
                              setResubmitReason={setResubmitReason}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Identity & Employment Documents Table */}
                <div className="border border-gray-200 mb-4">
                  <div
                    onClick={() => setIsOpen1(!isOpen1)}
                    className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center justify-between px-3 cursor-pointer select-none"
                  >
                    <span className="text-[12px] font-semibold text-[#333]">
                      Identity & Employment Documents
                    </span>
                    {isOpen1 ? <ChevronUp size={14} className="text-[#666]" /> : <ChevronDown size={14} className="text-[#666]" />}
                  </div>

                  {isOpen1 && (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-[#f3f3f3]">
                            <th className="border-r border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555] w-[22%]">
                              Document Type
                            </th>
                            <th className="border-r border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555] w-[28%]">
                              Document Number / Details
                            </th>
                            <th className="border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555]">
                              File & Verification / Resubmission
                            </th>
                          </tr>
                        </thead>

                        <tbody>
                          <tr className="bg-white">
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333] font-medium">
                              Aadhar Card
                            </td>
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333]">
                              {employees?.aadhar_number || "N/A"}
                            </td>
                            <td className="border-b border-[#ededed] px-3 py-2 text-[12px]">
                              <FileDetail
                                label=""
                                file={employees?.aadhar_card}
                                documentType="aadhar_card"
                                empid={empid}
                                onResubmit={handleResubmitDocument}
                                onRequestResubmission={handleRequestResubmission}
                                canRequestResubmission={hasResubmissionPermission}
                                isResubmitting={resubmitStates.aadhar_card}
                                userRole={role}
                                resubmitStates={resubmitStates}
                                resubmitReason={resubmitReason}
                                setResubmitReason={setResubmitReason}
                              />
                            </td>
                          </tr>

                          <tr className="bg-[#fafafa]">
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333] font-medium">
                              PAN Card
                            </td>
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333]">
                              {employees?.pan_number || "N/A"}
                            </td>
                            <td className="border-b border-[#ededed] px-3 py-2 text-[12px]">
                              <FileDetail
                                label=""
                                file={employees?.pan_card}
                                documentType="pan_card"
                                empid={empid}
                                onResubmit={handleResubmitDocument}
                                onRequestResubmission={handleRequestResubmission}
                                canRequestResubmission={hasResubmissionPermission}
                                isResubmitting={resubmitStates.pan_card}
                                userRole={role}
                                resubmitStates={resubmitStates}
                                resubmitReason={resubmitReason}
                                setResubmitReason={setResubmitReason}
                              />
                            </td>
                          </tr>

                          <tr className="bg-white">
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333] font-medium">
                              Resume
                            </td>
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#666]">
                              Curriculum Vitae
                            </td>
                            <td className="border-b border-[#ededed] px-3 py-2 text-[12px]">
                              <FileDetail
                                label=""
                                file={employees?.resume}
                                documentType="resume"
                                empid={empid}
                                onResubmit={handleResubmitDocument}
                                onRequestResubmission={handleRequestResubmission}
                                canRequestResubmission={hasResubmissionPermission}
                                isResubmitting={resubmitStates.resume}
                                userRole={role}
                                resubmitStates={resubmitStates}
                                resubmitReason={resubmitReason}
                                setResubmitReason={setResubmitReason}
                              />
                            </td>
                          </tr>

                          <tr className="bg-[#fafafa]">
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333] font-medium">
                              Experience Certificate
                            </td>
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#666]">
                              Work History Document
                            </td>
                            <td className="border-b border-[#ededed] px-3 py-2 text-[12px]">
                              <FileDetail
                                label=""
                                file={employees?.experience_certificate}
                                documentType="experience_certificate"
                                empid={empid}
                                onResubmit={handleResubmitDocument}
                                onRequestResubmission={handleRequestResubmission}
                                canRequestResubmission={hasResubmissionPermission}
                                isResubmitting={resubmitStates.experience_certificate}
                                userRole={role}
                                resubmitStates={resubmitStates}
                                resubmitReason={resubmitReason}
                                setResubmitReason={setResubmitReason}
                              />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Education & Qualification Table */}
                <div className="border border-gray-200 mb-4">
                  <div
                    onClick={() => setIsOpen2(!isOpen2)}
                    className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center justify-between px-3 cursor-pointer select-none"
                  >
                    <span className="text-[12px] font-semibold text-[#333]">
                      Education & Qualification
                    </span>
                    {isOpen2 ? <ChevronUp size={14} className="text-[#666]" /> : <ChevronDown size={14} className="text-[#666]" />}
                  </div>

                  {isOpen2 && (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-[#f3f3f3]">
                            <th className="border-r border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555] w-[22%]">
                              Category
                            </th>
                            <th className="border-r border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555] w-[28%]">
                              Qualification Detail
                            </th>
                            <th className="border-b border-[#d5d5d5] px-3 py-2 text-left text-[11px] font-semibold text-[#555]">
                              Certificate Document & Actions
                            </th>
                          </tr>
                        </thead>

                        <tbody>
                          <tr className="bg-white">
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333] font-medium">
                              Highest Qualification
                            </td>
                            <td className="border-r border-b border-[#ededed] px-3 py-2 text-[12px] text-[#333]">
                              {employees?.highest_qualification || "N/A"}
                            </td>
                            <td className="border-b border-[#ededed] px-3 py-2 text-[12px]">
                              <FileDetail
                                label=""
                                file={employees?.education_certificates}
                                documentType="education_certificates"
                                empid={empid}
                                onResubmit={handleResubmitDocument}
                                onRequestResubmission={handleRequestResubmission}
                                canRequestResubmission={hasResubmissionPermission}
                                isResubmitting={resubmitStates.education_certificates}
                                userRole={role}
                                resubmitStates={resubmitStates}
                                resubmitReason={resubmitReason}
                                setResubmitReason={setResubmitReason}
                              />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* System Credentials */}
                {(hasPerm("employee.send_credentials") ||
                  hasPerm("employee.reset_password") ||
                  hasPerm("employee.edit")) && (
                  <div className="border border-gray-200">
                    <div className="h-9 bg-gray-100 border-b border-[#cfcfcf] flex items-center px-3">
                      <span className="text-[12px] font-semibold text-[#333]">
                        System Credentials & Access Management
                      </span>
                    </div>

                    <div className="bg-white p-3">
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        <div className="border border-[#ededed]">
                          <div className="bg-[#fafafa] px-3 py-2 text-[11px] font-medium text-[#555] border-b border-[#ededed]">
                            Employee ID (Login Username)
                          </div>
                          <div className="px-3 py-2.5 text-[12px] text-[#222] font-semibold">
                            {empid}
                          </div>
                        </div>

                        <div className="border border-[#ededed] p-3 flex flex-col justify-center">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-[#555]">
                              Password Management
                            </span>
                            {hasPerm("employee.reset_password") && (
                              <button
                                onClick={handlePasswordReset}
                                disabled={isResetting}
                                className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-[11px] font-medium rounded transition-colors cursor-pointer"
                              >
                                <RefreshCw size={12} className={isResetting ? "animate-spin" : ""} />
                                <span>{isResetting ? "Resetting..." : "Reset Password"}</span>
                              </button>
                            )}
                          </div>

                          {newPassword && (
                            <div className="mt-3 p-2.5 bg-emerald-50 border border-emerald-200 rounded flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium text-emerald-800">
                                  New Password:
                                </span>
                                <span className="font-mono text-[12px] bg-white px-2 py-0.5 rounded border border-emerald-300">
                                  {showPassword ? newPassword : "••••••••"}
                                </span>
                                <button
                                  onClick={() => setShowPassword(!showPassword)}
                                  className="text-emerald-700 hover:text-emerald-900 p-0.5 cursor-pointer"
                                >
                                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(newPassword);
                                    toast.success("Password copied to clipboard!");
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded text-[11px] font-medium cursor-pointer"
                                >
                                  <Copy size={12} />
                                  <span>Copy</span>
                                </button>
                                {hasPerm("employee.send_credentials") && (
                                  <button
                                    onClick={handleSendCredentials}
                                    disabled={isSending}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded text-[11px] font-medium transition-colors cursor-pointer"
                                  >
                                    <Mail size={12} />
                                    <span>{isSending ? "Sending..." : "Send Credentials"}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
                  {showExitForm && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
                      <div className="w-full max-w-lg rounded-lg bg-white shadow-xl">
                        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
                          <div>
                            <h2 className="text-base font-semibold text-gray-900">
                              Request Employee Exit
                            </h2>
                            <p className="mt-1 text-xs text-gray-500">
                              {name} ({empid})
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setShowExitForm(false)}
                            disabled={isSavingExit}
                            className="text-gray-500 hover:text-gray-800 text-xl"
                            aria-label="Close exit form"
                          >
                            ×
                          </button>
                        </div>

                        <div className="space-y-4 p-5">
                          <div>
                            <label className="mb-1 block text-sm font-medium text-gray-700">
                              Exit Date <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="date"
                              value={exitDate}
                              onChange={(e) => setExitDate(e.target.value)}
                              required
                              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-sm font-medium text-gray-700">
                              Reason for Exit <span className="text-red-600">*</span>
                            </label>
                            <textarea
                              value={exitReason}
                              onChange={(e) => setExitReason(e.target.value)}
                              required
                              rows={4}
                              maxLength={2000}
                              placeholder="Enter the reason for employee exit..."
                              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                            />
                          </div>

                          <p className="text-xs text-amber-700">
                            The employee remains active until a user with exit-approval
                            permission approves this request.
                          </p>
                        </div>

                        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-4">
                          <button
                            type="button"
                            onClick={() => setShowExitForm(false)}
                            disabled={isSavingExit}
                            className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                          >
                            Cancel
                          </button>

                          <button
                            type="button"
                            onClick={handleEmployeeExit}
                            disabled={isSavingExit || !exitDate || !exitReason.trim()}
                            className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isSavingExit ? "Submitting..." : "Send for Approval"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  {/* Experience Letter Preview */}
                  {expLetterOpen && (
                    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
                      <div className="w-full max-w-4xl h-[92vh] flex flex-col rounded-xl bg-white shadow-2xl overflow-hidden">
                        {/* Header */}
                        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3 flex-shrink-0">
                          <div className="flex items-center gap-2">
                            <FileText className="w-5 h-5 text-emerald-600" />
                            <div>
                              <h2 className="text-base font-semibold text-gray-900">
                                Experience Letter
                              </h2>
                              <p className="text-xs text-gray-500">
                                {name} ({empid}) — click inside the letter to edit
                              </p>
                            </div>
                            {expLetterDirty && (
                              <span className="ml-2 text-[11px] px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">
                                Unsaved edits
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={expLetterLocked || expLetterSaving || expLetterSending}
                              onClick={resetExpLetterToTemplate}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md ${expLetterLocked || expLetterSaving || expLetterSending
                                  ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                                  : "bg-gray-100 hover:bg-gray-200 text-gray-700"
                                }`}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Reset to template
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpLetterOpen(false)}
                              disabled={expLetterSaving || expLetterSending}
                              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-md disabled:opacity-50"
                              aria-label="Close"
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                        </div>

                        {/* Body — the editable letter */}
                        <div className="flex-1 min-h-0 overflow-y-auto bg-gray-100 px-4 py-4">
                          {!expLetterHydrated ? (
                            <p className="text-center text-sm text-gray-500 py-10">
                              Loading experience letter…
                            </p>
                          ) : (
                            <>
                              <p className="max-w-[21cm] mx-auto mb-2 text-xs text-gray-600">
                                  {expLetterLocked
                                    ? "🔒 This experience letter has already been sent and is read-only."
                                    : "✏️ Click anywhere in the letter below to edit it directly."}
                              </p>
                              <div
                                className="mx-auto bg-white shadow-lg"
                                style={{ maxWidth: "21cm" }}
                              >
                                <div
                                  ref={expLetterRef}
                                  contentEditable={!expLetterLocked}
                                  suppressContentEditableWarning
                                  onInput={handleExpLetterInput}
                                    className={`p-10 outline-none ${expLetterLocked
                                        ? "cursor-default"
                                        : "focus:ring-2 focus:ring-emerald-300 focus:ring-inset"
                                      }`}
                                  style={{
                                    fontFamily: "'Times New Roman', serif",
                                    fontSize: "11pt",
                                    lineHeight: 1.15,
                                    color: "#000",
                                    minHeight: "600px",
                                  }}
                                />
                              </div>
                            </>
                          )}
                        </div>

                        {/* Footer: Cancel / Save / Send Mail */}
                        <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-5 py-3 flex-shrink-0">
                          <button
                            type="button"
                            onClick={handleSaveExperienceLetter}
                            disabled={expLetterSaving || expLetterSending || expLetterLocked}      // ✅
                            className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg disabled:opacity-50 ${expLetterLocked
                                ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                : "bg-indigo-600 hover:bg-indigo-700 text-white"
                              }`}
                          >
                            {expLetterSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                            {expLetterSaving ? "Saving…" : expLetterLocked ? "Locked" : "Save"}
                          </button>

                          <button
                            type="button"
                            onClick={handleDownloadExperienceLetter}
                            disabled={expLetterSaving || expLetterSending || expLetterDownloading}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-gray-800 bg-amber-100 hover:bg-amber-200 rounded-lg disabled:opacity-50"
                          >
                            {expLetterDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                            {expLetterDownloading ? "Preparing…" : "Download"}
                          </button>

                          <button
                            type="button"
                            onClick={handleSendExperienceLetter}
                            disabled={expLetterSaving || expLetterSending || expLetterLocked}      // ✅
                            className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg disabled:opacity-50 ${expLetterLocked
                                ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                : "bg-emerald-600 hover:bg-emerald-700 text-white"
                              }`}
                          >
                            {expLetterSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                            {expLetterSending ? "Sending…" : expLetterLocked ? "Sent" : "Send Mail"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function FileDetail({
  label,
  file,
  documentType,
  empid,
  onResubmit,
  onRequestResubmission,
  canRequestResubmission,
  isResubmitting,
  userRole,
  resubmitStates,
  resubmitReason,
  setResubmitReason,
}: {
  label: string;
  file?: string | null;
  documentType: string;
  empid?: string;
  onResubmit: (documentType: string, file: File) => void;
  onRequestResubmission: (documentType: string, reason: string) => void;
  canRequestResubmission?: boolean;
  isResubmitting?: boolean | string;
  userRole?: string;
  resubmitStates?: Record<string, boolean | string>;
  resubmitReason?: Record<string, string>;
  setResubmitReason: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [showResubmit, setShowResubmit] = useState(false);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleResubmitClick = () => {
    if (selectedFile) {
      onResubmit(documentType, selectedFile);
      setSelectedFile(null);
      setShowResubmit(false);
    }
  };

  const handleRequestResubmission = () => {
    const reason = resubmitReason?.[documentType] || "";

    if (!reason.trim()) {
      toast.error("Please enter a reason");
      return;
    }

    onRequestResubmission(documentType, reason);

    setResubmitReason((prev) => ({
      ...prev,
      [documentType]: "",
    }));
  };

  const isEmployee = userRole?.toLowerCase() === "employee";
  const canInteract = empid && documentType && onResubmit;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {label && <span className="text-[11px] text-[#555] mr-1">{label}</span>}

      {file ? (
        <a
          href={`/api/hr/view-document/${empid}?type=${documentType}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded border border-indigo-200 transition-colors whitespace-nowrap"
        >
          <FileText size={12} />
          <span>View Document</span>
        </a>
      ) : (
        <span className="text-[#888] text-[11px] italic">Not uploaded</span>
      )}

      {canInteract && isEmployee && canRequestResubmission && (
        !showResubmit ? (
          <button
            onClick={() => setShowResubmit(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-orange-100 hover:bg-orange-200 text-orange-700 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload size={12} />
            <span>Resubmit</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <input
              id={`file-${documentType}`}
              type="file"
              onChange={handleFileSelect}
              accept=".pdf,.jpg,.jpeg,.png"
              className="text-[11px] text-gray-500 file:mr-2 file:py-0.5 file:px-2 file:rounded file:border-0 file:text-[11px] file:font-medium file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
            />
            <button
              onClick={handleResubmitClick}
              disabled={!selectedFile || !!isResubmitting}
              className="px-2.5 py-1 text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-400 text-white rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              {isResubmitting ? "Uploading..." : "Upload"}
            </button>
            <button
              onClick={() => {
                setShowResubmit(false);
                setSelectedFile(null);
              }}
              className="px-2 py-1 text-[11px] bg-gray-200 hover:bg-gray-300 text-gray-700 rounded transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )
      )}

      {canInteract && canRequestResubmission && (
        <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
          <input
            type="text"
            value={resubmitReason?.[documentType] || ""}
            onChange={(e) =>
              setResubmitReason((prev) => ({
                ...prev,
                [documentType]: e.target.value,
              }))
            }
            placeholder="Reason for resubmission"
            className="border border-gray-300 rounded px-2 py-1 text-[11px] text-[#222] flex-1 min-w-[130px] focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={handleRequestResubmission}
            disabled={!!isResubmitting || resubmitStates?.[documentType] === "sent"}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              resubmitStates?.[documentType] === "sent"
                ? "bg-emerald-100 text-emerald-700 border border-emerald-300 cursor-default"
                : isResubmitting
                ? "bg-gray-200 text-gray-500 cursor-not-allowed"
                : "bg-red-50 hover:bg-red-100 text-red-700 border border-red-200"
            }`}
          >
            <Upload size={12} />
            <span>
              {resubmitStates?.[documentType] === "sent"
                ? "Request Sent"
                : isResubmitting
                ? "Sending..."
                : "Request Resubmission"}
            </span>
          </button>
        </div>
      )}
    </div>
    
  );
}

export default function ClientPageWrapper({
  canRequestResubmission = false,
}: {
  canRequestResubmission?: boolean;
}) {
  return (
    <Suspense fallback={null}>
      <ViewEmployee canRequestResubmission={canRequestResubmission} />
    </Suspense>
  );
}
