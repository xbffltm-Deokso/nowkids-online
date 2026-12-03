import { and, asc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { adminLogs, departments, grades, studentMoves, studentPrivate, students } from '@/lib/schema';

const ACTIVE = ['재학', '휴학'];

export function koreaYear(): number {
    return new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
}

export function koreaToday(): string {
    return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// 세는 나이 (2026년 시트 기준: 출생연도 기준 year - birthYear + 1)
export function koreanAge(birthDate: string | null | undefined, year: number): number | null {
    if (!birthDate || birthDate.length < 4) return null;
    const birthYear = Number(birthDate.slice(0, 4));
    if (!Number.isFinite(birthYear) || birthYear < 1900) return null;
    return year - birthYear + 1;
}

export interface GradedPromotionGroup {
    fromDepartmentId: string;
    fromDepartmentName: string;
    fromGradeId: string;
    fromGradeName: string;
    toDepartmentId: string | null;
    toDepartmentName: string | null;
    toGradeId: string | null;
    toGradeName: string | null;
    action: 'promote' | 'graduate';
    count: number;
}

export interface UngradedCandidate {
    studentId: string;
    name: string;
    departmentId: string;
    departmentName: string;
    age: number | null;
    ageMax: number | null;
    suggested: boolean;
    defaultToDepartmentId: string | null;
    defaultToDepartmentName: string | null;
}

export interface PromotionPreview {
    year: number;
    alreadyPromoted: boolean;
    gradedGroups: GradedPromotionGroup[];
    ungradedCandidates: UngradedCandidate[];
    departments: { id: string; name: string }[];
}

export async function buildPromotionPreview(): Promise<PromotionPreview> {
    const year = koreaYear();
    const yearStart = new Date(`${year}-01-01T00:00:00+09:00`);

    const [[already], deptRows, gradeRows, studentRows, privateRows] = await Promise.all([
        db
            .select({ id: adminLogs.id })
            .from(adminLogs)
            .where(and(eq(adminLogs.action, 'promote'), gte(adminLogs.createdAt, yearStart)))
            .limit(1),
        db
            .select()
            .from(departments)
            .where(and(eq(departments.kind, 'school'), isNull(departments.archivedAt)))
            .orderBy(asc(departments.sortOrder), asc(departments.name)),
        db
            .select()
            .from(grades)
            .where(isNull(grades.archivedAt))
            .orderBy(asc(grades.sortOrder), asc(grades.name)),
        db.select().from(students).where(inArray(students.status, ACTIVE)),
        db.select({ studentId: studentPrivate.studentId, birthDate: studentPrivate.birthDate }).from(studentPrivate),
    ]);

    const deptById = new Map(deptRows.map((d) => [d.id, d]));
    const gradesByDept = new Map<string, (typeof gradeRows)[number][]>();
    for (const g of gradeRows) {
        const list = gradesByDept.get(g.departmentId) ?? [];
        list.push(g);
        gradesByDept.set(g.departmentId, list);
    }
    const birthByStudent = new Map(privateRows.map((p) => [p.studentId, p.birthDate]));

    const gradedGroups: GradedPromotionGroup[] = [];
    const ungradedCandidates: UngradedCandidate[] = [];

    for (const dept of deptRows) {
        const deptGrades = gradesByDept.get(dept.id) ?? [];
        const deptStudents = studentRows.filter((s) => s.departmentId === dept.id);
        const nextDept = dept.nextDepartmentId ? deptById.get(dept.nextDepartmentId) ?? null : null;

        if (deptGrades.length === 0) {
            for (const s of deptStudents) {
                const age = koreanAge(birthByStudent.get(s.id), year);
                const suggested = age !== null && dept.ageMax !== null && age >= dept.ageMax;
                ungradedCandidates.push({
                    studentId: s.id,
                    name: s.name,
                    departmentId: dept.id,
                    departmentName: dept.name,
                    age,
                    ageMax: dept.ageMax,
                    suggested,
                    defaultToDepartmentId: nextDept?.id ?? null,
                    defaultToDepartmentName: nextDept?.name ?? null,
                });
            }
            continue;
        }

        for (let i = 0; i < deptGrades.length; i++) {
            const g = deptGrades[i];
            const count = deptStudents.filter((s) => s.gradeId === g.id).length;
            if (count === 0) continue;

            const isLast = i === deptGrades.length - 1;
            if (!isLast) {
                const nextGrade = deptGrades[i + 1];
                gradedGroups.push({
                    fromDepartmentId: dept.id,
                    fromDepartmentName: dept.name,
                    fromGradeId: g.id,
                    fromGradeName: g.name,
                    toDepartmentId: dept.id,
                    toDepartmentName: dept.name,
                    toGradeId: nextGrade.id,
                    toGradeName: nextGrade.name,
                    action: 'promote',
                    count,
                });
            } else if (nextDept) {
                const firstNextGrade = (gradesByDept.get(nextDept.id) ?? [])[0] ?? null;
                gradedGroups.push({
                    fromDepartmentId: dept.id,
                    fromDepartmentName: dept.name,
                    fromGradeId: g.id,
                    fromGradeName: g.name,
                    toDepartmentId: nextDept.id,
                    toDepartmentName: nextDept.name,
                    toGradeId: firstNextGrade?.id ?? null,
                    toGradeName: firstNextGrade?.name ?? null,
                    action: 'promote',
                    count,
                });
            } else {
                gradedGroups.push({
                    fromDepartmentId: dept.id,
                    fromDepartmentName: dept.name,
                    fromGradeId: g.id,
                    fromGradeName: g.name,
                    toDepartmentId: null,
                    toDepartmentName: null,
                    toGradeId: null,
                    toGradeName: null,
                    action: 'graduate',
                    count,
                });
            }
        }
    }

    return {
        year,
        alreadyPromoted: Boolean(already),
        gradedGroups,
        ungradedCandidates,
        departments: deptRows.map((d) => ({ id: d.id, name: d.name })),
    };
}

export interface UngradedOverride {
    studentId: string;
    toDepartmentId: string | null;
    graduate?: boolean;
}

export async function executePromotion(overrides: UngradedOverride[], ip: string) {
    const preview = await buildPromotionPreview();
    if (preview.alreadyPromoted) {
        return { error: `${preview.year}년에는 이미 진급 처리를 했습니다. 다시 하려면 개발자에게 문의해 주세요.` as const };
    }

    const today = koreaToday();
    const [activeStudents, gradeRows] = await Promise.all([
        db.select().from(students).where(inArray(students.status, ACTIVE)),
        db.select().from(grades).where(isNull(grades.archivedAt)).orderBy(asc(grades.sortOrder)),
    ]);

    const firstGradeByDept = new Map<string, (typeof gradeRows)[number]>();
    for (const g of gradeRows) {
        if (!firstGradeByDept.has(g.departmentId)) firstGradeByDept.set(g.departmentId, g);
    }

    const groupByFromGrade = new Map(preview.gradedGroups.map((g) => [g.fromGradeId, g]));
    const overrideByStudent = new Map(overrides.map((o) => [o.studentId, o]));

    let graduated = 0;
    const summaryMap = new Map<string, { from: string; to: string; count: number }>();
    const moveRows: (typeof studentMoves.$inferInsert)[] = [];
    const updates: Array<{
        id: string;
        patch: Partial<typeof students.$inferInsert>;
    }> = [];

    for (const s of activeStudents) {
        const grp = s.gradeId ? groupByFromGrade.get(s.gradeId) : undefined;
        if (grp) {
            if (grp.action === 'graduate') {
                graduated++;
                updates.push({ id: s.id, patch: { status: '진급', classId: null } });
                moveRows.push({
                    studentId: s.id,
                    fromDepartmentId: grp.fromDepartmentId,
                    toDepartmentId: null,
                    fromGradeId: grp.fromGradeId,
                    toGradeId: null,
                    date: today,
                    reason: 'graduate',
                });
            } else {
                updates.push({
                    id: s.id,
                    patch: {
                        departmentId: grp.toDepartmentId,
                        gradeId: grp.toGradeId,
                        classId: null,
                        grade: grp.toGradeName ?? s.grade,
                    },
                });
                moveRows.push({
                    studentId: s.id,
                    fromDepartmentId: grp.fromDepartmentId,
                    toDepartmentId: grp.toDepartmentId,
                    fromGradeId: grp.fromGradeId,
                    toGradeId: grp.toGradeId,
                    date: today,
                    reason: 'promote',
                });
                const key = `${grp.fromDepartmentName} ${grp.fromGradeName}→${grp.toDepartmentName}${grp.toGradeName ? ` ${grp.toGradeName}` : ''}`;
                const entry = summaryMap.get(key) ?? {
                    from: `${grp.fromDepartmentName} ${grp.fromGradeName}`,
                    to: `${grp.toDepartmentName}${grp.toGradeName ? ` ${grp.toGradeName}` : ''}`,
                    count: 0,
                };
                entry.count++;
                summaryMap.set(key, entry);
            }
            continue;
        }

        const ov = overrideByStudent.get(s.id);
        if (!ov) continue;
        if (ov.graduate) {
            graduated++;
            updates.push({ id: s.id, patch: { status: '진급', classId: null } });
            moveRows.push({
                studentId: s.id,
                fromDepartmentId: s.departmentId,
                toDepartmentId: null,
                fromGradeId: s.gradeId,
                toGradeId: null,
                date: today,
                reason: 'graduate',
            });
        } else if (ov.toDepartmentId && ov.toDepartmentId !== s.departmentId) {
            const firstGrade = firstGradeByDept.get(ov.toDepartmentId) ?? null;
            updates.push({
                id: s.id,
                patch: {
                    departmentId: ov.toDepartmentId,
                    gradeId: firstGrade?.id ?? null,
                    classId: null,
                    grade: firstGrade?.name ?? s.grade,
                },
            });
            moveRows.push({
                studentId: s.id,
                fromDepartmentId: s.departmentId,
                toDepartmentId: ov.toDepartmentId,
                fromGradeId: s.gradeId,
                toGradeId: firstGrade?.id ?? null,
                date: today,
                reason: 'promote',
            });
            const toName = preview.departments.find((d) => d.id === ov.toDepartmentId)?.name ?? '부서 이동';
            const fromName = preview.departments.find((d) => d.id === s.departmentId)?.name ?? '통합 부서';
            const key = `${fromName}→${toName}`;
            const entry = summaryMap.get(key) ?? { from: fromName, to: toName, count: 0 };
            entry.count++;
            summaryMap.set(key, entry);
        }
    }

    for (const u of updates) {
        await db.update(students).set(u.patch).where(eq(students.id, u.id));
    }
    if (moveRows.length > 0) {
        await db.insert(studentMoves).values(moveRows);
    }

    const moved = Array.from(summaryMap.values());
    const total = graduated + moved.reduce((sum, m) => sum + m.count, 0);
    await db.insert(adminLogs).values({
        action: 'promote',
        summary:
            `${preview.year}년 진급 처리: 졸업·진급 ${graduated}명` +
            (moved.length > 0 ? `, ${moved.map((m) => `${m.from}→${m.to} ${m.count}명`).join(', ')}` : ''),
        count: total,
        ip,
    });

    return { year: preview.year, graduated, moved };
}
