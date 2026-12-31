import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { attendanceChanges, attendanceRecords, students } from '@/lib/schema';
import { ApiError, badRequest, withErrorHandling } from '@/lib/api-utils';
import { requireAdmin } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/department-admin';

// GET /api/admin/attendance-changes?departmentId=... — 최근 출석 변경 기록
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const departmentId = req.nextUrl.searchParams.get('departmentId') ?? '';
    if (departmentId && !UUID_RE.test(departmentId)) badRequest('올바른 부서 ID가 아닙니다.');

    const rows = await db
        .select({
            id: attendanceChanges.id,
            studentId: attendanceChanges.studentId,
            studentName: students.name,
            date: attendanceChanges.date,
            oldStatus: attendanceChanges.oldStatus,
            newStatus: attendanceChanges.newStatus,
            oldReason: attendanceChanges.oldReason,
            newReason: attendanceChanges.newReason,
            via: attendanceChanges.via,
            createdAt: attendanceChanges.createdAt,
        })
        .from(attendanceChanges)
        .innerJoin(students, eq(students.id, attendanceChanges.studentId))
        .where(departmentId ? eq(attendanceChanges.departmentId, departmentId) : undefined)
        .orderBy(desc(attendanceChanges.createdAt))
        .limit(40);

    return NextResponse.json(rows);
});

// POST /api/admin/attendance-changes — 특정 변경 기록을 이전 값으로 되돌리기
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();
    const changeId = Number(body.changeId);
    if (!Number.isInteger(changeId) || changeId <= 0) badRequest('올바른 변경 기록 ID가 아닙니다.');

    const [change] = await db.select().from(attendanceChanges).where(eq(attendanceChanges.id, changeId));
    if (!change) throw new ApiError(404, '변경 기록을 찾을 수 없습니다.');

    const [current] = await db
        .select()
        .from(attendanceRecords)
        .where(and(eq(attendanceRecords.studentId, change.studentId), eq(attendanceRecords.date, change.date)));

    if (change.oldStatus === null) {
        // 원래 기록이 없었으면 삭제
        await db
            .delete(attendanceRecords)
            .where(and(eq(attendanceRecords.studentId, change.studentId), eq(attendanceRecords.date, change.date)));
    } else if (current) {
        await db
            .update(attendanceRecords)
            .set({ status: change.oldStatus, reason: change.oldReason, updatedVia: 'staff', timestamp: new Date() })
            .where(eq(attendanceRecords.id, current.id));
    } else {
        await db.insert(attendanceRecords).values({
            id: `${change.studentId}_${change.date}`, // 다른 저장 경로와 같은 ID여야 같은 날 기록이 둘로 늘지 않음
            studentId: change.studentId,
            date: change.date,
            status: change.oldStatus,
            reason: change.oldReason,
            updatedVia: 'staff',
        });
    }

    await db.insert(attendanceChanges).values({
        studentId: change.studentId,
        date: change.date,
        oldStatus: current?.status ?? null,
        newStatus: change.oldStatus,
        oldReason: current?.reason ?? null,
        newReason: change.oldReason,
        via: 'staff',
        departmentId: change.departmentId,
    });

    return NextResponse.json({ reverted: changeId });
});
