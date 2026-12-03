import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
    attendanceRecords,
    departments,
    divisions,
    excludedWeeks,
    grades,
    studentPrivate,
    students,
    teacherAttendance,
    teachers,
    weeklyReports,
} from '@/lib/schema';
import { koreanAge } from '@/lib/promotion';

const ACTIVE = ['재학', '휴학'];

export interface AgeRowStat {
    ageLabel: string; // 예: "11세" | "연령 미상" | "새친구"
    enrolled: number;
    present: number;
}

export interface DepartmentWeeklyReportData {
    departmentId: string;
    departmentName: string;
    divisionName: string;
    kind: 'school' | 'report_only';
    serviceTime: string | null;
    date: string;
    studentEnrolled: number;
    studentPresent: number;
    newFriendPresent: number;
    avgAttendance: number;
    maxAttendance: number;
    ageRows: AgeRowStat[];
    teacherEnrolled: number;
    teacherPresent: number;
    absentTeachers: { name: string; reason: string | null }[];
    report: {
        offering: number | null;
        worshipTopic: string;
        thisWeekActivity: string;
        nextWeekActivity: string;
        notes: string;
        sheetWrittenAt: string | null;
        updatedAt: string | null;
    };
    prevNextWeekActivity: string;
}

function prevSunday(date: string): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7);
    return d.toISOString().slice(0, 10);
}

