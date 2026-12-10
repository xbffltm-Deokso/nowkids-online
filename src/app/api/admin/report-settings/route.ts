import { NextRequest, NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { excludedWeeks, reportSheets } from '@/lib/schema';
import { badRequest, withErrorHandling } from '@/lib/api-utils';
import { requireAdmin } from '@/lib/admin-auth';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function extractSpreadsheetId(input: string): string {
    const trimmed = input.trim();
    const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(trimmed);
    return match ? match[1] : trimmed;
}

// GET /api/admin/report-settings — 연도별 시트 설정 + 평균 제외 주일 목록
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const [sheets, excluded] = await Promise.all([
        db.select().from(reportSheets).orderBy(desc(reportSheets.year)),
        db.select().from(excludedWeeks).orderBy(desc(excludedWeeks.date)),
    ]);
    return NextResponse.json({ sheets, excludedWeeks: excluded });
});

// POST /api/admin/report-settings — 시트 등록 또는 평균 제외 주일 추가
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json();

    if (body.type === 'sheet') {
        const year = Number(body.year);
        const raw = typeof body.sheetUrl === 'string' ? body.sheetUrl.trim() : '';
        if (!Number.isInteger(year) || year < 2020 || year > 2100) badRequest('연도를 올바르게 입력해 주세요.');
        if (!raw) badRequest('구글 시트 주소 또는 ID를 입력해 주세요.');
        const spreadsheetId = extractSpreadsheetId(raw);
        const sheetUrl = raw.startsWith('http') ? raw : `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

        const [saved] = await db
            .insert(reportSheets)
            .values({ year, spreadsheetId, sheetUrl })
            .onConflictDoUpdate({
                target: reportSheets.year,
                set: { spreadsheetId, sheetUrl, updatedAt: new Date() },
            })
            .returning();
        return NextResponse.json(saved);
    }

    if (body.type === 'excluded_week') {
        const date = typeof body.date === 'string' ? body.date : '';
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        if (!DATE_RE.test(date)) badRequest('날짜 형식은 YYYY-MM-DD여야 합니다.');
        if (!reason) badRequest('제외 사유(예: 설날, 추석)를 입력해 주세요.');

        const [saved] = await db
            .insert(excludedWeeks)
            .values({ date, reason })
            .onConflictDoUpdate({ target: excludedWeeks.date, set: { reason } })
            .returning();
        return NextResponse.json(saved);
    }

    badRequest('알 수 없는 설정 유형입니다.');
});

// DELETE /api/admin/report-settings?type=excluded_week&date=YYYY-MM-DD
export const DELETE = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const type = req.nextUrl.searchParams.get('type');
    if (type === 'excluded_week') {
        const date = req.nextUrl.searchParams.get('date') ?? '';
        if (!DATE_RE.test(date)) badRequest('올바른 날짜가 아닙니다.');
        await db.delete(excludedWeeks).where(eq(excludedWeeks.date, date));
        return NextResponse.json({ deleted: date });
    }
    badRequest('지원하지 않는 삭제 유형입니다.');
});
