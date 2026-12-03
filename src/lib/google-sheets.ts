import { createSign } from 'crypto';
import { ApiError } from '@/lib/api-utils';
import { buildAllWeeklyReports } from '@/lib/weekly-report';

// Google Sheets REST API v4 클라이언트 (서비스 계정 JWT 인증, 추가 패키지 없음)
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

function base64url(input: string | Buffer): string {
    return Buffer.from(input)
        .toString('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');
}

async function getAccessToken(): Promise<string> {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    if (!email || !rawKey) {
        throw new ApiError(
            503,
            '구글 서비스 계정 환경변수(GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)가 설정되지 않았습니다.'
        );
    }
    const privateKey = rawKey.replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = base64url(
        JSON.stringify({
            iss: email,
            scope: SHEETS_SCOPE,
            aud: TOKEN_URL,
            iat: now,
            exp: now + 3600,
        })
    );
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    const signature = base64url(signer.sign(privateKey));

    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${header}.${claim}.${signature}`,
        }),
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
        throw new ApiError(502, `구글 인증 실패: ${data?.error_description || data?.error || res.status}`);
    }
    return data.access_token;
}

async function sheetsFetch<T>(token: string, url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
        ...init,
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(init?.headers ?? {}),
        },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        throw new ApiError(502, `구글 시트 오류: ${data?.error?.message || res.status}`);
    }
    return data as T;
}

async function ensureSheetTab(token: string, spreadsheetId: string, title: string): Promise<void> {
    const meta = await sheetsFetch<{ sheets?: { properties?: { title?: string } }[] }>(
        token,
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`
    );
    const exists = (meta.sheets ?? []).some((s) => s.properties?.title === title);
    if (exists) return;

    await sheetsFetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
            requests: [{ addSheet: { properties: { title } } }],
        }),
    });
}

// 주일보고서 시트 탭(MM.DD)과 재적 탭을 DB 기준 값으로 일괄 작성
export async function writeWeeklyReportToSheet(spreadsheetId: string, date: string): Promise<{ tabTitle: string }> {
    const token = await getAccessToken();
    const tabTitle = `${date.slice(5, 7)}.${date.slice(8, 10)}`;
    const all = await buildAllWeeklyReports(date);

    await ensureSheetTab(token, spreadsheetId, tabTitle);
    await ensureSheetTab(token, spreadsheetId, '재적');

    const schoolDepts = all.departments.filter((d) => d.kind === 'school');
    const reportOnlyDepts = all.departments.filter((d) => d.kind === 'report_only');

    const weeklyRows: (string | number)[][] = [
        [
            '부서',
            '연령',
            '학생재적',
            '학생출결',
            '평균출석',
            '최대출석',
            '교사재적',
            '교사출결',
            '교사결석사유',
            '헌금',
            '예배 주제',
            '이번 주 교육활동',
            '다음 주 교육활동',
            '특이사항/건의사항',
        ],
    ];

    for (const d of schoolDepts) {
        const absentText = d.absentTeachers
            .map((a) => `${a.name}${a.reason ? `(${a.reason})` : ''}`)
            .join(', ');
        const rows = d.ageRows.length > 0 ? d.ageRows : [{ ageLabel: '-', enrolled: d.studentEnrolled, present: d.studentPresent }];
        rows.forEach((ar, idx) => {
            weeklyRows.push([
                idx === 0 ? d.departmentName : '',
                ar.ageLabel,
                ar.enrolled,
                ar.present,
                idx === 0 ? d.avgAttendance : '',
                idx === 0 ? d.maxAttendance : '',
                idx === 0 ? d.teacherEnrolled : '',
                idx === 0 ? d.teacherPresent : '',
                idx === 0 ? absentText : '',
                idx === 0 ? (d.report.offering ?? 0) : '',
                idx === 0 ? d.report.worshipTopic : '',
                idx === 0 ? d.report.thisWeekActivity : '',
                idx === 0 ? d.report.nextWeekActivity : '',
                idx === 0 ? d.report.notes : '',
            ]);
        });
    }

    weeklyRows.push([
        '총합',
        '',
        all.totals.studentEnrolled,
        all.totals.studentPresent + all.totals.newFriendPresent,
        '',
        '',
        all.totals.teacherEnrolled,
        all.totals.teacherPresent,
        '',
        all.totals.offering,
        '',
        '',
        '',
        '',
    ]);

    if (all.ageTotals.length > 0) {
        weeklyRows.push([]);
        weeklyRows.push(['연령 합계', '재적', '출결']);
        for (const a of all.ageTotals) {
            weeklyRows.push([a.ageLabel, a.enrolled, a.present]);
        }
    }

    if (reportOnlyDepts.length > 0) {
        weeklyRows.push([]);
        weeklyRows.push(['교육2부 부서', '특이사항/건의사항']);
        for (const d of reportOnlyDepts) {
            weeklyRows.push([d.departmentName, d.report.notes]);
        }
    }

    const enrolledRows: (string | number)[][] = [
        ['부서', '학생재적', `${tabTitle} 출석`, '새친구', '올해 평균', '올해 최대', '교사재적'],
        ...schoolDepts.map((d) => [
            d.departmentName,
            d.studentEnrolled,
            d.studentPresent,
            d.newFriendPresent,
            d.avgAttendance,
            d.maxAttendance,
            d.teacherEnrolled,
        ]),
    ];

    await sheetsFetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: [
                { range: `'${tabTitle}'!A1`, values: weeklyRows },
                { range: `'재적'!A1`, values: enrolledRows },
            ],
        }),
    });

    return { tabTitle };
}