export async function buildAllWeeklyReports(date: string): Promise<{
    date: string;
    year: number;
    departments: DepartmentWeeklyReportData[];
    totals: {
        studentEnrolled: number;
        studentPresent: number;
        newFriendPresent: number;
        teacherEnrolled: number;
        teacherPresent: number;
        offering: number;
    };
    ageTotals: AgeRowStat[];
}> {
    const year = Number(date.slice(0, 4));
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const prevDate = prevSunday(date);

    const [
        divRows,
        deptRows,
        gradeRows,
        studentRows,
        privateRows,
        yearAttRows,
        teacherRows,
        teacherAttRows,
        reportRows,
        prevReportRows,
        excludedRows,
    ] = await Promise.all([
        db.select().from(divisions).orderBy(asc(divisions.sortOrder)),
        db.select().from(departments).where(isNull(departments.archivedAt)).orderBy(asc(departments.sortOrder), asc(departments.name)),
        db.select().from(grades).where(isNull(grades.archivedAt)),
        db.select().from(students),
        db.select({ studentId: studentPrivate.studentId, birthDate: studentPrivate.birthDate }).from(studentPrivate),
        db
            .select()
            .from(attendanceRecords)
            .where(and(gte(attendanceRecords.date, yearStart), lte(attendanceRecords.date, yearEnd))),
        db.select().from(teachers).where(eq(teachers.active, true)).orderBy(asc(teachers.name)),
        db.select().from(teacherAttendance).where(eq(teacherAttendance.date, date)),
        db.select().from(weeklyReports).where(eq(weeklyReports.date, date)),
        db.select().from(weeklyReports).where(eq(weeklyReports.date, prevDate)),
        db.select().from(excludedWeeks).where(and(gte(excludedWeeks.date, yearStart), lte(excludedWeeks.date, yearEnd))),
    ]);

    const divById = new Map(divRows.map((d) => [d.id, d.name]));
    const gradeById = new Map(gradeRows.map((g) => [g.id, g]));
    const birthByStudent = new Map(privateRows.map((p) => [p.studentId, p.birthDate]));
    const reportByDept = new Map(reportRows.map((r) => [r.departmentId, r]));
    const prevReportByDept = new Map(prevReportRows.map((r) => [r.departmentId, r]));
    const excludedSet = new Set(excludedRows.map((e) => e.date));
    const teacherAttById = new Map(teacherAttRows.map((r) => [r.teacherId, r]));

    // 학생별 올해 출석 날짜 집합
    const presentOnDate = new Set<string>();
    const deptDateCounts = new Map<string, Map<string, number>>();
    const studentById = new Map(studentRows.map((s) => [s.id, s]));

    for (const r of yearAttRows) {
        if (!r.status) continue;
        if (r.date === date) presentOnDate.add(r.studentId);
        const s = studentById.get(r.studentId);
        if (!s?.departmentId) continue;
        const map = deptDateCounts.get(s.departmentId) ?? new Map<string, number>();
        map.set(r.date, (map.get(r.date) ?? 0) + 1);
        deptDateCounts.set(s.departmentId, map);
    }

    const ageTotalMap = new Map<string, { enrolled: number; present: number }>();
    const totals = {
        studentEnrolled: 0,
        studentPresent: 0,
        newFriendPresent: 0,
        teacherEnrolled: 0,
        teacherPresent: 0,
        offering: 0,
    };

    const result: DepartmentWeeklyReportData[] = deptRows.map((dept) => {
        const deptStudents = studentRows.filter((s) => s.departmentId === dept.id);
        const activeStudents = deptStudents.filter((s) => ACTIVE.includes(s.status));
        const newFriends = deptStudents.filter((s) => s.status === '새친구');

        const ageMap = new Map<string, { enrolled: number; present: number }>();
        let studentPresent = 0;
        for (const s of activeStudents) {
            const birthAge = koreanAge(birthByStudent.get(s.id), year);
            const fallbackAge = s.gradeId ? gradeById.get(s.gradeId)?.reportAge ?? null : null;
            const age = birthAge ?? fallbackAge;
            const label = age !== null ? `${age}세` : '연령 미상';
            const isPresent = presentOnDate.has(s.id);
            if (isPresent) studentPresent++;
            const cur = ageMap.get(label) ?? { enrolled: 0, present: 0 };
            cur.enrolled++;
            if (isPresent) cur.present++;
            ageMap.set(label, cur);

            const tot = ageTotalMap.get(label) ?? { enrolled: 0, present: 0 };
            tot.enrolled++;
            if (isPresent) tot.present++;
            ageTotalMap.set(label, tot);
        }

        const newFriendPresent = newFriends.filter((s) => presentOnDate.has(s.id)).length;
        const ageRows: AgeRowStat[] = [...ageMap.entries()]
            .sort(([a], [b]) => {
                const na = parseInt(a, 10);
                const nb = parseInt(b, 10);
                if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
                return a.localeCompare(b, 'ko');
            })
            .map(([ageLabel, v]) => ({ ageLabel, ...v }));
        if (newFriendPresent > 0 || newFriends.length > 0) {
            ageRows.push({ ageLabel: '새친구', enrolled: 0, present: newFriendPresent });
        }

        // 올해 평균(제외 주일 빼고) & 최대
        const countsByDate = deptDateCounts.get(dept.id) ?? new Map<string, number>();
        const validCounts: number[] = [];
        let maxAttendance = 0;
        for (const [d, c] of countsByDate.entries()) {
            if (c > maxAttendance) maxAttendance = c;
            if (!excludedSet.has(d)) validCounts.push(c);
        }
        const avgAttendance =
            validCounts.length > 0
                ? Math.round((validCounts.reduce((a, b) => a + b, 0) / validCounts.length) * 10) / 10
                : 0;

        const deptTeachers = teacherRows.filter((t) => t.departmentId === dept.id);
        const absentTeachers: { name: string; reason: string | null }[] = [];
        for (const t of deptTeachers) {
            const rec = teacherAttById.get(t.id);
            if (rec && !rec.present) {
                absentTeachers.push({ name: t.name, reason: rec.reason ?? null });
            }
        }
        const teacherEnrolled = deptTeachers.length;
        const teacherPresent = teacherEnrolled - absentTeachers.length;

        const rep = reportByDept.get(dept.id);
        const prevRep = prevReportByDept.get(dept.id);
        const prevNextWeekActivity = prevRep?.nextWeekActivity ?? '';

        totals.studentEnrolled += activeStudents.length;
        totals.studentPresent += studentPresent;
        totals.newFriendPresent += newFriendPresent;
        totals.teacherEnrolled += teacherEnrolled;
        totals.teacherPresent += teacherPresent;
        totals.offering += rep?.offering ?? 0;

        return {
            departmentId: dept.id,
            departmentName: dept.name,
            divisionName: divById.get(dept.divisionId) ?? '',
            kind: dept.kind === 'report_only' ? 'report_only' : 'school',
            serviceTime: dept.serviceTime,
            date,
            studentEnrolled: activeStudents.length,
            studentPresent,
            newFriendPresent,
            avgAttendance,
            maxAttendance,
            ageRows,
            teacherEnrolled,
            teacherPresent,
            absentTeachers,
            report: {
                offering: rep?.offering ?? null,
                worshipTopic: rep?.worshipTopic ?? '',
                thisWeekActivity: rep?.thisWeekActivity ?? '',
                nextWeekActivity: rep?.nextWeekActivity ?? '',
                notes: rep?.notes ?? '',
                sheetWrittenAt: rep?.sheetWrittenAt?.toISOString() ?? null,
                updatedAt: rep?.updatedAt?.toISOString() ?? null,
            },
            prevNextWeekActivity,
        };
    });

    const ageTotals: AgeRowStat[] = [...ageTotalMap.entries()]
        .sort(([a], [b]) => {
            const na = parseInt(a, 10);
            const nb = parseInt(b, 10);
            if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
            return a.localeCompare(b, 'ko');
        })
        .map(([ageLabel, v]) => ({ ageLabel, ...v }));

    return { date, year, departments: result, totals, ageTotals };
}

export async function getDeptName(departmentId: string): Promise<string | null> {
    const [row] = await db.select({ name: departments.name }).from(departments).where(inArray(departments.id, [departmentId]));
    return row?.name ?? null;
}
