import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { weeklyReports } from '@/lib/schema';
import { badRequest, withErrorHandling } from '@/lib/api-utils';
import { requireAdmin } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/department-admin';
import { buildAllWeeklyReports } from '@/lib/weekly-report';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/admin/weekly-report?date=YYYY-MM-DD — 전 부서 주일보고 현황 및 집계
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const date = req.nextUrl.searchParams.get('date') ?? '';
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');
    const data = await buildAllWeeklyReports(date);
    return NextResponse.json(data);
});

// POST /api/admin/weekly-report — 부서 주일보고 저장
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();
    const departmentId = typeof body.departmentId === 'string' ? body.departmentId : '';
    const date = typeof body.date === 'string' ? body.date : '';
    if (!UUID_RE.test(departmentId)) badRequest('부서를 선택해 주세요.');
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');

    const offering =
        body.offering === '' || body.offering === null || body.offering === undefined
            ? null
            : Math.max(0, Math.round(Number(body.offering)));
    if (offering !== null && !Number.isFinite(offering)) badRequest('헌금은 숫자로 입력해 주세요.');

    const worshipTopic = typeof body.worshipTopic === 'string' ? body.worshipTopic.trim() || null : null;
    const thisWeekActivity = typeof body.thisWeekActivity === 'string' ? body.thisWeekActivity.trim() || null : null;
    const nextWeekActivity = typeof body.nextWeekActivity === 'string' ? body.nextWeekActivity.trim() || null : null;
    const notes = typeof body.notes === 'string' ? body.notes.trim() || null : null;

    const [saved] = await db
        .insert(weeklyReports)
        .values({
            departmentId,
            date,
            offering,
            worshipTopic,
            thisWeekActivity,
            nextWeekActivity,
            notes,
            updatedBy: 'admin',
        })
        .onConflictDoUpdate({
            target: [weeklyReports.departmentId, weeklyReports.date],
            set: {
                offering: sql`excluded.offering`,
                worshipTopic: sql`excluded.worship_topic`,
                thisWeekActivity: sql`excluded.this_week_activity`,
                nextWeekActivity: sql`excluded.next_week_activity`,
                notes: sql`excluded.notes`,
                updatedBy: sql`excluded.updated_by`,
                updatedAt: sql`now()`,
            },
        })
        .returning();

    return NextResponse.json(saved);
});
