
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { checkAuth } from "@/lib/apiAuth";
import { UserActiveStatus } from "@prisma/client";

type RouteContext = {
  params: Promise<{ empid: string }>;
};

export async function POST(
  req: NextRequest,
  { params }: RouteContext
) {
  try {
    // 1. Check permissions
    const { error } = await checkAuth(req, [
      "employee.edit",
      "employee.exit_employee",
    ]);

    if (error) {
      return error;
    }

    const { empid } = await params;
    const body = await req.json();

    const exitDateValue = body.exitDate;
    const exitReason =
      typeof body.exitReason === "string"
        ? body.exitReason.trim()
        : "";

    // 2. Validate user employee ID
    if (!empid) {
      return NextResponse.json(
        { error: "Employee ID is required." },
        { status: 400 }
      );
    }

    // 3. Validate exit date format
    if (
      typeof exitDateValue !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(exitDateValue)
    ) {
      return NextResponse.json(
        { error: "A valid exit date is required." },
        { status: 400 }
      );
    }

    const parsedDate = new Date(
      `${exitDateValue}T00:00:00.000Z`
    );

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== exitDateValue
    ) {
      return NextResponse.json(
        { error: "The exit date is invalid." },
        { status: 400 }
      );
    }

    // 4. Validate exit reason
    if (!exitReason) {
      return NextResponse.json(
        { error: "Reason for exit is required." },
        { status: 400 }
      );
    }

    if (exitReason.length > 2000) {
      return NextResponse.json(
        { error: "The exit reason cannot exceed 2000 characters." },
        { status: 400 }
      );
    }

    // 5. Find the user and its related employee record.
    // empid is users.empid, linked through employees.user_empid.
    const user = await prisma.users.findUnique({
      where: {
        empid,
      },
      select: {
        empid: true,
        is_active: true,
        employeeProfile: {
          select: {
            empid: true,
            isExit: true,
          },
        },
      },
    });
   
    if (!user || !user.employeeProfile) {
      return NextResponse.json(
        { error: "Linked user or employee record not found Or are incomplete." },
        { status: 404 }
      );
    }

    // 6. Prevent duplicate exit records
    if (user.employeeProfile.isExit) {
      return NextResponse.json(
        { error: "Exit has already been recorded for this employee." },
        { status: 409 }
      );
    }

    // 7. Update BOTH tables through ONE Prisma nested write.
    const updatedUser = await prisma.users.update({
      where: {
        empid,
      },
      data: {
        // users table: enum status
        is_active: UserActiveStatus.INACTIVE,

        // employees table: update through the relation
        employeeProfile: {
          update: {
            isExit: true,
            exitDate: parsedDate,
            exitReason,
          },
        },
      },
      select: {
        empid: true,
        is_active: true,
        employeeProfile: {
          select: {
            empid: true,
            isExit: true,
            exitDate: true,
            exitReason: true,
          },
        },
      },
    });
   
    // 8. Return the updated data
    return NextResponse.json(
      {
        success: true,
        message:
          "Employee exit recorded and user account deactivated successfully.",
        employee: updatedUser.employeeProfile,
        user: {
          empid: updatedUser.empid,
          is_active: updatedUser.is_active,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Employee exit API error:", error);

    return NextResponse.json(
      { error: "Failed to record employee exit." },
      { status: 500 }
    );
  }
}
