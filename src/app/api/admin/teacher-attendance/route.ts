import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { teacherAttendance, teachers } from '@/lib/schema';
import { badRequest, withErrorHandling } from '@/lib/api-utils';
import { requireAdmin } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/department-admin';
import { writeTeacherAttendance } from '@/lib/teacher-attendance-write';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/admin/teacher-attendance?departmentId=...&date=YYYY-MM-DD
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const departmentId = req.nextUrl.searchParams.get('departmentId') ?? '';
    const date = req.nextUrl.searchParams.get('date') ?? '';
    if (!UUID_RE.test(departmentId)) badRequest('부서를 선택해 주세요.');
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');

    const list = await db
        .select()
        .from(teachers)
        .where(and(eq(teachers.departmentId, departmentId), eq(teachers.active, true)))
        .orderBy(asc(teachers.name));

    const ids = list.map((t) => t.id);
    const rows =
        ids.length > 0
            ? await db
                  .select()
                  .from(teacherAttendance)
                  .where(and(inArray(teacherAttendance.teacherId, ids), eq(teacherAttendance.date, date)))
            : [];
    const byTeacher = new Map(rows.map((r) => [r.teacherId, r]));

    return NextResponse.json({
        date,
        recorded: rows.some((r) => r.updatedBy !== 'link'), // 교역자가 저장한 주
        linkCount: rows.filter((r) => r.updatedBy === 'link').length, // 출석 링크에서 입력한 교사 수
        items: list.map((t) => {
            const rec = byTeacher.get(t.id);
            return {
                teacherId: t.id,
                name: t.name,
                role: t.role,
                classId: t.classId,
                present: rec ? rec.present : true, // 기본값: 출석
                reason: rec?.reason ?? '',
            };
        }),
    });
});

// POST /api/admin/teacher-attendance — 주별 교사 출결 일괄 저장
// touched=false(화면에서 바꾸지 않은 교사)는 기록이 없을 때만 채움 — 그사이 선생님이 링크에서 입력한 값을 지우지 않음
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();
    const date = typeof body.date === 'string' ? body.date : '';
    const records = Array.isArray(body.records) ? body.records : [];
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');
    if (records.length === 0) badRequest('저장할 교사 출결이 없습니다.');

    const values = records
        .filter((r: unknown): r is { teacherId: string; present: boolean; reason?: string; touched?: boolean } => {
            if (!r || typeof r !== 'object') return false;
            const o = r as Record<string, unknown>;
            return typeof o.teacherId === 'string' && UUID_RE.test(o.teacherId) && typeof o.present === 'boolean';
        })
        .map((r: { teacherId: string; present: boolean; reason?: string; touched?: boolean }) => ({
            teacherId: r.teacherId,
            present: r.present,
            reason: r.reason?.trim() || null,
            touched: r.touched !== false,
        }));

    if (values.length === 0) badRequest('유효한 교사 출결 데이터가 없습니다.');

    type Item = (typeof values)[number];
    await writeTeacherAttendance(date, values.filter((v: Item) => v.touched), 'admin', true);
    await writeTeacherAttendance(date, values.filter((v: Item) => !v.touched), 'admin', false);

    return NextResponse.json({ saved: values.length, date });
});
