import { NextRequest, NextResponse } from 'next/server';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { adminLogs, classes, students } from '@/lib/schema';
import { asList, asObject, badRequest, readJson, requireString, withErrorHandling } from '@/lib/api-utils';
import { clientIp, requireAdmin } from '@/lib/admin-auth';
import { findDepartment, UUID_RE } from '@/lib/department-admin';

const MAX_CHANGES = 1000;

// POST /api/admin/departments/:id/class-assign — 학생 관리 화면에서 고른 반을 한 번에 저장
// body: { changes: [{ studentId, classId | null }] }  (classId가 null이면 반에서 뺌)
export const POST = withErrorHandling(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    await requireAdmin(req);
    const { id } = await params;
    const dep = await findDepartment(id);

    const raw = asObject(await readJson(req)).changes;
    if (!Array.isArray(raw) || raw.length === 0) badRequest('바꾼 학생이 없습니다.');
    const list = asList(raw);
    if (list.length > MAX_CHANGES) badRequest(`한 번에 ${MAX_CHANGES}명까지 저장할 수 있습니다.`);

    const changes = new Map<string, string | null>();
    for (const item of list) {
        const o = asObject(item);
        const studentId = requireString(o.studentId, 'studentId');
        const classId = o.classId === null || o.classId === '' || o.classId === undefined ? null : o.classId;
        if (classId !== null && (typeof classId !== 'string' || !UUID_RE.test(classId))) badRequest('반이 올바르지 않습니다.');
        changes.set(studentId, classId);
    }

    // 모두 이 부서의 학생·반인지 확인
    const ids = [...changes.keys()];
    const [found, classRows] = await Promise.all([
        db
            .select({ id: students.id })
            .from(students)
            .where(and(eq(students.departmentId, id), inArray(students.id, ids))),
        db
            .select({ id: classes.id, name: classes.name })
            .from(classes)
            .where(and(eq(classes.departmentId, id), isNull(classes.archivedAt))),
    ]);
    if (found.length !== ids.length) badRequest('이 부서 학생이 아닌 학생이 있습니다. 새로고침 후 다시 해 주세요.');
    const classNameById = new Map(classRows.map((c) => [c.id, c.name]));
    for (const classId of changes.values()) {
        if (classId && !classNameById.has(classId)) badRequest('이 부서의 반이 아닌 반이 있습니다. 새로고침 후 다시 해 주세요.');
    }

    // 반별로 묶어 한 번에 갱신 (예전 반 번호 칸도 맞춤)
    const groups = new Map<string | null, string[]>();
    for (const [studentId, classId] of changes) groups.set(classId, [...(groups.get(classId) ?? []), studentId]);
    const queries = [...groups.entries()].map(([classId, studentIds]) =>
        db
            .update(students)
            .set({ classId, classNum: classId ? Number(/(\d+)\s*반/.exec(classNameById.get(classId) ?? '')?.[1] ?? 0) : 0 })
            .where(inArray(students.id, studentIds))
    );
    queries.push(
        db.insert(adminLogs).values({
            action: 'department',
            summary: `${dep.name} 반 배정 저장: ${changes.size}명`,
            count: changes.size,
            ip: clientIp(req),
        }) as never
    );
    await db.batch(queries as [(typeof queries)[number], ...typeof queries]);

    return NextResponse.json({ updated: changes.size });
});
