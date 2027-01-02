import { sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { teacherAttendance } from '@/lib/schema';

export interface TeacherAttendanceInput {
    teacherId: string;
    present: boolean;
    reason: string | null;
}

// 교사 출결 저장 — 교역자 화면과 교사 링크가 함께 씀
// overwrite=false면 이미 있는 기록은 그대로 둠 (다른 사람이 먼저 입력한 값을 덮어쓰지 않음)
export async function writeTeacherAttendance(
    date: string,
    records: TeacherAttendanceInput[],
    updatedBy: 'admin' | 'link',
    overwrite: boolean
): Promise<void> {
    if (records.length === 0) return;
    // 같은 교사가 두 번 오면 마지막 값만. 동시에 저장해도 서로 막히지 않게 늘 같은 순서로 씀
    const values = [...new Map(records.map((r) => [r.teacherId, r])).values()]
        .sort((a, b) => (a.teacherId < b.teacherId ? -1 : 1))
        .map((r) => ({ teacherId: r.teacherId, date, present: r.present, reason: r.present ? null : r.reason, updatedBy }));
    const target = [teacherAttendance.teacherId, teacherAttendance.date];
    const insert = db.insert(teacherAttendance).values(values);
    if (!overwrite) {
        await insert.onConflictDoNothing({ target });
        return;
    }
    await insert.onConflictDoUpdate({
        target,
        set: {
            present: sql`excluded.present`,
            reason: sql`excluded.reason`,
            updatedBy: sql`excluded.updated_by`,
            updatedAt: sql`now()`,
        },
    });
}
