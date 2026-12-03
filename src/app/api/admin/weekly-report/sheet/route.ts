import { NextRequest, NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { adminLogs, reportSheets, weeklyReports } from '@/lib/schema';
import { ApiError, badRequest, withErrorHandling } from '@/lib/api-utils';
import { clientIp, requireAdmin } from '@/lib/admin-auth';
import { UUID_RE } from '@/lib/department-admin';
import { writeWeeklyReportToSheet } from '@/lib/google-sheets';
import { getDeptName } from '@/lib/weekly-report';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// POST /api/admin/weekly-report/sheet — 구글 시트 탭(MM.DD) 및 재적 탭 일괄 작성
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();
    const departmentId = typeof body.departmentId === 'string' ? body.departmentId : '';
    const date = typeof body.date === 'string' ? body.date : '';
    if (!UUID_RE.test(departmentId)) badRequest('부서를 선택해 주세요.');
    if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');

    const year = Number(date.slice(0, 4));
    const [sheet] = await db.select().from(reportSheets).where(eq(reportSheets.year, year));
    if (!sheet) {
        throw new ApiError(400, `${year}년 주일보고서 시트 주소가 아직 등록되지 않았습니다. 아래 시트 설정에서 먼저 등록해 주세요.`);
    }

    const { tabTitle } = await writeWeeklyReportToSheet(sheet.spreadsheetId, date);
    const now = new Date();

    await db
        .insert(weeklyReports)
        .values({
            departmentId,
            date,
            sheetWrittenAt: now,
            sheetWrittenBy: 'admin',
            updatedBy: 'admin',
        })
        .onConflictDoUpdate({
            target: [weeklyReports.departmentId, weeklyReports.date],
            set: {
                sheetWrittenAt: sql`excluded.sheet_written_at`,
                sheetWrittenBy: sql`excluded.sheet_written_by`,
                updatedAt: sql`now()`,
            },
        });

    const deptName = (await getDeptName(departmentId)) ?? '부서';
    await db.insert(adminLogs).values({
        action: 'report',
        summary: `${deptName} ${date} 주일보고서 시트 작성 (${tabTitle} 탭)`,
        count: 1,
        ip: clientIp(req),
    });

    return NextResponse.json({ tabTitle, sheetWrittenAt: now.toISOString() });
});
