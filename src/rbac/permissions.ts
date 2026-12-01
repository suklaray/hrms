/**
 * Central Canonical Permission Registry
 *
 * Source of truth for all application capabilities.
 * Developers define permissions here. The database stores role assignments.
 */

export interface PermissionDefinition {
  key: string;
  name: string;
  description: string;
  module: string;
  action: string;
  isSystem?: boolean;
  isActive?: boolean;
}

/**
 * Grouped Canonical Permission Constants
 * Use PERMISSIONS.<MODULE>.<ACTION> across the application.
 */
export const PERMISSIONS = {
  DASHBOARD: {
    VIEW: "dashboard.view",
  },

  EMPLOYEE: {
    VIEW: "employee.view",
    CREATE: "employee.create",
    EDIT: "employee.edit",
    DELETE: "employee.delete",
    VERIFY: "employee.verify",
    SEND_CREDENTIALS: "employee.send_credentials",
    RESET_PASSWORD: "employee.reset_password",
    EXPORT: "employee.export",
    EXIT: "employee.exit_employee",
    EXIT_APPROVE: "employee.exit_approve",
  },

  ATTENDANCE: {
    VIEW: "attendance.view",
    EDIT: "attendance.edit",
    ANALYTICS: "attendance.analytics",
    MY: "attendance.my",
    REGULARIZE: "attendance.regularize",
    REGULARIZE_APPROVE: "attendance.regularize_approve",
  },

  LEAVE: {
    VIEW: "leave.view",
    VIEW_PENDING: "leave.view_pending",
    VIEW_HISTORY: "leave.view_history",
    APPROVE: "leave.approve",
    CANCEL: "leave.cancel",
    REQUEST: "leave.request",
    VIEW_OWN: "leave.view_own",
    VIEW_LEAVE_TYPES: "leave.view_types",
    CREATE_TYPE: "leave.create_type",
    EDIT_TYPE: "leave.edit_type",
    DELETE_TYPE: "leave.delete_type",
  },

  PAYROLL: {
    VIEW: "payroll.view",
    GENERATE: "payroll.generate",
    EDIT: "payroll.edit",
    CHANGE_STATUS: "payroll.change_status",
  },

  PAYSLIP: {
    VIEW: "payslip.view",
    GENERATE: "payslip.generate",
    INITIATE: "payslip.initiate",
    DISBURSED: "payslip.disbursed",
    VIEW_OWN: "payslip.view_own",
    GENERATE_FNF_SETTLEMENT: "payslip.generate_fnf_settlement",
    GENERATE_EXPERIENCE_LETTER:"payslip.generate_experience_letter"
  },

  RECRUITMENT: {
    VIEW: "recruitment.view",
    CREATE: "recruitment.create",
    EDIT: "recruitment.edit",
    DELETE: "recruitment.delete",
    UPDATE_STATUS: "recruitment.update_status",
    VERIFY_CANDIDATE: "recruitment.verify_candidate",
    SEND_MAIL: "recruitment.send_mail",
    CONVERT_EMPLOYEE: "recruitment.convert_employee",
    APPLICATIONS_VIEW: "recruitment.applications_view",
    ANALYTICS: "recruitment.analytics",
    GENERATE_OFFER_LETTER: "recruitment.generate_offer_letter",
    APPROVE_OFFER_LETTER: "recruitment.approve_offer_letter",
  },

  JD: {
    VIEW: "jd.view",
    CREATE: "jd.create",
    PUBLISH: "jd.publish",
    EDIT: "jd.edit",
    CLOSE: "jd.close",
    ANALYZE: "jd.analyze",
  },

  JOB_APPLICATION: {
    VIEW: "job_application.view",
    PARSE: "job_application.parse",
    SHORTLIST: "job_application.shortlist",
    REJECT: "job_application.reject",
    SCHEDULE: "job_application.schedule",
  },

  RESUME: {
    PARSE: "resume.parse",
    DOWNLOAD: "resume.download",
  },

  CANDIDATE: {
    RANK_VIEW: "candidate.rank_view",
    COMPATIBILITY_VIEW: "candidate.compatibility_view",
  },

  COMPLIANCE: {
    VIEW: "compliance.view",
    VIEW_DOCUMENTS: "compliance.view_documents",
    REQUEST_RESUBMISSION: "compliance.request_resubmission",
  },

  TASK: {
    VIEW: "task.view",
    CREATE: "task.create",
    EDIT: "task.edit",
    DELETE: "task.delete",
    MY: "task.my",
    UPDATE_STATUS: "task.update_status",
  },

  REPORT: {
    VIEW: "report.view",
    VIEW_OWN: "report.view_own",
    SUBMIT: "report.submit",
  },

  APPRAISAL: {
    VIEW_OWN: "appraisal.view_own",
    SUBMIT_SELF: "appraisal.submit_self",
    VIEW_ASSIGNED: "appraisal.view_assigned",
    REVIEW_ASSIGNED: "appraisal.review_assigned",
    REVIEW_DEPARTMENT: "appraisal.review_department",
    REVIEW_HR: "appraisal.review_hr",
    FINAL_APPROVE: "appraisal.final_approve",
    RECOMMEND_INCREMENT: "appraisal.recommend_increment",
    RECOMMEND_PROMOTION: "appraisal.recommend_promotion",
    VIEW_REPORTS: "appraisal.view_reports",
    VIEW_HISTORY: "appraisal.view_history",
    MANAGE_CYCLES: "appraisal.manage_cycles",
    MANAGE_TEMPLATES: "appraisal.manage_templates",
    APPROVE_CYCLE: "appraisal.approve_cycle",
    APPROVE: "appraisal.approve",
    CALIBRATE: "appraisal.calibrate",
    VIEW_COMPENSATION: "appraisal.view_compensation",
    MANAGE_PAYROLL_HANDOFF: "appraisal.manage_payroll_handoff",
    ACKNOWLEDGE: "appraisal.acknowledge",
    DOWNLOAD_DOCUMENT: "appraisal.download_document",
    MANAGE_PIP: "appraisal.manage_pip",
    ADD_EVIDENCE: "appraisal.add_evidence",
    SEND_FOR_ACKNOWLEDGMENT:"appraisal.send_for_acknowledgment",
    APPRAISAL_VIEW_DISPUTED: "appraisal.view_disputed",
  },

  CALENDAR: {
    VIEW: "calendar.view",
    MANAGE: "calendar.manage",
    CREATE: "calendar.create",
    EDIT: "calendar.edit",
    DELETE: "calendar.delete",
    DOWNLOAD_HOLIDAYS: "calendar.download_holidays",
    DOWNLOAD_EVENTS: "calendar.download_events",
  },

  CUSTOMER: {
    VIEW: "customer.view",
    DELETE: "customer.delete",
  },

  NOTIFICATION: {
    VIEW: "notification.view",
  },

  DOCUMENT: {
    SUBMIT: "document.submit",
    VIEW_OWN: "document.view_own",
  },

  SETTINGS: {
    PROFILE: "settings.profile",
    CHANGE_PASSWORD: "settings.change_password",
    POSITION_VIEW: "settings.position_view",
    POSITION_MANAGE: "settings.position_manage",
    EMPLOYEE_TYPES_MANAGE: "settings.employee_types_manage",
    POSITION_CREATE: "settings.position_create",
    POSITION_EDIT: "settings.position_edit",
    POSITION_DELETE: "settings.position_delete",
    POSITION_ASSIGN: "settings.position_assign",
    DEPARTMENT_VIEW: "settings.department_view",
    DEPARTMENT_CREATE: "settings.department_create",
    DEPARTMENT_EDIT: "settings.department_edit",
    DEPARTMENT_DELETE: "settings.department_delete",
    ROLE_VIEW: "settings.role_view",
    ROLE_CREATE: "settings.role_create",
    ROLE_EDIT: "settings.role_edit",
    ROLE_DELETE: "settings.role_delete",
    BOT: "settings.bot",
    BOT_UPLOAD: "settings.bot_upload",
    BOT_DELETE: "settings.bot_delete",
    MANAGE: "settings.manage",
  },

  RBAC: {
    PERMISSION_VIEW: "rbac.permission_view",
    ROLE_MANAGE: "rbac.role_manage",
    ROLE_ASSIGN: "rbac.role_assign",
    ROLE_PERMISSION_ASSIGN: "rbac.role_permission_assign",
  },

  AUDIT: {
    VIEW: "audit.view",
    UPDATE_STATUS: "audit.update_status",
    EXPORT: "audit.export",
  },
} as const;

