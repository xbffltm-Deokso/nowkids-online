import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { adminLogs, teacherAttendance, teachers } from '@/lib/schema';
import { ApiError, badRequest, withErrorHandling } from '@/lib/api-utils';
import { clientIp, requireAdmin } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/department-admin';
import { koreaYear } from '@/lib/promotion';

// GET /api/admin/teachers?departmentId=... — 부서별 교사 명단 + 올해 출석률
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const departmentId = req.nextUrl.searchParams.get('departmentId') ?? '';
    if (!UUID_RE.test(departmentId)) badRequest('부서를 선택해 주세요.');

    const list = await db
        .select()
        .from(teachers)
        .where(eq(teachers.departmentId, departmentId))
        .orderBy(asc(teachers.active), asc(teachers.name));

    const ids = list.map((t) => t.id);
    const yearStart = `${koreaYear()}-01-01`;
    const attRows =
        ids.length > 0
            ? await db
                  .select()
                  .from(teacherAttendance)
                  .where(and(inArray(teacherAttendance.teacherId, ids), gte(teacherAttendance.date, yearStart)))
            : [];

    // 기록된 주 수(부서 교사 출결이 한 건이라도 저장된 주) 기준 출석률 (기본값 출석)
    const recordedDates = new Set(attRows.map((r) => r.date));
    const absentByTeacher = new Map<string, number>();
    for (const r of attRows) {
        if (!r.present) absentByTeacher.set(r.teacherId, (absentByTeacher.get(r.teacherId) ?? 0) + 1);
    }

    const totalWeeks = recordedDates.size;
    const result = list
        .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'ko'))
        .map((t) => {
            const absent = absentByTeacher.get(t.id) ?? 0;
            const present = Math.max(0, totalWeeks - absent);
            const rate = totalWeeks > 0 ? Math.round((present / totalWeeks) * 1000) / 10 : null;
            return {
                id: t.id,
                departmentId: t.departmentId,
                name: t.name,
                classId: t.classId,
                role: t.role,
                phone: t.phone,
                active: t.active,
                presentWeeks: present,
                totalWeeks,
                attendanceRate: rate,
            };
        });

    return NextResponse.json({ teachers: result, recordedWeeks: totalWeeks });
});

// POST /api/admin/teachers — 교사 추가·수정
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();
    const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null;
    const departmentId = typeof body.departmentId === 'string' ? body.departmentId : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const classId = typeof body.classId === 'string' && UUID_RE.test(body.classId) ? body.classId : null;
    const role = typeof body.role === 'string' ? body.role.trim() || null : null;
    const phone = typeof body.phone === 'string' ? body.phone.trim() || null : null;
    const active = typeof body.active === 'boolean' ? body.active : true;

    if (!UUID_RE.test(departmentId)) badRequest('부서를 선택해 주세요.');
    if (!name) badRequest('교사 이름을 입력해 주세요.');

    if (id) {
        const [updated] = await db
            .update(teachers)
            .set({ name, classId, role, phone, active })
            .where(and(eq(teachers.id, id), eq(teachers.departmentId, departmentId)))
            .returning();
        if (!updated) throw new ApiError(404, '교사를 찾을 수 없습니다.');
        return NextResponse.json(updated);
    }

    const [created] = await db
        .insert(teachers)
        .values({ departmentId, name, classId, role, phone, active })
        .returning();

    await db.insert(adminLogs).values({
        action: 'teacher',
        summary: `교사 추가: ${name}`,
        count: 1,
        ip: clientIp(req),
    });

    return NextResponse.json(created, { status: 201 });
});

// DELETE /api/admin/teachers?id=... — 교사 삭제
export const DELETE = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const id = req.nextUrl.searchParams.get('id') ?? '';
    if (!UUID_RE.test(id)) badRequest('올바른 교사 ID가 아닙니다.');

    const [deleted] = await db.delete(teachers).where(eq(teachers.id, id)).returning();
    if (!deleted) throw new ApiError(404, '교사를 찾을 수 없습니다.');

    return NextResponse.json({ deleted: deleted.id });
});
