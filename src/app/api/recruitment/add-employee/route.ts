import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { checkAuth } from "@/lib/apiAuth";
import { PERMISSIONS } from "@/rbac/permissions";

function generateEmpid(name: string) {
  return `${name?.split(" ")[0].toLowerCase()}${Math.floor(1000 + Math.random() * 9000)}`;
}

function generatePassword() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%&*';
  let password = '';
  
  password += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
  password += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
  password += '0123456789'[Math.floor(Math.random() * 10)];
  password += '@#$%&*'[Math.floor(Math.random() * 6)];
  
  for (let i = 4; i < 8; i++) {
    password += chars[Math.floor(Math.random() * chars.length)];
  }
  
  return password.split('').sort(() => Math.random() - 0.5).join('');
}

// Resolve an existing RBAC role by its ID.
async function getRbacRole(roleId: unknown) {
  const id =
    typeof roleId === "number"
      ? roleId
      : typeof roleId === "string" && roleId.trim() !== ""
        ? Number(roleId)
        : NaN;

  if (!Number.isSafeInteger(id) || id <= 0) {
    return null;
  }

  return prisma.role.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
    },
  });
}

// GET: Check whether the employee already exists.
export async function GET(req: NextRequest) {
  const { error } = await checkAuth(req, [
    PERMISSIONS.RECRUITMENT.VIEW,
    PERMISSIONS.RECRUITMENT.CONVERT_EMPLOYEE,
  ]);
  if (error) return error;

  const email = req.nextUrl.searchParams.get('email');
  if (!email) {
    return NextResponse.json({ exists: false, employee: null }, { status: 200 });
  }

  try {
    const existingEmployee = await prisma.users.findUnique({
      where: { email },
      select: {
        empid: true,
        name: true,
        email: true,
        position: true,
        date_of_joining: true,
        experience: true,
        roleId: true,
        rbacRole: {
          select: {
            id: true,
            name: true,
          },
        },
        employee_type: true,
        status: true
      }
    });
    
    return NextResponse.json({ 
      exists: !!existingEmployee,
      employee: existingEmployee 
    }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const { error } = await checkAuth(req, [PERMISSIONS.RECRUITMENT.CONVERT_EMPLOYEE]);
  if (error) return error;

  try {
    const body = await req.json().catch(() => ({}));
    const {
      email,
      position,
      date_of_joining,
      experience,
      roleId,
      employee_type,
      duration_months,
    } = body;

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        { message: "Valid email is required" },
        { status: 400 }
      );
    }

    const rbacRole = await getRbacRole(roleId);

    if (!rbacRole) {
      return NextResponse.json(
        { message: "Valid RBAC role ID is required" },
        { status: 400 }
      );
    }

    const joiningDate = date_of_joining
      ? new Date(date_of_joining)
      : null;

    if (joiningDate && Number.isNaN(joiningDate.getTime())) {
      return NextResponse.json(
        { message: "Invalid date of joining" },
        { status: 400 }
      );
    }

    const existingEmployee = await prisma.users.findUnique({
      where: { email },
      select: { empid: true },
    });

    if (!existingEmployee) {
      return NextResponse.json(
        { message: "Employee not found" },
        { status: 404 }
      );
    }

    await prisma.users.update({
      where: { email },
      data: {
        position: position ?? null,
        date_of_joining: joiningDate,
        experience:
          experience === "" || experience == null
            ? null
            : Number(experience),
        roleId: rbacRole.id,
        employee_type: employee_type || "Full_time",
        duration_months:
          employee_type === "Intern" ||
          employee_type === "Contractor"
            ? duration_months ?? null
            : null,
      },
    });

    // Keep candidates table in sync
    if (joiningDate) {
      await prisma.candidates.updateMany({
        where: { email },
        data: { date_of_joining: joiningDate },
      });
    }

    return NextResponse.json(
      {
        message: "Employee updated successfully",
        roleId: rbacRole.id,
        rbacRole: rbacRole.name,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Unable to update employee:", error);

    return NextResponse.json(
      { message: "Server error" },
      { status: 500 }
    );
  }
}

// POST: Convert a candidate into an employee with an RBAC role.
export async function POST(req: NextRequest) {
  const { error } = await checkAuth(req, [
    PERMISSIONS.RECRUITMENT.CONVERT_EMPLOYEE,
  ]);

  if (error) return error;

  try {
    const body = await req.json().catch(() => ({}));
    const {
      name,
      email,
      position,
      date_of_joining,
      experience,
      profile_photo,
      roleId,
      employee_type,
      duration_months,
    } = body;

    if (
      !name ||
      typeof name !== "string" ||
      !email ||
      typeof email !== "string" ||
      !date_of_joining
    ) {
      return NextResponse.json(
        {
          message:
            "Name, email, and date of joining are required",
        },
        { status: 400 }
      );
    }

    const joiningDate = new Date(date_of_joining);

    if (Number.isNaN(joiningDate.getTime())) {
      return NextResponse.json(
        { message: "Invalid date of joining" },
        { status: 400 }
      );
    }

    // Validate the selected RBAC role.
    const rbacRole = await getRbacRole(roleId);

    if (!rbacRole) {
      return NextResponse.json(
        { message: "Valid RBAC role ID is required" },
        { status: 400 }
      );
    }

    const existingEmployee = await prisma.users.findUnique({
      where: { email },
      select: { empid: true },
    });

    if (existingEmployee) {
      return NextResponse.json({ message: "Employee already exists" }, { status: 400 });
    }

    const candidate = await prisma.candidates.findFirst({
      where: { email },
      select: { candidate_id: true, form_submitted: true }
    });

    if (!candidate) {
      return NextResponse.json({ message: "Candidate not found" }, { status: 404 });
    }

    const candidateDetails = await prisma.candidate_details.findFirst({
      where: { candidate_id: candidate.candidate_id },
      include: {
        addresses: true,
        bank_details: true,
      }
    });

    if (!candidateDetails) {
      return NextResponse.json({ message: "Candidate details not found" }, { status: 404 });
    }

    const empid = generateEmpid(name); 
    const password = generatePassword();
    const hashedPassword = await bcrypt.hash(password, 10);

    const createdUser = await prisma.users.create({
      data: {
        empid,
        name,
        email,
        contact_number: candidateDetails.contact_no,
        password: hashedPassword,
        position,
        date_of_joining: joiningDate,
        status: "Active",
        is_active: "ACTIVE",
        experience:
          experience === "" || experience == null
            ? null
            : Number(experience),
        profile_photo:
          candidateDetails.profile_photo ||
          profile_photo ||
          null,

        roleId: rbacRole.id,

        verified: "not_verified",
        form_submitted: candidate.form_submitted ?? false,
        employee_type: employee_type || "Full_time",
        candidate_id: candidate.candidate_id,
        duration_months:
          employee_type === "Intern" ||
          employee_type === "Contractor"
            ? duration_months ?? null
            : null,
      },
    });

    const newEmployee = await prisma.employees.create({
      data: {
        candidate_id: candidate.candidate_id,
        main_employee_id: empid,
        user_empid: empid,
        name: candidateDetails.name,
        email: candidateDetails.email,
        contact_no: candidateDetails.contact_no,
        password: candidateDetails.password,
        gender: candidateDetails.gender,
        dob: candidateDetails.dob,
        highest_qualification: candidateDetails.highest_qualification,
        aadhar_number: candidateDetails.aadhar_number,
        pan_number: candidateDetails.pan_number,
        aadhar_card: candidateDetails.aadhar_card,
        pan_card: candidateDetails.pan_card,
        education_certificates: candidateDetails.education_certificates,
        resume: candidateDetails.resume,
        experience_certificate: candidateDetails.experience_certificate,
        profile_photo: candidateDetails.profile_photo,
      },
    });

    if (candidateDetails.addresses[0]) {
      const addr = candidateDetails.addresses[0];
      await prisma.addresses.create({
        data: {
          employee_id: newEmployee.empid,
          address_line1: addr.address_line1,
          address_line2: addr.address_line2,
          city: addr.city,
          state: addr.state,
          country: addr.country,
          pincode: addr.pincode,
        },
      });
    }

    if (candidateDetails.bank_details[0]) {
      const bank = candidateDetails.bank_details[0];
      await prisma.bank_details.create({
        data: {
          employee_id: newEmployee.empid,
          account_holder_name: bank.account_holder_name,
          bank_name: bank.bank_name,
          branch_name: bank.branch_name,
          account_number: bank.account_number,
          ifsc_code: bank.ifsc_code,
          checkbook_document: bank.checkbook_document,
        },
      });
    }

    const documents = [
      { doc_type: 'aadhar_card', file_path: candidateDetails.aadhar_card },
      { doc_type: 'pan_card', file_path: candidateDetails.pan_card },
      { doc_type: 'education_certificates', file_path: candidateDetails.education_certificates },
      { doc_type: 'resume', file_path: candidateDetails.resume },
      { doc_type: 'experience_certificate', file_path: candidateDetails.experience_certificate },
      { doc_type: 'profile_photo', file_path: candidateDetails.profile_photo }
    ];

    for (const doc of documents) {
      if (doc.file_path) {
        await prisma.compliance_documents.create({
          data: {
            empid: newEmployee.empid,
            doc_type: doc.doc_type,
            file_path: doc.file_path,
            uploaded_at: new Date()
          }
        });
      }
    }

    await prisma.candidates.update({
      where: { candidate_id: candidate.candidate_id },
      data: {
        status: "Selected",
        date_of_joining: joiningDate,
      },
    });

    return NextResponse.json(
      {
        message: "Employee added successfully",
        empid,
        password,
        roleId: createdUser.roleId,
        rbacRole: rbacRole.name,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Unable to add employee:", error);
    return NextResponse.json({ message: "Server Error" }, { status: 500 });
  }
}