import { requireAdmin } from '@/lib/admin-auth';
import { NextRequest, NextResponse } from 'next/server';
import { and, asc, eq, gte, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { attendanceRecords, classes, departments, grades, students } from '@/lib/schema';
import { badRequest, withErrorHandling } from '@/lib/api-utils';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACTIVE = ['재학', '휴학'];

function daysAgo(date: string, days: number): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
}

// GET /api/admin/dashboard?date=YYYY-MM-DD — 교육1부 전체 대시보드 및 주일 미입력 반 현황
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const date = req.nextUrl.searchParams.get('date') ?? '';
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');

    const since = daysAgo(date, 56); // 최근 8주

    const [deptRows, classRows, gradeRows, studentRows, recentAtt] = await Promise.all([
        db
            .select()
            .from(departments)
            .where(and(eq(departments.kind, 'school'), isNull(departments.archivedAt)))
            .orderBy(asc(departments.sortOrder), asc(departments.name)),
        db.select().from(classes).where(isNull(classes.archivedAt)).orderBy(asc(classes.sortOrder), asc(classes.name)),
        db.select().from(grades).orderBy(asc(grades.sortOrder), asc(grades.name)),
        db.select().from(students),
        db.select().from(attendanceRecords).where(gte(attendanceRecords.date, since)),
    ]);

    const classesByDept = new Map<string, (typeof classRows)[number][]>();
    for (const c of classRows) {
        const list = classesByDept.get(c.departmentId) ?? [];
        list.push(c);
        classesByDept.set(c.departmentId, list);
    }

    const attOnDate = new Map<string, boolean>();
    const attByStudent = new Map<string, Map<string, boolean>>();
    const recentDatesSet = new Set<string>();

    for (const r of recentAtt) {
        if (r.date <= date) recentDatesSet.add(r.date);
        if (r.date === date) attOnDate.set(r.studentId, r.status);
        const m = attByStudent.get(r.studentId) ?? new Map<string, boolean>();
        m.set(r.date, r.status);
        attByStudent.set(r.studentId, m);
    }

    const recentDates = [...recentDatesSet].sort().reverse().slice(0, 8);
    const studentById = new Map(studentRows.map((s) => [s.id, s]));

    // 최근 8주 주별 전체 출석 추이
    const weeklyTrend = [...recentDates].reverse().map((d) => {
        let present = 0;
        let recorded = 0;
        for (const r of recentAtt) {
            if (r.date !== d) continue;
            const s = studentById.get(r.studentId);
            if (!s?.departmentId) continue;
            recorded++;
            if (r.status) present++;
        }
        return { date: d, present, recorded };
    });

    const deptStats = deptRows.map((dept) => {
        const deptStudents = studentRows.filter((s) => s.departmentId === dept.id);
        const active = deptStudents.filter((s) => ACTIVE.includes(s.status));
        const newFriends = deptStudents.filter((s) => s.status === '새친구');

        let present = 0;
        let recorded = 0;
        let careNeeded = 0;

        for (const s of active) {
            if (attOnDate.has(s.id)) {
                recorded++;
                if (attOnDate.get(s.id)) present++;
            }
            // 최근 3주 연속 미출석(결석 또는 미기록)인 학생을 관심 필요로 집계
            const sMap = attByStudent.get(s.id);
            if (recentDates.length >= 3) {
                const last3 = recentDates.slice(0, 3);
                const attendedAny = last3.some((d) => sMap?.get(d) === true);
                if (!attendedAny) careNeeded++;
            }
        }

        const newFriendPresent = newFriends.filter((s) => attOnDate.get(s.id) === true).length;

        // 입력이 덜 된 반 계산 — 교사 화면과 같은 묶음(반, 반이 없으면 학년별)에서 전원이 입력돼야 완료
        const missingClasses: string[] = [];
        const checkGroup = (name: string, group: typeof active) => {
            const done = group.filter((s) => attOnDate.has(s.id)).length;
            if (done === group.length) return;
            missingClasses.push(done === 0 ? name : `${name} (${done}/${group.length}명 입력)`);
        };
        const deptClasses = classesByDept.get(dept.id) ?? [];
        for (const c of deptClasses) {
            checkGroup(c.name, active.filter((s) => s.classId === c.id));
        }
        const unassigned = active.filter((s) => !s.classId);
        const deptGrades = gradeRows.filter((g) => g.departmentId === dept.id);
        for (const g of deptGrades) {
            checkGroup(deptClasses.length > 0 ? `${g.name} 미배정` : g.name, unassigned.filter((s) => s.gradeId === g.id));
        }
        const gradeIds = new Set(deptGrades.map((g) => g.id));
        checkGroup('반 미배정', unassigned.filter((s) => !s.gradeId || !gradeIds.has(s.gradeId)));

        return {
            departmentId: dept.id,
            departmentName: dept.name,
            serviceTime: dept.serviceTime,
            enrolled: active.length,
            present,
            newFriendPresent,
            recorded,
            attendanceRate: active.length > 0 ? Math.round((present / active.length) * 1000) / 10 : 0,
            completionRate: active.length > 0 ? Math.round((recorded / active.length) * 1000) / 10 : 0,
            careNeeded,
            missingClasses,
        };
    });

    const totalEnrolled = deptStats.reduce((a, d) => a + d.enrolled, 0);
    const totalPresent = deptStats.reduce((a, d) => a + d.present, 0);
    const totalNewFriends = deptStats.reduce((a, d) => a + d.newFriendPresent, 0);
    const totalRecorded = deptStats.reduce((a, d) => a + d.recorded, 0);
    const totalCareNeeded = deptStats.reduce((a, d) => a + d.careNeeded, 0);
    const totalMissingClasses = deptStats.reduce((a, d) => a + d.missingClasses.length, 0);

    return NextResponse.json({
        date,
        summary: {
            enrolled: totalEnrolled,
            present: totalPresent,
            newFriendPresent: totalNewFriends,
            recorded: totalRecorded,
            attendanceRate: totalEnrolled > 0 ? Math.round((totalPresent / totalEnrolled) * 1000) / 10 : 0,
            completionRate: totalEnrolled > 0 ? Math.round((totalRecorded / totalEnrolled) * 1000) / 10 : 0,
            careNeeded: totalCareNeeded,
            missingClassesCount: totalMissingClasses,
        },
        departments: deptStats,
        weeklyTrend,
    });
});