export type PermissionKey =
  | (typeof PERMISSIONS)[keyof typeof PERMISSIONS][keyof (typeof PERMISSIONS)[keyof typeof PERMISSIONS]]
  | string;

/**
 * Detailed Metadata for Each Permission Definition
 */
export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // Dashboard
  {
    key: PERMISSIONS.DASHBOARD.VIEW,
    name: "View Dashboard",
    description: "Access the main dashboard and organizational overview statistics",
    module: "dashboard",
    action: "view",
  },

  // Employee Management
  {
    key: PERMISSIONS.EMPLOYEE.VIEW,
    name: "View Employees",
    description: "View employee list and individual employee profiles",
    module: "employee",
    action: "view",
  },
  {
    key: PERMISSIONS.EMPLOYEE.CREATE,
    name: "Create Employee",
    description: "Register new employees into the system",
    module: "employee",
    action: "create",
  },
  {
    key: PERMISSIONS.EMPLOYEE.EDIT,
    name: "Edit Employee",
    description: "Edit employee details, role, position, and type",
    module: "employee",
    action: "edit",
  },
  {
    key: PERMISSIONS.EMPLOYEE.DELETE,
    name: "Delete Employee",
    description: "Remove employees from the system",
    module: "employee",
    action: "delete",
  },
  {
    key: PERMISSIONS.EMPLOYEE.VERIFY,
    name: "Verify Employee",
    description: "Mark employees as verified after document review",
    module: "employee",
    action: "verify",
  },
  {
    key: PERMISSIONS.EMPLOYEE.SEND_CREDENTIALS,
    name: "Send Employee Credentials",
    description: "Send login credentials to employees via email",
    module: "employee",
    action: "send_credentials",
  },
  {
    key: PERMISSIONS.EMPLOYEE.RESET_PASSWORD,
    name: "Reset Employee Password",
    description: "Reset an employee account password",
    module: "employee",
    action: "reset_password",
  },
  {
    key: PERMISSIONS.EMPLOYEE.EXPORT,
    name: "Export Employee List to Excel",
    description: "Download the employee list as an Excel spreadsheet",
    module: "employee",
    action: "export_excel",
  },
  {
    key: PERMISSIONS.EMPLOYEE.EXIT,
    name: "Exit Employee",
    description: "Submit employee exit requests for approval",
    module: "employee",
    action: "exit_employee",
  },
  {
    key: PERMISSIONS.EMPLOYEE.EXIT_APPROVE,
    name: "Approve Employee Exit",
    description: "Approve or reject employee exit requests",
    module: "employee",
    action: "exit_approve",
  },
  // Attendance
  {
    key: PERMISSIONS.ATTENDANCE.VIEW,
    name: "View Attendance",
    description: "View attendance records of all employees",
    module: "attendance",
    action: "view",
  },
  {
    key: PERMISSIONS.ATTENDANCE.EDIT,
    name: "Edit Attendance",
    description: "Manually edit or correct attendance records",
    module: "attendance",
    action: "edit",
  },
  {
    key: PERMISSIONS.ATTENDANCE.ANALYTICS,
    name: "Attendance Analytics",
    description: "View attendance analytics, trends, charts, and reports",
    module: "attendance",
    action: "analytics",
  },
  {
    key: PERMISSIONS.ATTENDANCE.MY,
    name: "View My Attendance",
    description: "View own attendance logs and status",
    module: "attendance",
    action: "my",
  },
  {
    key: PERMISSIONS.ATTENDANCE.REGULARIZE,
    name: "Regularize Attendance",
    description: "Submit attendance regularization requests for missed check-ins",
    module: "attendance",
    action: "regularize",
  },
  {
    key: PERMISSIONS.ATTENDANCE.REGULARIZE_APPROVE,
    name: "Approve Attendance Regularization",
    description: "Review, approve, or reject attendance regularization requests",
    module: "attendance",
    action: "regularize_approve",
  },

  // Leave
  {
    key: PERMISSIONS.LEAVE.VIEW,
    name: "View Leave Requests",
    description: "View all employee leave requests across the organisation",
    module: "leave",
    action: "view",
  },
  {
    key: PERMISSIONS.LEAVE.VIEW_PENDING,
    name: "View Pending Leave Requests",
    description: "View pending employee leave requests",
    module: "leave",
    action: "view_pending",
  },
  {
    key: PERMISSIONS.LEAVE.VIEW_HISTORY,
    name: "View Leave Request History",
    description: "View all employee leave request history",
    module: "leave",
    action: "view_history",
  },
  {
    key: PERMISSIONS.LEAVE.APPROVE,
    name: "Approve Leave",
    description: "Approve or reject employee leave requests",
    module: "leave",
    action: "approve",
  },
  {
    key: PERMISSIONS.LEAVE.CANCEL,
    name: "Cancel Leave",
    description: "Employee can cancel there own leave requests",
    module: "leave",
    action: "cancel",
  },
  {
    key: PERMISSIONS.LEAVE.REQUEST,
    name: "Request Leave",
    description: "Submit own leave request",
    module: "leave",
    action: "request",
  },
  {
    key: PERMISSIONS.LEAVE.VIEW_OWN,
    name: "View Own Leave",
    description: "View own leave requests and leave balances",
    module: "leave",
    action: "view_own",
  },
  {
    key: PERMISSIONS.LEAVE.VIEW_LEAVE_TYPES,
    name: "View Leave Types",
    description: "View available leave types and their configurations",
    module: "leave",
    action: "view_types",
  },
  {
    key: PERMISSIONS.LEAVE.CREATE_TYPE,
    name: "Create Leave Type",
    description: "Create leave types and configure their initial quotas",
    module: "leave",
    action: "create_type",
  },
  {
    key: PERMISSIONS.LEAVE.EDIT_TYPE,
    name: "Edit Leave Type",
    description: "Edit existing leave types and their quotas",
    module: "leave",
    action: "edit_type",
  },
  {
    key: PERMISSIONS.LEAVE.DELETE_TYPE,
    name: "Delete Leave Type",
    description: "Delete leave types",
    module: "leave",
    action: "delete_type",
  },

  // Payroll
  {
    key: PERMISSIONS.PAYROLL.VIEW,
    name: "View Payroll",
    description: "View payroll records, configurations, and summaries for employees",
    module: "payroll",
    action: "view",
  },
  {
    key: PERMISSIONS.PAYROLL.GENERATE,
    name: "Generate Payroll",
    description: "Generate monthly payroll, execute calculations, and prepare payslips",
    module: "payroll",
    action: "generate",
  },
  {
    key: PERMISSIONS.PAYROLL.EDIT,
    name: "Edit Payroll",
    description: "Edit existing payroll entries and adjustments",
    module: "payroll",
    action: "edit",
  },
  {
    key: PERMISSIONS.PAYROLL.CHANGE_STATUS,
    name: "Change Payroll Status",
    description: "Change payroll status",
    module: "payroll",
    action: "change_status",
  },

  // Payslip
  {
    key: PERMISSIONS.PAYSLIP.VIEW,
    name: "View Payslips",
    description: "View and download own payslips and compensation summaries",
    module: "payslip",
    action: "view",
  },
  {
    key: PERMISSIONS.PAYSLIP.GENERATE,
    name: "Generate Payslip",
    description: "Generate payslips",
    module: "payslip",
    action: "generate",
  },
  {
    key: PERMISSIONS.PAYSLIP.VIEW_OWN,
    name: "View Own Payslip",
    description: "View own payslip",
    module: "payslip",
    action: "view_own",
  },
  {
    key: PERMISSIONS.PAYSLIP.INITIATE,
    name: "Initiate Payslip",
    description: "Initiate payslip",
    module: "payslip",
    action: "initiate",
  },
  {
    key: PERMISSIONS.PAYSLIP.DISBURSED,
    name: "Disbursed Payslip",
    description: "Disbursed payslip",
    module: "payslip",
    action: "disbursed",
  },
  {
   key:PERMISSIONS.PAYSLIP.GENERATE_FNF_SETTLEMENT,
   name:"Full and Final Settlement",
   description:"Generate full and final settlement statements",
   module:"payslip",
   action:"generate_fnf_settlement",
  },
  {
   key:PERMISSIONS.PAYSLIP.GENERATE_EXPERIENCE_LETTER,
   name:"Experience Letter",
   description:"Generate Experience Letter",
   module:"payslip",
   action:"generate_experience_letter",
  },

  // Recruitment
  {
    key: PERMISSIONS.RECRUITMENT.VIEW,
    name: "View Recruitment",
    description: "View the recruitment pipeline, candidate applications, and job listings",
    module: "recruitment",
    action: "view",
  },
  {
    key: PERMISSIONS.RECRUITMENT.CREATE,
    name: "Create Candidate",
    description: "Add new candidates into the recruitment pipeline",
    module: "recruitment",
    action: "create",
  },
  {
    key: PERMISSIONS.RECRUITMENT.EDIT,
    name: "Edit Candidate",
    description: "Edit candidate details, interview stages, and notes",
    module: "recruitment",
    action: "edit",
  },
  {
    key: PERMISSIONS.RECRUITMENT.DELETE,
    name: "Delete Candidate",
    description: "Remove candidates from the recruitment database",
    module: "recruitment",
    action: "delete",
  },
  {
    key: PERMISSIONS.RECRUITMENT.UPDATE_STATUS,
    name: "Update Candidate Status",
    description: "Update recruitment status of candidates (e.g. Selected, Rejected)",
    module: "recruitment",
    action: "update_status",
  },
  {
    key: PERMISSIONS.RECRUITMENT.VERIFY_CANDIDATE,
    name: "Verify Candidate",
    description: "Verify candidate details in the recruitment pipeline",
    module: "recruitment",
    action: "verify_candidate",
  },
  {
    key: PERMISSIONS.RECRUITMENT.SEND_MAIL,
    name: "Send Recruitment Mail",
    description: "Send interview invitation, form links, and update emails to candidates",
    module: "recruitment",
    action: "send_mail",
  },
  {
    key: PERMISSIONS.RECRUITMENT.CONVERT_EMPLOYEE,
    name: "Convert Candidate to Employee",
    description: "Convert a selected candidate into an active employee record",
    module: "recruitment",
    action: "convert_employee",
  },
  {
    key: PERMISSIONS.RECRUITMENT.APPLICATIONS_VIEW,
    name: "View Job Applications",
    description: "View submitted job applications and incoming resumes",
    module: "recruitment",
    action: "applications_view",
  },
  {
    key: PERMISSIONS.RECRUITMENT.ANALYTICS,
    name: "Recruitment Analytics",
    description: "View recruitment metrics, hiring funnels, and pipeline analytics",
    module: "recruitment",
    action: "analytics",
  },
  {
    key: PERMISSIONS.RECRUITMENT.GENERATE_OFFER_LETTER,
    name: "Generate Offer Letter",
    description: "Generate and download offer letters for candidates",
    module: "recruitment",
    action: "generate_offer_letter",
  },
  {
    key: PERMISSIONS.RECRUITMENT.APPROVE_OFFER_LETTER,
    name: "Approve Offer Letter",
    description: "Review, approve, or reject offer letters before they are sent",
    module: "recruitment",
    action: "approve_offer_letter",
  },
  // Job Descriptions (JD)
  {
    key: PERMISSIONS.JD.VIEW,
    name: "View Job Descriptions",
    description: "View job description listings and individual JD details",
    module: "jd",
    action: "view",
  },
  {
    key: PERMISSIONS.JD.CREATE,
    name: "Create Job Description",
    description: "Create new job descriptions with role details and requirements",
    module: "jd",
    action: "create",
  },
  {
    key: PERMISSIONS.JD.PUBLISH,
    name: "Publish Job Description",
    description: "Publish new or existing job descriptions",
    module: "jd",
    action: "publish",
  },
  {
    key: PERMISSIONS.JD.EDIT,
    name: "Edit Job Description",
    description: "Edit existing job descriptions, requirements, and details",
    module: "jd",
    action: "edit",
  },
  {
    key: PERMISSIONS.JD.CLOSE,
    name: "Close Job Description",
    description: "Close or archive a job description to stop accepting applications",
    module: "jd",
    action: "close",
  },
  {
    key: PERMISSIONS.JD.ANALYZE,
    name: "Analyze Job Description",
    description: "Run AI analysis on a JD to extract skills, keywords, and match criteria",
    module: "jd",
    action: "analyze",
  },

  // Job Applications
  {
    key: PERMISSIONS.JOB_APPLICATION.VIEW,
    name: "View Job Applications",
    description: "View submitted job applications and candidate submissions",
    module: "job_application",
    action: "view",
  },
  {
    key: PERMISSIONS.JOB_APPLICATION.PARSE,
    name: "Parse Job Application",
    description: "Parse resumes attached to job applications to extract structured data",
    module: "job_application",
    action: "parse",
  },
  {
    key: PERMISSIONS.JOB_APPLICATION.SHORTLIST,
    name: "Shortlist Job Application",
    description: "Move applications to the shortlisted stage for further review",
    module: "job_application",
    action: "shortlist",
  },
  {
    key: PERMISSIONS.JOB_APPLICATION.REJECT,
    name: "Reject Job Application",
    description: "Reject job applications and mark candidates as not moving forward",
    module: "job_application",
    action: "reject",
  },
  {
    key: PERMISSIONS.JOB_APPLICATION.SCHEDULE,
    name: "Schedule Interview",
    description: "Schedule interviews and send calendar invites to applicants",
    module: "job_application",
    action: "schedule",
  },

  // Resume
  {
    key: PERMISSIONS.RESUME.PARSE,
    name: "Parse Resume",
    description: "Parse resumes to extract skills, experience, and education data",
    module: "resume",
    action: "parse",
  },
  {
    key: PERMISSIONS.RESUME.DOWNLOAD,
    name: "Download Resume",
    description: "Download candidate resumes and attachments",
    module: "resume",
    action: "download",
  },

  // Candidate Intelligence
  {
    key: PERMISSIONS.CANDIDATE.RANK_VIEW,
    name: "View Candidate Ranking",
    description: "View ranked ordering of candidates based on parsed and analyzed data",
    module: "candidate",
    action: "rank_view",
  },
  {
    key: PERMISSIONS.CANDIDATE.COMPATIBILITY_VIEW,
    name: "View Candidate Compatibility",
    description: "View candidate-to-JD match score and compatibility insights",
    module: "candidate",
    action: "compatibility_view",
  },
  // Compliance
  {
    key: PERMISSIONS.COMPLIANCE.VIEW,
    name: "View Compliance",
    description: "View employee compliance status, checklists, and expiry dates",
    module: "compliance",
    action: "view",
  },
  {
    key: PERMISSIONS.COMPLIANCE.VIEW_DOCUMENTS,
    name: "View Compliance Documents",
    description: "View and download compliance and onboarding documents",
    module: "compliance",
    action: "view_documents",
  },
  {
    key: PERMISSIONS.COMPLIANCE.REQUEST_RESUBMISSION,
    name: "Request Document Resubmission",
    description: "Request an employee to resubmit rejected or expired documents",
    module: "compliance",
    action: "request_resubmission",
  },

  // Task Management
  {
    key: PERMISSIONS.TASK.VIEW,
    name: "View Tasks",
    description: "View all tasks assigned across the organisation",
    module: "task",
    action: "view",
  },
  {
    key: PERMISSIONS.TASK.CREATE,
    name: "Create Task",
    description: "Create and assign tasks to employees",
    module: "task",
    action: "create",
  },
  {
    key: PERMISSIONS.TASK.EDIT,
    name: "Edit Task",
    description: "Edit existing task descriptions, deadlines, and assignees",
    module: "task",
    action: "edit",
  },
  {
    key: PERMISSIONS.TASK.DELETE,
    name: "Delete Task",
    description: "Delete tasks from the system",
    module: "task",
    action: "delete",
  },
  {
    key: PERMISSIONS.TASK.MY,
    name: "View My Tasks",
    description: "View and update status of own assigned tasks",
    module: "task",
    action: "my",
  },
  {
    key: PERMISSIONS.TASK.UPDATE_STATUS,
    name: "Update Task Status",
    description: "Update progress or completion status of tasks",
    module: "task",
    action: "update_status",
  },

  // Reports
  {
    key: PERMISSIONS.REPORT.VIEW,
    name: "View Daily Reports",
    description: "View daily work reports submitted by employees",
    module: "report",
    action: "view",
  },
  {
    key: PERMISSIONS.REPORT.VIEW_OWN,
    name: "View Own Daily Reports",
    description: "View your own daily work report history",
    module: "report",
    action: "view_own",
  },
  {
    key: PERMISSIONS.REPORT.SUBMIT,
    name: "Submit Daily Report",
    description: "Submit own daily work report",
    module: "report",
    action: "submit",
  },

  // Employee Appraisal
  {
    key: PERMISSIONS.APPRAISAL.VIEW_OWN,
    name: "View Own Appraisals",
    description: "View own appraisal records and workflow status",
    module: "appraisal",
    action: "view_own",
  },
  {
    key: PERMISSIONS.APPRAISAL.SUBMIT_SELF,
    name: "Submit Self-Assessment",
    description: "Complete and submit own appraisal self-assessment",
    module: "appraisal",
    action: "submit_self",
  },
  {
    key: PERMISSIONS.APPRAISAL.VIEW_ASSIGNED,
    name: "View Assigned Appraisals",
    description: "View appraisals assigned to the current reviewer",
    module: "appraisal",
    action: "view_assigned",
  },
  {
    key: PERMISSIONS.APPRAISAL.REVIEW_ASSIGNED,
    name: "Review Assigned Appraisals",
    description: "Complete manager assessments for explicitly assigned employees",
    module: "appraisal",
    action: "review_assigned",
  },
  {
    key: PERMISSIONS.APPRAISAL.REVIEW_DEPARTMENT,
    name: "Review Department Appraisals",
    description: "Review appraisals at the department-head approval stage",
    module: "appraisal",
    action: "review_department",
  },
  {
    key: PERMISSIONS.APPRAISAL.REVIEW_HR,
    name: "Review Appraisals as HR",
    description: "Review appraisals at the HR approval stage",
    module: "appraisal",
    action: "review_hr",
  },
  {
    key: PERMISSIONS.APPRAISAL.FINAL_APPROVE,
    name: "Final Approval of Appraisals",
    description: "Perform final management approval of appraisals",
    module: "appraisal",
    action: "final_approve",
  },
  {
    key: PERMISSIONS.APPRAISAL.SEND_FOR_ACKNOWLEDGMENT,
    name: "Send Appraisal for Acknowledgment from Employee",
    description: "Send finalized appraisal to employee for acknowledgment",
    module: "appraisal",
    action: "send_for_acknowledgment",
  },
  {
    key: PERMISSIONS.APPRAISAL.RECOMMEND_INCREMENT,
    name: "Recommend Salary Increments",
    description: "Add appraisal-related salary increment recommendations",
    module: "appraisal",
    action: "recommend_increment",
  },
  {
    key: PERMISSIONS.APPRAISAL.RECOMMEND_PROMOTION,
    name: "Recommend Promotions",
    description: "Add appraisal-related promotion recommendations",
    module: "appraisal",
    action: "recommend_promotion",
  },
  {
    key: PERMISSIONS.APPRAISAL.VIEW_REPORTS,
    name: "View Appraisal Reports",
    description: "View company-scoped appraisal reports",
    module: "appraisal",
    action: "view_reports",
  },
  {
    key: PERMISSIONS.APPRAISAL.VIEW_HISTORY,
    name: "View Appraisal History",
    description: "View authorized appraisal approval and audit history",
    module: "appraisal",
    action: "view_history",
  },
  {
    key: PERMISSIONS.APPRAISAL.MANAGE_CYCLES,
    name: "Manage Appraisal Cycles",
    description: "Create and manage company appraisal cycles and assignments",
    module: "appraisal",
    action: "manage_cycles",
  },
  {
    key: PERMISSIONS.APPRAISAL.MANAGE_TEMPLATES,
    name: "Manage Appraisal Templates",
    description: "Create and manage appraisal templates, KPIs, weights, and rating scales",
    module: "appraisal",
    action: "manage_templates",
  },
  {
    key: PERMISSIONS.APPRAISAL.APPROVE_CYCLE,
    name: "Approve Appraisal Cycles",
    description: "Approve or reject appraisal cycles submitted for approval before they are published",
    module: "appraisal",
    action: "approve_cycle",
  },
  {
    key: PERMISSIONS.APPRAISAL.APPROVE,
    name: "Approve Appraisals",
    description: "Approve, reject, or return submitted appraisals",
    module: "appraisal",
    action: "approve",
  },
  {
    key: PERMISSIONS.APPRAISAL.CALIBRATE,
    name: "Calibrate Appraisals",
    description: "Review and calibrate appraisal outcomes before final approval",
    module: "appraisal",
    action: "calibrate",
  },
  {
    key: PERMISSIONS.APPRAISAL.VIEW_COMPENSATION,
    name: "View Appraisal Compensation",
    description: "View compensation recommendations in authorized appraisals",
    module: "appraisal",
    action: "view_compensation",
  },
  {
    key: PERMISSIONS.APPRAISAL.MANAGE_PAYROLL_HANDOFF,
    name: "Manage Appraisal Payroll Handoff",
    description: "Approve and record payroll implementation status for finalized recommendations",
    module: "appraisal",
    action: "manage_payroll_handoff",
  },
  {
    key: PERMISSIONS.APPRAISAL.ACKNOWLEDGE,
    name: "Acknowledge Final Appraisal",
    description: "Acknowledge or dispute an employee's finalized appraisal",
    module: "appraisal",
    action: "acknowledge",
  },
  {
    key: PERMISSIONS.APPRAISAL.APPRAISAL_VIEW_DISPUTED,
    name:"View Disputed Appraisals from employees",
    description: "View appraisals that have been disputed by employees",
    module: "appraisal",
    action: "view_disputed",
  },
  {
    key: PERMISSIONS.APPRAISAL.DOWNLOAD_DOCUMENT,
    name: "Download Appraisal Documents",
    description: "Download appraisal reports and authorized supporting documents",
    module: "appraisal",
    action: "download_document",
  },
  {
    key: PERMISSIONS.APPRAISAL.MANAGE_PIP,
    name: "Manage Performance Improvement Plans",
    description: "Create and track improvement plans and measurable goals",
    module: "appraisal",
    action: "manage_pip",
  },
  {
    key: PERMISSIONS.APPRAISAL.ADD_EVIDENCE,
    name: "Add Appraisal Evidence",
    description: "Attach authorized evidence and source references to appraisals",
    module: "appraisal",
    action: "add_evidence",
  },

  // Calendar
  {
    key: PERMISSIONS.CALENDAR.VIEW,
    name: "View Calendar",
    description: "View calendar events, company holidays, and schedules",
    module: "calendar",
    action: "view",
  },
  {
    key: PERMISSIONS.CALENDAR.MANAGE,
    name: "Manage Calendar",
    description: "Legacy full calendar management permission",
    module: "calendar",
    action: "manage",
  },
  {
    key: PERMISSIONS.CALENDAR.CREATE,
    name: "Create Calendar Events",
    description: "Create company calendar events and holidays",
    module: "calendar",
    action: "create",
  },
  {
    key: PERMISSIONS.CALENDAR.EDIT,
    name: "Edit Calendar Events",
    description: "Edit company calendar events and holidays",
    module: "calendar",
    action: "edit",
  },
  {
    key: PERMISSIONS.CALENDAR.DELETE,
    name: "Delete Calendar Events",
    description: "Delete company calendar events and holidays",
    module: "calendar",
    action: "delete",
  },
  {
    key: PERMISSIONS.CALENDAR.DOWNLOAD_HOLIDAYS,
    name: "Download Calendar Holidays",
    description: "Download company holidays from the calendar",
    module: "calendar",
    action: "download_holidays",
  },
  {
    key: PERMISSIONS.CALENDAR.DOWNLOAD_EVENTS,
    name: "Download Calendar Events",
    description: "Download all visible calendar events",
    module: "calendar",
    action: "download_events",
  },

  // Customer Connect
  {
    key: PERMISSIONS.CUSTOMER.VIEW,
    name: "View Customer Inquiries",
    description: "View customer contact inquiries and submissions",
    module: "customer",
    action: "view",
  },
  {
    key: PERMISSIONS.CUSTOMER.DELETE,
    name: "Delete Customer Inquiry",
    description: "Delete customer contact submissions",
    module: "customer",
    action: "delete",
  },

  // Notifications
  {
    key: PERMISSIONS.NOTIFICATION.VIEW,
    name: "View Notifications",
    description: "Receive and view system notifications",
    module: "notification",
    action: "view",
  },

  // Documents
  {
    key: PERMISSIONS.DOCUMENT.SUBMIT,
    name: "Submit Documents",
    description: "Submit own onboarding and identity documents",
    module: "document",
    action: "submit",
  },
  {
    key: PERMISSIONS.DOCUMENT.VIEW_OWN,
    name: "View Own Documents",
    description: "View own submitted onboarding documents and status",
    module: "document",
    action: "view_own",
  },

  // Settings
  {
    key: PERMISSIONS.SETTINGS.PROFILE,
    name: "Manage Profile",
    description: "View and update own profile information and settings",
    module: "settings",
    action: "profile",
  },
  {
    key: PERMISSIONS.SETTINGS.CHANGE_PASSWORD,
    name: "Change Password",
    description: "Change own account password",
    module: "settings",
    action: "change_password",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_VIEW,
    name: "View Positions",
    description: "View job positions and designations",
    module: "settings",
    action: "position_view",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_MANAGE,
    name: "Manage Positions (Legacy)",
    description: "Legacy combined position management permission",
    module: "settings",
    action: "position_manage",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_CREATE,
    name: "Create Positions",
    description: "Create job positions and designations",
    module: "settings",
    action: "position_create",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_EDIT,
    name: "Edit Positions",
    description: "Edit job positions and designations",
    module: "settings",
    action: "position_edit",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_DELETE,
    name: "Delete Positions",
    description: "Delete job positions and designations",
    module: "settings",
    action: "position_delete",
  },
  {
    key: PERMISSIONS.SETTINGS.POSITION_ASSIGN,
    name: "Reassign Employee Positions",
    description: "Assign employees to different positions",
    module: "settings",
    action: "position_assign",
  },
  {
    key: PERMISSIONS.SETTINGS.DEPARTMENT_VIEW,
    name: "View Departments",
    description: "View departments and their positions",
    module: "settings",
    action: "department_view",
  },
  {
    key: PERMISSIONS.SETTINGS.DEPARTMENT_CREATE,
    name: "Create Departments",
    description: "Create departments",
    module: "settings",
    action: "department_create",
  },
  {
    key: PERMISSIONS.SETTINGS.DEPARTMENT_EDIT,
    name: "Edit Departments",
    description: "Edit department names and details",
    module: "settings",
    action: "department_edit",
  },
  {
    key: PERMISSIONS.SETTINGS.DEPARTMENT_DELETE,
    name: "Delete Departments",
    description: "Delete departments with no linked positions",
    module: "settings",
    action: "department_delete",
  },
  {
    key: PERMISSIONS.SETTINGS.ROLE_VIEW,
    name: "View Roles",
    description: "View application roles and their assigned permissions",
    module: "settings",
    action: "role_view",
  },
  {
    key: PERMISSIONS.SETTINGS.ROLE_CREATE,
    name: "Create Roles",
    description: "Create custom application roles",
    module: "settings",
    action: "role_create",
  },
  {
    key: PERMISSIONS.SETTINGS.ROLE_EDIT,
    name: "Edit Roles",
    description: "Edit role details and hierarchy",
    module: "settings",
    action: "role_edit",
  },
  {
    key: PERMISSIONS.SETTINGS.ROLE_DELETE,
    name: "Delete Roles",
    description: "Delete custom application roles",
    module: "settings",
    action: "role_delete",
  },
  {
    key: PERMISSIONS.SETTINGS.EMPLOYEE_TYPES_MANAGE,
    name: "Manage Employee Types / Roles (Legacy)",
    description: "Legacy combined employee type and role management permission",
    module: "settings",
    action: "employee_types_manage",
  },
  {
    key: PERMISSIONS.SETTINGS.BOT,
    name: "Manage HR Bot",
    description: "Configure HR assistant bot knowledge base and settings",
    module: "settings",
    action: "bot",
  },
  {
    key: PERMISSIONS.SETTINGS.BOT_UPLOAD,
    name: "Upload HR Bot Data",
    description: "Upload and save HR assistant knowledge-base content",
    module: "settings",
    action: "bot_upload",
  },
  {
    key: PERMISSIONS.SETTINGS.BOT_DELETE,
    name: "Delete HR Bot Data",
    description: "Delete files from the HR assistant knowledge base",
    module: "settings",
    action: "bot_delete",
  },
  {
    key: PERMISSIONS.SETTINGS.MANAGE,
    name: "Manage Department Settings (Legacy)",
    description: "Legacy combined department management permission",
    module: "settings",
    action: "manage",
  },

  // Audit Log
  {
    key: PERMISSIONS.AUDIT.VIEW,
    name: "View Audit Logs",
    description: "View the centralized audit log of all system activities",
    module: "audit",
    action: "view",
    isSystem: true,
  },
  {
    key: PERMISSIONS.AUDIT.UPDATE_STATUS,
    name: "Update Audit Log Status",
    description: "Approve or reject pending audit log entries",
    module: "audit",
    action: "update_status",
    isSystem: true,
  },
  {
    key: PERMISSIONS.AUDIT.EXPORT,
    name: "Export Audit Logs",
    description: "Export audit log data to CSV or other formats",
    module: "audit",
    action: "export",
    isSystem: true,
  },

  // Protected RBAC System Permissions
  {
    key: PERMISSIONS.RBAC.PERMISSION_VIEW,
    name: "View RBAC Permissions",
    description: "View system permission definitions and capability catalog",
    module: "rbac",
    action: "permission_view",
    isSystem: true,
  },
  {
    key: PERMISSIONS.RBAC.ROLE_MANAGE,
    name: "Manage Roles",
    description: "Create, update, activate, and deactivate application roles",
    module: "rbac",
    action: "role_manage",
    isSystem: true,
  },
  {
    key: PERMISSIONS.RBAC.ROLE_ASSIGN,
    name: "Assign Roles to Employees",
    description: "Assign roles to employees within your role hierarchy",
    module: "rbac",
    action: "role_assign",
  },
  {
    key: PERMISSIONS.RBAC.ROLE_PERMISSION_ASSIGN,
    name: "Assign Role Permissions",
    description: "Assign or revoke permission sets for roles",
    module: "rbac",
    action: "role_permission_assign",
    isSystem: true,
  },
];

/**
 * Module metadata for categorized UI display
 */
export const MODULE_NAMES: Record<string, string> = {
  dashboard: "Dashboard",
  employee: "Employee Management",
  attendance: "Attendance",
  leave: "Leave Management",
  payroll: "Payroll Management",
  recruitment: "Recruitment",
  compliance: "Compliance",
  task: "Task Management",
  report: "Daily Reports",
  calendar: "Calendar",
  customer: "Customer Connect",
  notification: "Notifications",
  document: "Documents",
  settings: "Settings",
  rbac: "Role-Based Access Control",
  audit: "Audit Logs",
};
