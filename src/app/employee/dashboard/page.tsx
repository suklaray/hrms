"use client";

import { Suspense } from "react";
import { useState, useEffect } from "react";
import { useRouter } from "@/lib/compatRouter";
import Head from "@/lib/compatHead";
import Image from "next/image";
import { Clock, Calendar, User, Mail, Briefcase, TrendingUp, ClipboardList } from "lucide-react";
import { toast } from "react-toastify";
import CalendarSection from "@/Components/CalendarSection";
import { formatLongDate } from "@/utils/dateTime";
import RegularizationCard from "@/Components/RegularizationCard";
import RegularizationModal from "@/Components/RegularizationModal";
import { swalConfirm } from "@/utils/confirmDialog";
import { PERMISSION_KEYS } from "@/lib/rbacPermissions";
import { isSuperAdmin } from "@/lib/rbac";

interface EmployeeStats {
  todayHours: string;
  weekHours: string;
  monthHours: string;
  todayCompletedSeconds: number;
}

export function EmployeeDashboard({ user: propUser, permissions = [] }: any) {
  const [user, setUser] = useState(propUser || null);
  const [isWorking, setIsWorking] = useState(false);
  const [workStartTime, setWorkStartTime] = useState(null);
  const [elapsedTime, setElapsedTime] = useState('00:00:00');
  const [stats, setStats] = useState<EmployeeStats>({
    todayHours: '0.0',
    weekHours: '0.0',
    monthHours: '0.0',
    todayCompletedSeconds: 0,
  });
  const [missedCheckout, setMissedCheckout] = useState(null);
  const [showRegModal, setShowRegModal] = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const router = useRouter();
  const can = (permission) => {
    if (isSuperAdmin(user)) return true;
    return permissions.includes(permission);
  };
  const isAccessEnabled = user?.verified === 'verified' && user?.form_submitted === true;
  console.log('SUPERADMIN DEBUG', {
  id: user?.id,
  empid: user?.empid,
  legacyRole: user?.role,
  roleId: user?.roleId,
  rbacRole: user?.rbacRole,
  rbacRoleType: user?.rbacRole?.type,
  isSuper: isSuperAdmin(user),
  permissionsLen: permissions?.length,
});
  useEffect(() => {
    async function fetchUser() {
      try {
        // Always use propUser for profile data if available (name, email, etc.)
        if (propUser) setUser(propUser);

        // Fetch only attendance state; Redux provides the authenticated user profile.
        const res = await fetch("/api/employee/work-status", { credentials: "include" });
        if (res.status === 401) return router.replace("/login");
        if (!res.ok) { setAttendanceLoading(false); return; }
        const data = await res.json();

        setIsWorking(data.isWorking);
        if (data.isWorking && data.workStartTime) {
          setWorkStartTime(new Date(data.workStartTime));
        } else {
          setWorkStartTime(null);
        }
        setAttendanceLoading(false);

        // Fetch stats — only if user has attendance.my permission
        if (can(PERMISSION_KEYS.ATTENDANCE_MY)) {
          const statsRes = await fetch("/api/employee/stats", { credentials: "include" });
          if (statsRes.ok) {
            const statsData = await statsRes.json();
            setStats({ ...statsData, todayCompletedSeconds: statsData.todayCompletedSeconds || 0 });
          } else {
            toast.error("Failed to fetch dashboard stats");
          }
        }

        // Check missed checkout — only if user has attendance.regularize permission
        if (can(PERMISSION_KEYS.ATTENDANCE_REGULARIZE)) {
          try {
            const missedRes = await fetch('/api/attendance/check-missed-checkout', { credentials: 'include' });
            if (missedRes.ok) {
              const missedData = await missedRes.json();
              if (missedData.hasMissedCheckout) setMissedCheckout(missedData.attendance);
            }
          } catch (e) {
            console.error('Error checking missed checkout:', e);
          }
        }
      } catch (err) {
        console.error("Error fetching user:", err);
        setUser({ error: 'Unable to load profile data' });
      }
    }
    fetchUser();
  }, []);

  // Timer effect - exact same logic as HR attendance
  useEffect(() => {
    let interval;

    if (isWorking && workStartTime) {
      interval = setInterval(() => {
        const now = new Date();
        const checkIn = new Date(workStartTime);

        // Validate checkIn time
        if (isNaN(checkIn.getTime())) {
          setElapsedTime('00:00:00');
          return;
        }

        const currentSessionSeconds = (now.getTime() - checkIn.getTime()) / 1000;
        const completedTime = Number(stats.todayCompletedSeconds) || 0;
        const totalSecondsToday = completedTime + currentSessionSeconds;

        const hours = Math.floor(totalSecondsToday / 3600);
        const minutes = Math.floor((totalSecondsToday % 3600) / 60);
        const seconds = Math.floor(totalSecondsToday % 60);

        setElapsedTime(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
      }, 1000);
    } else {
      // When not working, show completed time for today
      const completedTime = Number(stats.todayCompletedSeconds) || 0;
      const hours = Math.floor(completedTime / 3600);
      const minutes = Math.floor((completedTime % 3600) / 60);
      const seconds = Math.floor(completedTime % 60);
      setElapsedTime(`${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
    }

    return () => clearInterval(interval);
  }, [isWorking, workStartTime, stats.todayCompletedSeconds]);

  const loaderProp = ({ src }) => {
    if (src.startsWith('http://') || src.startsWith('https://')) return src;

    if (!src.startsWith('/')) return `/${src}`;

    return src;
  };

  const handleToggleWork = async () => {
    if (!user || isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (!isWorking) {
        const checkRes = await fetch("/api/attendance/check-missed-checkout", { credentials: "include" });
        const checkData = await checkRes.json();
        if (checkData.hasMissedCheckout) {
          toast.error("Please submit yesterday's attendance regularization before checking in.");
          return;
        }
      }

      if (isWorking) {
        const confirmed = await swalConfirm("Are you sure you want to check out for today?", "Check Out");
        if (!confirmed) return;
      }

      const endpoint = isWorking ? "checkout" : "checkin";
      const res = await fetch(`/api/employee/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const data = await res.json();

      if (res.ok) {
        const [statusRes, statsRes] = await Promise.all([
          fetch("/api/employee/work-status", { credentials: "include" }),
          fetch("/api/employee/stats", { credentials: "include" })
        ]);
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          setIsWorking(statusData.isWorking);
          if (statusData.isWorking && statusData.workStartTime) {
            setWorkStartTime(new Date(statusData.workStartTime));
          } else {
            setWorkStartTime(null);
          }
        }
        if (statsRes.ok) {
          const statsData = await statsRes.json();
          setStats({ ...statsData, todayCompletedSeconds: statsData.todayCompletedSeconds || 0 });
        }
        toast.success(data.message + (data.hours ? ` (Worked: ${data.hours} hrs)` : ""));
      } else {
        toast.error(data.error || "An error occurred.");
      }
    } catch (err) {
      console.error("Work toggle error:", err);
      toast.error("Failed to update work status.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="flex justify-center items-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  if (user.error) {
    return (
      <div className="flex justify-center items-center min-h-screen bg-gray-50">
        <div className="text-center">
          <div className="text-red-500 text-xl mb-4">⚠️</div>
          <h2 className="text-lg font-semibold text-gray-900 mb-2">Unable to Load Dashboard</h2>
          <p className="text-gray-600 mb-4">{user.error}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const quickActions = [
    {
      label: 'Apply Leave',
      description: 'Request time off',
      route: '/leave-request/leave-request',
      permission: PERMISSION_KEYS.LEAVE_REQUEST,
      icon: Calendar,
      color: 'blue',
    },
    {
      label: 'View Attendance',
      description: 'Check your records',
      route: '/attendance/my-attendance',
      permission: PERMISSION_KEYS.ATTENDANCE_MY,
      icon: Clock,
      color: 'green',
    },
    {
      label: 'Update Profile',
      description: 'Edit your details',
      route: '/settings/profile',
      permission: PERMISSION_KEYS.SETTINGS_PROFILE, // always visible
      icon: User,
      color: 'purple',
    },
    {
      label: 'Payslips & Docs',
      description: 'View documents',
      route: '/payslip/my-payslip',
      permission: PERMISSION_KEYS.PAYSLIP_VIEW_OWN,
      icon: Mail,
      color: 'orange',
    },
  ];

  return (
    <>
      {!propUser && (
        <Head>
          <title>Employee Dashboard - HRMS</title>
        </Head>
      )}
      <div className="flex-1 overflow-auto">
        {/* Header */}
        <div className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Employee Dashboard</h1>
              <p className="text-gray-600">Welcome back, {user.name}</p>
            </div>
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2 text-sm text-gray-600">
                <Calendar className="w-4 h-4" />
                <span>{formatLongDate(new Date())}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="p-6">
          {isAccessEnabled ? (
            // Verified User Dashboard
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 items-stretch">
                {/* Work Status Card */}
                <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-100 p-6 h-full">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center space-x-4">
                      <div className="w-16 h-16 bg-indigo-100 rounded-full flex items-center justify-center">
                        <Clock className={`w-8 h-8 ${isWorking ? 'text-green-600' : 'text-gray-400'}`} />
                      </div>
                      <div>
                        <h3 className="text-lg font-semibold text-gray-900">
                          {isWorking ? 'Currently Working' : 'Not Working'}
                        </h3>
                        <p className="text-sm text-gray-600">
                          {isWorking ? 'You are checked in' : 'Click to start your work day'}
                        </p>
                        {isWorking && (
                          <div className="flex items-center mt-2">
                            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse mr-2"></div>
                            <span className="text-lg font-mono font-bold text-green-600">{elapsedTime}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleToggleWork}
                      disabled={attendanceLoading || isSubmitting}
                      className={`relative inline-flex items-center ${(attendanceLoading || isSubmitting) ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} focus:outline-none`}
                    >
                      <div className={`w-40 sm:w-44 h-12 bg-gradient-to-r ${isWorking ? 'from-green-400 to-green-600' : 'from-gray-200 to-gray-300'} rounded-full transition-all duration-500 shadow-inner relative overflow-hidden`}>
                        <div className="absolute inset-0 flex items-center justify-between px-4 text-xs sm:text-sm font-medium">
                          <span className={`transition-all duration-300 whitespace-nowrap ${isWorking ? 'text-white' : 'text-gray-700'}`}>
                            Check In
                          </span>
                          <span className={`transition-all duration-300 whitespace-nowrap ${isWorking ? 'text-white' : 'text-gray-700'}`}>
                            Check Out
                          </span>
                        </div>
                      </div>
                      <div className={`absolute left-1 top-1 w-18 sm:w-20 h-10 bg-white rounded-full shadow-lg transform ${isWorking ? 'translate-x-20 sm:translate-x-22' : 'translate-x-0'} transition-all duration-500 flex items-center justify-center`}>
                        <span className="text-xs font-semibold text-gray-700 whitespace-nowrap">
                          {isWorking ? 'Check Out' : 'Check In'}
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Regularization Card */}
                {can('attendance.regularize') && (
                  <div className="h-full">
                    <RegularizationCard
                      missedCheckout={missedCheckout}
                      onOpenModal={() => setShowRegModal(true)}
                    />
                  </div>
                )}
              </div>

              {can(PERMISSION_KEYS.APPRAISAL_VIEW_OWN) && (
                <button
                  type="button"
                  onClick={() => router.push("/appraisals/dashboard")}
                  className="mb-6 flex w-full items-center justify-between rounded-xl border border-indigo-100 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100">
                      <TrendingUp className="h-6 w-6 text-indigo-600" />
                    </div>
                    <div>
                      <h2 className="font-semibold text-gray-900">Appraisal Dashboard</h2>
                      <p className="mt-1 text-sm text-gray-600">
                        Check your active cycle, deadline, result and acknowledgment status.
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-indigo-700">Open</span>
                </button>
              )}
              {can(PERMISSION_KEYS.APPRAISAL_VIEW_ASSIGNED) && (
                <button
                  type="button"
                  onClick={() => router.push("/appraisals/manager")}
                  className="mb-6 flex w-full items-center justify-between rounded-xl border border-emerald-100 bg-white p-5 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                >
                  <div className="flex items-center gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
                      <ClipboardList className="h-6 w-6 text-emerald-600" />
                    </div>
                    <div>
                      <h2 className="font-semibold text-gray-900">Team Appraisals</h2>
                      <p className="mt-1 text-sm text-gray-600">
                        Review evaluations assigned to you as a manager.
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-emerald-700">Open</span>
                </button>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8">
                {/* Profile Card */}
                <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-100">
                  <div className="p-6 border-b border-gray-100">
                    <h3 className="text-lg font-semibold text-gray-900">Profile Overview</h3>
                    <p className="text-sm text-gray-600">Your personal information</p>
                  </div>
                  <div className="p-6">
                    <div className="flex space-x-6 flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex-shrink-0">
                        <div className="w-24 h-24 relative rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center border-4 border-indigo-200 overflow-hidden">
                          {user?.profile_photo ? (
                            <>
                              <Image
                                src={user.profile_photo}
                                alt="Profile"
                                fill
                                className="w-full h-full object-cover"
                                priority
                                loader={loaderProp}
                                onError={() => setUser({ ...user, profile_photo: null })}
                              />
                              <div className="hidden w-full h-full bg-gradient-to-br from-indigo-500 to-purple-600 items-center justify-center">
                                <span className="text-white font-bold text-2xl">
                                  {user?.name?.charAt(0)?.toUpperCase() || 'U'}
                                </span>
                              </div>
                            </>
                          ) : (
                            <span className="text-white font-bold text-2xl">
                              {user?.name?.charAt(0)?.toUpperCase() || 'U'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex-1 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="flex items-start space-x-3">
                            <User className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="text-sm text-gray-600">Full Name</p>
                              <p className="font-medium text-gray-900 break-words">{user.name}</p>
                            </div>
                          </div>
                          <div className="flex items-start space-x-3">
                            <Mail className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="text-sm text-gray-600">Email</p>
                              <p className="font-medium text-gray-900 break-all text-sm">{user.email}</p>
                            </div>
                          </div>
                          <div className="flex items-start space-x-3">
                            <Briefcase className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="text-sm text-gray-600">Position</p>
                              <p className="font-medium text-gray-900 break-words">{user.position || 'Not specified'}</p>
                            </div>
                          </div>
                          <div className="flex items-start space-x-3">
                            <Briefcase className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
                            <div className="flex-1">
                              <p className="text-sm text-gray-600">Role</p>
                              <p className="font-medium text-gray-900 capitalize break-words">{user.rbacRole.name || 'Employee'}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Stats */}
                <div className="bg-white rounded-xl shadow-sm border border-gray-100">
                  <div className="p-6 border-b border-gray-100">
                    <h3 className="text-lg font-semibold text-gray-900">Quick Stats</h3>
                    <p className="text-sm text-gray-600">Your work summary</p>
                  </div>
                  <div className="p-6 space-y-4">
                    <div className="flex items-center justify-between p-3 bg-blue-50 rounded-lg">
                      <div className="flex items-center space-x-3">
                        <Clock className="w-5 h-5 text-blue-600" />
                        <span className="text-sm font-medium text-blue-900">Todays Hours</span>
                      </div>
                      <span className="text-lg font-bold text-blue-600">{stats.todayHours}h</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-green-50 rounded-lg">
                      <div className="flex items-center space-x-3">
                        <Calendar className="w-5 h-5 text-green-600" />
                        <span className="text-sm font-medium text-green-900">This Week</span>
                      </div>
                      <span className="text-lg font-bold text-green-600">{stats.weekHours}h</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-purple-50 rounded-lg">
                      <div className="flex items-center space-x-3">
                        <TrendingUp className="w-5 h-5 text-purple-600" />
                        <span className="text-sm font-medium text-purple-900">This Month</span>
                      </div>
                      <span className="text-lg font-bold text-purple-600">{stats.monthHours}h</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Calendar and Quick Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
                {/* Calendar Section */}
                {(can(PERMISSION_KEYS.CALENDAR_VIEW) ||
                  can(PERMISSION_KEYS.CALENDAR_MANAGE)) && (
                    <CalendarSection />
                  )}
                {/* Quick Actions */}
                <div className="bg-white rounded-xl shadow-sm border border-gray-100">
                  <div className="p-6 border-b border-gray-100">
                    <h3 className="text-lg font-semibold text-gray-900">Quick Actions</h3>
                    <p className="text-sm text-gray-600">Common tasks and shortcuts</p>
                  </div>
                  <div className="p-6">
                    <div className="grid grid-cols-1 gap-4">
                      {quickActions
                        .filter(action => action.permission === null || can(action.permission))
                        .map(({ label, description, route, icon: Icon, color }) => (
                          <button
                            key={label}
                            onClick={() => router.push(route)}
                            className={`p-4 bg-${color}-50 hover:bg-${color}-100 rounded-lg transition-colors border border-${color}-200 text-left cursor-pointer`}
                          >
                            <div className="flex items-center space-x-3">
                              <Icon className={`w-5 h-5 text-${color}-600`} />
                              <div>
                                <p className={`font-medium text-${color}-900`}>{label}</p>
                                <p className={`text-sm text-${color}-600`}>{description}</p>
                              </div>
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : (
            // Unverified User - Profile Completion Card
            <div className="flex justify-center items-center min-h-[60vh]">
              <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-8 max-w-md w-full text-center">
                <div className="w-16 h-16 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <User className="w-8 h-8 text-yellow-600" />
                </div>
                <h2 className="text-xl font-semibold text-gray-900 mb-2">Complete Your Profile</h2>
                <p className="text-gray-600 mb-6">
                  Please complete your profile verification and form submission to access all HRMS features.
                </p>
                <button
                  onClick={() => router.push('/settings/profile')}
                  className="w-full bg-blue-600 text-white py-3 px-4 rounded-lg hover:bg-blue-700 transition-colors font-medium cursor-pointer"
                >
                  Complete Profile Setup
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Regularization Modal */}
      {showRegModal && missedCheckout && (
        <RegularizationModal
          attendance={missedCheckout}
          onClose={() => setShowRegModal(false)}
          onSubmitted={() => { setShowRegModal(false); setMissedCheckout(null); }}
        />
      )}
    </>
  );
}

export default function PageWrapper(props: any) {
  return (
    <Suspense fallback={null}>
      <EmployeeDashboard {...props} />
    </Suspense>
  );
}
