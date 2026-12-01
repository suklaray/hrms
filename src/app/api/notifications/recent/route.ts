import { NextRequest, NextResponse } from "next/server";
import jwt from "jsonwebtoken";
import cookie from "cookie";
import prisma from "@/lib/prisma";
import { formatDateTime, formatLongDate } from "@/utils/dateTime";
import type { DecodedToken } from "@/lib/jwtTypes";

function getDocumentDisplayName(documentType: string) {
  const names: Record<string, string> = {
    aadhar_card: "Aadhar Card",
    pan_card: "PAN Card",
    resume: "Resume",
    experience_certificate: "Experience Certificate",
    education_certificates: "Education Certificates",
    profile_photo: "Profile Photo",
    checkbook_document: "Bank Details Document",
  };
  return names[documentType] || documentType;
}

export async function GET(req: NextRequest, context?: { params?: Promise<any> }) {
  try {
    // Authenticate user
    const cookieHeader = req.headers.get("cookie") || "";
    let cookieToken: string | undefined;
    try {
      cookieToken = cookie.parse(cookieHeader).token;
    } catch { }
    const nextCookieToken = req.cookies.get("token")?.value;
    const searchToken = req.nextUrl.searchParams.get("token") || undefined;
    const authHeader = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

    const token = searchToken || nextCookieToken || cookieToken || authHeader;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || "default_jwt_secret") as DecodedToken;
    const userId = (decoded.empid || decoded.id) as string;

    if (!userId) {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    const notifications: any[] = [];
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const pendingRecruitmentVerifications = await prisma.notifications.findMany({
      where: {
        recipient_type: "user",
        recipient_id: userId,
        type: "recruitment_verification_pending",
        is_read: false,
      },
      orderBy: { created_at: "desc" },
    });

    const appraisalNotifications = await prisma.notifications.findMany({
      where: {
        recipient_type: "user",
        recipient_id: userId,
        type: "appraisal",
        is_read: false,
      },
      orderBy: { created_at: "desc" },
      take: 50,
    });

    appraisalNotifications.forEach((notification) => {
      let metadata: { url?: string } = {};
      try {
        const parsedMetadata = notification.metadata
          ? JSON.parse(notification.metadata)
          : null;
        if (parsedMetadata && typeof parsedMetadata === "object") {
          metadata = parsedMetadata;
        }
      } catch (error) {
        console.error(`Invalid metadata for notification ${notification.id}:`, error);
      }
      notifications.push({
        id: notification.id,
        type: "appraisal",
        status: "pending",
        priority: 1,
        title: notification.title,
        message: notification.message,
        url: metadata.url || "/appraisals/dashboard",
        bgColor: "bg-gradient-to-br from-violet-500 via-purple-500 to-indigo-600",
        borderColor: "border-violet-300/80",
        autoDismiss: false,
        timestamp: notification.created_at.toISOString(),
      });
    });

    pendingRecruitmentVerifications.forEach((notification) => {
      let metadata: { candidateId?: string; url?: string } = {};
      try {
        const parsedMetadata = notification.metadata ? JSON.parse(notification.metadata) : null;
        if (parsedMetadata && typeof parsedMetadata === "object") {
          metadata = parsedMetadata;
        }
      } catch (error) {
        console.error(`Invalid metadata for notification ${notification.id}:`, error);
      }
      notifications.push({
        id: notification.id,
        type: notification.type,
        status: "pending",
        title: notification.title,
        message: notification.message,
        candidateId: metadata.candidateId,
        url: metadata.url,
        bgColor: "bg-gradient-to-br from-amber-400 via-orange-500 to-red-500",
        borderColor: "border-amber-300/80",
        autoDismiss: false,
        timestamp: notification.created_at.toISOString(),
      });
    });

    // Check for recent tasks assigned to this user
    const recentTasks = await prisma.tasks.findMany({
      where: {
        assigned_to: userId,
        created_at: { gte: oneHourAgo },
      },
      include: { creator: { select: { name: true } } },
      orderBy: { created_at: "desc" },
    });

    recentTasks.forEach((task) => {
      notifications.push({
        id: `new-task-${task.id}`,
        type: "task",
        status: "new",
        priority: 1,
        title: "New Task Assigned!",
        message: `📋 You have been assigned a new task: "${task.title}"\n\n👤 Assigned by: ${task.creator.name}\n📅 Deadline: ${formatDateTime(task.deadline)}\n\n📍 View in Task Management`,
        bgColor: "bg-gradient-to-br from-blue-400 via-indigo-500 to-purple-600",
        borderColor: "border-blue-300/80",
        autoDismiss: false,
        timestamp: task.created_at.toISOString(),
      });
    });

    // Check for recent leave status updates
    const recentLeaveUpdates = await prisma.leave_requests.findMany({
      where: {
        empid: userId,
        applied_at: { gte: oneHourAgo },
        status: { in: ["Approved", "Rejected"] },
      },
      orderBy: { applied_at: "desc" },
    });

    recentLeaveUpdates.forEach((leave) => {
      notifications.push({
        id: `leave-${leave.status.toLowerCase()}-${leave.id}`,
        type: "leave",
        status: leave.status.toLowerCase(),
        title: `Leave ${leave.status}!`,
        message:
          leave.status === "Approved"
            ? `🎉 Your leave request has been approved!\n\n📅 From: ${new Date(leave.from_date).toLocaleDateString()}\n📅 To: ${new Date(leave.to_date).toLocaleDateString()}\n📝 Type: ${leave.leave_type}\n\n📍 View details in Leave Management`
            : `😔 Your leave request has been rejected.\n\n📅 From: ${new Date(leave.from_date).toLocaleDateString()}\n📅 To: ${new Date(leave.to_date).toLocaleDateString()}\n📝 Type: ${leave.leave_type}\n\n📍 View details in Leave Management`,
        bgColor:
          leave.status === "Approved"
            ? "bg-gradient-to-br from-green-400 via-emerald-500 to-teal-600"
            : "bg-gradient-to-br from-red-400 via-red-500 to-red-600",
        borderColor:
          leave.status === "Approved" ? "border-green-300/80" : "border-red-300/80",
        autoDismiss: false,
        timestamp: leave.applied_at.toISOString(),
      });
    });

    // Check for recently added holidays from calendar_events
    const recentHolidays = await prisma.calendar_events.findMany({
      where: {
        event_type: "holiday",
        event_date: { gte: now },
        created_at: { gte: oneHourAgo },
        OR: [{ visible_to: "all" }, { visible_to: userId }],
      },
      orderBy: { event_date: "asc" },
    });

    recentHolidays.forEach((event) => {
      notifications.push({
        id: `holiday-${event.id}`,
        type: "holiday",
        status: "upcoming",
        priority: 2,
        title: "🎉 Upcoming Holiday!",
        message: `🏖️ ${event.title}\n\n📅 Date: ${formatLongDate(event.event_date)}${event.description ? `\n\n📝 ${event.description}` : ""}`,
        bgColor: "bg-gradient-to-br from-yellow-400 via-orange-400 to-pink-500",
        borderColor: "border-yellow-300/80",
        autoDismiss: false,
        timestamp: event.created_at?.toISOString(),
      });
    });

    // Check for recent payroll generation
    const recentPayrolls = await prisma.payroll.findMany({
      where: { empid: userId, generated_at: { gte: oneHourAgo } },
      orderBy: { generated_at: "desc" },
    });

    recentPayrolls.forEach((payroll) => {
      const p = payroll as any;
      notifications.push({
        id: `salary-${payroll.id}`,
        type: "payroll",
        status: payroll.status?.toLowerCase() || "generated",
        priority: 1,
        title: "💰 Salary Generated!",
        message: `💵 Your salary for ${payroll.period_name} has been generated.\n\n📊 Status: ${p.status}\n\n📍 Click to check payslip in Payroll section`,
        bgColor: "bg-gradient-to-br from-green-400 via-lime-500 to-emerald-600",
        borderColor: "border-green-300/80",
        autoDismiss: false,
        timestamp: payroll.generated_at.toISOString(),
      });
    });

    // Check for recent document resubmission requests (only pending ones)
    const recentDocumentRequests = await prisma.document_resubmission_requests.findMany({
      where: {
        employee_empid: userId,
        created_at: { gte: oneHourAgo },
        status: "pending",
      },
      orderBy: { created_at: "desc" },
    });

    recentDocumentRequests.forEach((doc) => {
      notifications.push({
        id: `doc-${doc.id}`,
        type: "document",
        status: "pending",
        priority: 1,
        title: "📄 Document Resubmission Required",
        message: `Please upload your ${getDocumentDisplayName(doc.document_type)} again.\n\nReason: ${doc.reason || "Document verification failed"}\n\n📍 Go to Documents Section`,
        bgColor: "bg-gradient-to-br from-orange-400 via-amber-500 to-red-500",
        borderColor: "border-orange-300/80",
        autoDismiss: false,
        timestamp: doc.created_at.toISOString(),
      });
    });

    // Sort notifications by timestamp (newest first)
    notifications.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return NextResponse.json(
      { notifications, count: notifications.length },
      { status: 200 }
    );
  } catch (error) {
    console.error("Notifications error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
