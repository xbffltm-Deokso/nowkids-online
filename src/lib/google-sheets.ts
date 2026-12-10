import { createSign } from 'crypto';
import { ApiError } from '@/lib/api-utils';
import { and, gte, lte } from 'drizzle-orm';
import { db } from '@/lib/db';
import { excludedWeeks } from '@/lib/schema';
import { buildAllWeeklyReports, type DepartmentWeeklyReportData } from '@/lib/weekly-report';

// Google Sheets REST API v4 클라이언트 (서비스 계정 JWT 인증, 추가 패키지 없음)
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

function base64url(input: string | Buffer): string {
    return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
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

// ───────────────────────── 시트 서식 도우미 ─────────────────────────
type Req = Record<string, unknown>;
type CellVal = string | number | null | undefined | { formula: string };
type Color = { red: number; green: number; blue: number };

const rgb = (red: number, green: number, blue: number): Color => ({
    red,
    green,
    blue,
});
// 2026 주일보고서와 같은 색
const C = {
    title: rgb(0.937, 0.937, 0.937),
    dark: rgb(0.6, 0.6, 0.6),
    dept: rgb(1, 0.949, 0.8),
    yellow: rgb(0.969, 0.945, 0.075),
    peach: rgb(0.988, 0.898, 0.804),
    newFriend: rgb(0.988, 0.961, 0.906),
    pink: rgb(0.957, 0.8, 0.8),
    white: rgb(1, 1, 1),
    red: rgb(1, 0, 0),
};

const BORDER = { style: 'SOLID', width: 1, color: rgb(0, 0, 0) };

function gridRange(sheetId: number, r1: number, c1: number, r2: number, c2: number) {
    return {
        sheetId,
        startRowIndex: r1,
        endRowIndex: r2,
        startColumnIndex: c1,
        endColumnIndex: c2,
    };
}

function toCell(v: CellVal) {
    if (v === null || v === undefined || v === '') return {};
    if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
    if (typeof v === 'object') return { userEnteredValue: { formulaValue: v.formula } };
    return { userEnteredValue: { stringValue: v } };
}

class SheetPainter {
    private readonly clearRequests: Req[] = [];
    private readonly baseRequests: Req[] = [];
    private readonly mainRequests: Req[] = [];
    constructor(readonly sheetId: number) {}

    // 기본 글꼴·정렬은 맨 앞에 두어 뒤의 굵게·색 서식을 덮어쓰지 않게 함
    get requests(): Req[] {
        return [...this.clearRequests, ...this.baseRequests, ...this.mainRequests];
    }

    push(req: Req) {
        this.mainRequests.push(req);
    }

    // 지우기·병합 해제는 무엇보다 먼저
    clear(req: Req) {
        this.clearRequests.push(req);
    }

    values(row: number, col: number, rows: CellVal[][]) {
        if (rows.length === 0) return;
        this.push({
            updateCells: {
                start: { sheetId: this.sheetId, rowIndex: row, columnIndex: col },
                rows: rows.map((r) => ({ values: r.map(toCell) })),
                fields: 'userEnteredValue',
            },
        });
    }

    format(r1: number, c1: number, r2: number, c2: number, f: Record<string, unknown>) {
        const fields = Object.keys(f)
            .map((k) => `userEnteredFormat.${k}`)
            .join(',');
        this.push({
            repeatCell: {
                range: gridRange(this.sheetId, r1, c1, r2, c2),
                cell: { userEnteredFormat: f },
                fields,
            },
        });
    }

    bg(r1: number, c1: number, r2: number, c2: number, color: Color) {
        this.format(r1, c1, r2, c2, { backgroundColor: color });
    }

    merge(r1: number, c1: number, r2: number, c2: number) {
        if (r2 - r1 <= 1 && c2 - c1 <= 1) return;
        this.push({
            mergeCells: {
                range: gridRange(this.sheetId, r1, c1, r2, c2),
                mergeType: 'MERGE_ALL',
            },
        });
    }

    borders(r1: number, c1: number, r2: number, c2: number) {
        this.push({
            updateBorders: {
                range: gridRange(this.sheetId, r1, c1, r2, c2),
                top: BORDER,
                bottom: BORDER,
                left: BORDER,
                right: BORDER,
                innerHorizontal: BORDER,
                innerVertical: BORDER,
            },
        });
    }

    base(r1: number, c1: number, r2: number, c2: number) {
        this.baseRequests.push({
            repeatCell: {
                range: gridRange(this.sheetId, r1, c1, r2, c2),
                cell: {
                    userEnteredFormat: {
                        horizontalAlignment: 'CENTER',
                        verticalAlignment: 'MIDDLE',
                        wrapStrategy: 'WRAP',
                        textFormat: { fontFamily: 'Arial', fontSize: 10 },
                    },
                },
                fields: 'userEnteredFormat(horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)',
            },
        });
    }

    widths(widths: number[], from = 0) {
        // 같은 너비가 이어지면 한 요청으로 묶음
        for (let i = 0; i < widths.length;) {
            let j = i + 1;
            while (j < widths.length && widths[j] === widths[i]) j++;
            this.push({
                updateDimensionProperties: {
                    range: {
                        sheetId: this.sheetId,
                        dimension: 'COLUMNS',
                        startIndex: from + i,
                        endIndex: from + j,
                    },
                    properties: { pixelSize: widths[i] },
                    fields: 'pixelSize',
                },
            });
            i = j;
        }
    }
}

function ageNumber(label: string): number | string {
    const n = parseInt(label, 10);
    return Number.isFinite(n) ? n : label;
}

const WEEKLY_HEADERS = [
    '부서',
    '연령',
    '학생재적',
    '학생출결',
    '평균출석',
    '최대출석',
    '교사재적',
    '교사출결',
    '교사결석사유',
    '',
    '헌금',
    '예배 주제\n(본문/설교제목 순서로)',
    '이번 주 교육활동',
    '다음 주 교육활동',
    '특이사항/건의사항',
];
const WEEKLY_WIDTHS = [100, 53, 64, 56, 63, 63, 63, 60, 78, 82, 76, 160, 140, 140, 249];
const COLS = WEEKLY_HEADERS.length; // A~O

// ───────────────────────── 탭 사이 참조 ─────────────────────────
// 2026 주일보고서처럼 칸끼리 함수로 이어 둠. 시트에서 출석 숫자나 결석 교사를 손으로 고쳐도
// 합계·총합·교사출결·재적 탭 누적·평균이 따라 바뀜.
type AllReports = Awaited<ReturnType<typeof buildAllWeeklyReports>>;

const quoteTab = (title: string) => `'${title.replace(/'/g, "''")}'`;
const a1 = (col: number, row0: number) => `${colLetter(col)}${row0 + 1}`;
const ref = (tab: string, col: number, row0: number) => `${quoteTab(tab)}!$${colLetter(col)}$${row0 + 1}`;
const f = (formula: string): CellVal => ({ formula });

// 재적 탭 배치(0부터 세는 행 번호). 주차 탭이 이 위치를 참조하므로 먼저 계산
interface EnrolledLayout {
    blocks: { start: number; sumRow: number; ageRows: Map<string, number> }[];
    totalRow: number;
    deptRow0: number; // 오른쪽 부서별 출석 첫 행
    ageRow0: number; // 오른쪽 연령별 출석 첫 행
    ageLabels: string[];
}

function deptAges(dept: DepartmentWeeklyReportData) {
    const ages = dept.ageRows.filter((a) => a.ageLabel !== '새친구');
    return ages.length > 0 ? ages : [{ ageLabel: '-', enrolled: 0, present: 0 }];
}

function enrolledLayout(schoolDepts: DepartmentWeeklyReportData[]): EnrolledLayout {
    let r = 1;
    const blocks = schoolDepts.map((dept) => {
        const ageRows = new Map<string, number>();
        const start = r;
        for (const a of deptAges(dept)) ageRows.set(a.ageLabel, r++);
        const sumRow = r++;
        return { start, sumRow, ageRows };
    });
    const deptRow0 = 1;
    const ageRow0 = deptRow0 + schoolDepts.length + 2;
    return { blocks, totalRow: r, deptRow0, ageRow0, ageLabels: [...AGE_LIST, '기타'] };
}

// 주차 탭에서 재적 탭이 가져갈 칸 위치
interface WeeklyRefs {
    deptSumRows: number[]; // 부서별 학생출결 합계 행
    ageTotalRows: Map<string, number>; // 연령 합계 표의 행
}

// ───────────────────────── 주차 탭(MM.DD) ─────────────────────────
function paintWeeklyTab(p: SheetPainter, date: string, all: AllReports, layout: EnrolledLayout): WeeklyRefs {
    const schoolDepts = all.departments.filter((d) => d.kind === 'school');
    const reportOnlyDepts = all.departments.filter((d) => d.kind === 'report_only');
    const [y, m, d] = date.split('-').map(Number);

    // 1행 제목, 2행 날짜
    p.values(0, 0, [
        ['', '지금세대교육부 주일보고서'],
        ['Date', `${y}년 ${m}월 ${d}일 주일`],
    ]);
    p.merge(0, 1, 1, COLS - 1);
    p.bg(0, 0, 1, COLS, C.title);
    p.format(0, 1, 1, 2, {
        textFormat: { bold: true, fontSize: 12, fontFamily: 'Arial' },
    });
    p.merge(1, 1, 2, COLS);
    p.bg(1, 0, 2, 1, C.dark);
    p.format(1, 0, 2, 1, {
        textFormat: { foregroundColor: C.white, fontFamily: 'Arial', bold: true },
    });
    p.borders(1, 0, 2, COLS);

    // 3~4행 머리글
    p.values(2, 0, [WEEKLY_HEADERS, ['', '', '', '', '', '', '', '', '이름', '사유']]);
    for (let c = 0; c < COLS; c++) {
        if (c === 8) p.merge(2, 8, 3, 10);
        else if (c !== 9) p.merge(2, c, 4, c + 1);
    }
    p.bg(2, 0, 4, 1, C.dept);
    p.bg(2, 3, 4, 4, C.yellow);
    p.bg(2, 4, 4, 6, C.peach);
    p.bg(2, 7, 4, 8, C.yellow);
    p.format(2, 0, 4, COLS, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });

    // 부서 블록
    let r = 4;
    const tableStart = r;
    const deptTops: number[] = [];
    const deptSumRows: number[] = [];
    const ageCells = new Map<string, number[]>(); // 연령 → 학생출결 칸 행들
    schoolDepts.forEach((dept, i) => {
        const block = paintDeptBlock(p, r, dept, i, layout);
        deptTops.push(r);
        deptSumRows.push(block.sumRow);
        for (const [label, row] of block.ageRows) ageCells.set(label, [...(ageCells.get(label) ?? []), row]);
        r = block.end;
    });

    // 총합
    const colSum = (c: number) => f(`=SUM(${a1(c, tableStart)}:${a1(c, r - 1)})`);
    p.values(r, 0, [
        [
            '총합',
            '',
            colSum(2),
            f(`=${deptSumRows.map((x) => a1(3, x)).join('+') || '0'}`),
            f(`=${deptTops.map((x) => `ROUNDDOWN(${a1(4, x)})`).join('+') || '0'}`),
            colSum(5),
            colSum(6),
            colSum(7),
            '',
            '',
            colSum(10),
        ],
    ]);
    // A열은 고정 열이라 A:B를 병합할 수 없다(구글 시트 제한). 총합은 A에만 둔다.
    p.merge(r, 8, r + 1, 10);
    p.merge(r, 11, r + 1, COLS);
    p.bg(r, 0, r + 1, COLS, C.title);
    p.format(r, 0, r + 1, COLS, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    p.format(r, 10, r + 1, 11, {
        numberFormat: { type: 'CURRENCY', pattern: '[$₩-412]#,##0' },
    });
    const tableEnd = r + 1;
    p.base(0, 0, tableEnd, COLS);
    p.borders(2, 0, tableEnd, COLS);
    // 텍스트 칸(예배 주제~특이사항)은 왼쪽 정렬이 읽기 편함
    p.format(4, 14, tableEnd, 15, { horizontalAlignment: 'LEFT' });
    r = tableEnd + 1;

    // 교역자동정 + 교육2부 부서 특이사항
    const noteRows = Math.max(3, reportOnlyDepts.length + 1);
    p.values(r, 0, [['교역자동정', '', '', '', '', '', '', '', '', '', '부서', '특이사항']]);
    reportOnlyDepts.forEach((dept, i) => p.values(r + 1 + i, 10, [[dept.departmentName, dept.report.notes]]));
    p.merge(r, 0, r + noteRows, 1);
    p.merge(r, 1, r + noteRows, 10);
    for (let i = 0; i < noteRows; i++) p.merge(r + i, 11, r + i + 1, COLS);
    p.base(r, 0, r + noteRows, COLS);
    p.format(r, 1, r + noteRows, 2, {
        horizontalAlignment: 'LEFT',
        verticalAlignment: 'TOP',
    });
    p.format(r + 1, 11, r + noteRows, 12, { horizontalAlignment: 'LEFT' });
    p.bg(r, 0, r + noteRows, 1, C.dept);
    p.bg(r, 10, r + 1, COLS, C.dept);
    p.borders(r, 0, r + noteRows, 10);
    p.borders(r, 10, r + noteRows, COLS);
    r += noteRows + 1;

    // 연령 합계: 재적은 재적 탭, 출석은 위 부서 칸을 더함
    const ageTotalRows = new Map<string, number>();
    if (all.ageTotals.length > 0) {
        const enrolledRows = (label: string) => layout.blocks.map((b) => b.ageRows.get(label)).filter((x): x is number => x !== undefined);
        p.values(r, 0, [
            ['연령 합계', '재적', '출석'],
            ...all.ageTotals.map((a, i) => {
                ageTotalRows.set(a.ageLabel, r + 1 + i);
                const er = enrolledRows(a.ageLabel);
                const pr = ageCells.get(a.ageLabel) ?? [];
                return [
                    ageNumber(a.ageLabel),
                    er.length ? f(`=${er.map((x) => ref(ENROLLED_TAB, 2, x)).join('+')}`) : a.enrolled,
                    pr.length ? f(`=${pr.map((x) => a1(3, x)).join('+')}`) : a.present,
                ];
            }),
        ]);
        const end = r + 1 + all.ageTotals.length;
        p.base(r, 0, end, 3);
        p.bg(r, 0, r + 1, 3, C.dept);
        p.format(r, 0, r + 1, 3, {
            textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
        });
        p.bg(r + 1, 2, end, 3, C.yellow);
        p.borders(r, 0, end, 3);
    }

    p.widths(WEEKLY_WIDTHS);
    return { deptSumRows, ageTotalRows };
}

function paintDeptBlock(
    p: SheetPainter,
    start: number,
    dept: DepartmentWeeklyReportData,
    index: number,
    layout: EnrolledLayout
): { end: number; sumRow: number; ageRows: Map<string, number> } {
    const ageRows = deptAges(dept);
    const block = layout.blocks[index];
    const statRow = layout.deptRow0 + index;
    const absent = dept.absentTeachers;
    const height = Math.max(ageRows.length + 2, absent.length);
    const extra = height - (ageRows.length + 2); // 결석 교사가 많을 때 마지막 연령 줄을 늘림
    const end = start + height;
    const newFriendRow = end - 2;
    const sumRow = end - 1;

    const rows: CellVal[][] = Array.from({ length: height }, () => Array(COLS).fill(''));
    rows[0][0] = dept.departmentName;
    // 재적·평균·최대는 재적 탭에서, 교사출결은 교사재적 − 결석 교사 이름 수
    rows[0][2] = block ? f(`=${ref(ENROLLED_TAB, 2, block.sumRow)}`) : dept.studentEnrolled;
    rows[0][4] = f(`=${ref(ENROLLED_TAB, 6, statRow)}`);
    rows[0][5] = f(`=${ref(ENROLLED_TAB, 5, statRow)}`);
    rows[0][6] = block ? f(`=${ref(ENROLLED_TAB, 3, block.sumRow)}`) : dept.teacherEnrolled;
    rows[0][7] = f(`=${a1(6, start)}-COUNTA(${a1(8, start)}:${a1(8, end - 1)})`);
    rows[0][10] = dept.report.offering ?? '';
    rows[0][11] = dept.report.worshipTopic;
    rows[0][12] = dept.report.thisWeekActivity;
    rows[0][13] = dept.report.nextWeekActivity;
    rows[0][14] = dept.report.notes;
    ageRows.forEach((a, i) => {
        rows[i][1] = ageNumber(a.ageLabel);
        rows[i][3] = a.present;
    });
    rows[newFriendRow - start][1] = '새친구';
    rows[newFriendRow - start][3] = dept.newFriendPresent;
    rows[sumRow - start][1] = '합계';
    rows[sumRow - start][3] = f(`=SUM(${a1(3, start)}:${a1(3, sumRow - 1)})`);
    const ageRowMap = new Map(ageRows.map((a, i) => [a.ageLabel, start + i] as [string, number]));
    absent.forEach((a, i) => {
        rows[i][8] = a.name;
        rows[i][9] = a.reason ?? '';
    });
    p.values(start, 0, rows);

    for (const c of [0, 2, 4, 5, 6, 7, 10, 11, 12, 13, 14]) p.merge(start, c, end, c + 1);
    if (extra > 0) {
        const last = start + ageRows.length - 1;
        p.merge(last, 1, last + 1 + extra, 2);
        p.merge(last, 3, last + 1 + extra, 4);
    }

    p.bg(start, 0, end, 1, C.dept);
    p.bg(start, 3, end, 4, C.yellow);
    p.bg(start, 4, end, 6, C.peach);
    p.bg(start, 7, end, 8, C.yellow);
    p.bg(newFriendRow, 1, newFriendRow + 1, 2, C.dept);
    p.bg(newFriendRow, 3, newFriendRow + 1, 4, C.newFriend);
    p.bg(sumRow, 1, sumRow + 1, 2, C.pink);
    p.format(sumRow, 3, sumRow + 1, 4, {
        textFormat: {
            bold: true,
            foregroundColor: C.red,
            fontFamily: 'Arial',
            fontSize: 10,
        },
    });
    p.format(start, 4, end, 5, {
        numberFormat: { type: 'NUMBER', pattern: '0.00' },
    });
    p.format(start, 10, end, 11, {
        numberFormat: { type: 'CURRENCY', pattern: '[$₩-412]#,##0' },
    });
    p.format(start, 0, start + 1, 1, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    return { end, sumRow, ageRows: ageRowMap };
}

// ───────────────────────── 재적 탭(한 해 누적) ─────────────────────────
export const ENROLLED_TAB = '지금세대교육부 재적';
const AGE_LIST = Array.from({ length: 18 }, (_, i) => `${i + 2}세`); // 2세~19세
const WEEK_COL0 = 8; // I열부터 주차
const LEFT_CLEAR_ROWS = 300;

function sundaysOfYear(year: number): string[] {
    const d = new Date(Date.UTC(year, 0, 1));
    while (d.getUTCDay() !== 0) d.setUTCDate(d.getUTCDate() + 1);
    const out: string[] = [];
    while (d.getUTCFullYear() === year) {
        out.push(d.toISOString().slice(0, 10));
        d.setUTCDate(d.getUTCDate() + 7);
    }
    return out;
}

function colLetter(index: number): string {
    let n = index + 1;
    let s = '';
    while (n > 0) {
        const m = (n - 1) % 26;
        s = String.fromCharCode(65 + m) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

function paintEnrolledTab(
    p: SheetPainter,
    date: string,
    all: AllReports,
    excluded: Set<string>,
    layout: EnrolledLayout,
    weeklyTab: string,
    weeklyRefs: WeeklyRefs
) {
    const schoolDepts = all.departments.filter((d) => d.kind === 'school');
    const sundays = sundaysOfYear(all.year);
    const weekIdx = sundays.indexOf(date);
    const lastCol = colLetter(WEEK_COL0 + sundays.length - 1);
    const firstCol = colLetter(WEEK_COL0);

    // ── 왼쪽(A~D): 지금 재적 상태로 매번 새로 씀
    p.clear({ unmergeCells: { range: gridRange(p.sheetId, 0, 0, LEFT_CLEAR_ROWS, 4) } });
    p.clear({
        updateCells: {
            range: gridRange(p.sheetId, 0, 0, LEFT_CLEAR_ROWS, 4),
            fields: 'userEnteredValue,userEnteredFormat',
        },
    });
    // 연령별 재적·교사 재적은 DB 값, 합계·총합은 함수
    const left: CellVal[][] = [['부서', '연령', '학생재적', '교사재적']];
    const blocks: { start: number; end: number }[] = [];
    schoolDepts.forEach((dept, i) => {
        const b = layout.blocks[i];
        deptAges(dept).forEach((a, j) => left.push([j === 0 ? dept.departmentName : '', ageNumber(a.ageLabel), a.enrolled, '']));
        left.push(['', '합계', f(`=SUM(${a1(2, b.start)}:${a1(2, b.sumRow - 1)})`), dept.teacherEnrolled]);
        blocks.push({ start: b.start, end: b.sumRow + 1 });
    });
    const sumOf = (c: number) => f(`=${layout.blocks.map((b) => a1(c, b.sumRow)).join('+') || '0'}`);
    left.push(['총합', '', sumOf(2), sumOf(3)]);
    p.values(0, 0, left);
    p.base(0, 0, left.length, 4);
    p.bg(0, 0, 1, 4, C.title);
    p.format(0, 0, 1, 4, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    for (const b of blocks) {
        p.merge(b.start, 0, b.end, 1);
        p.bg(b.start, 0, b.end, 1, C.dept);
        p.bg(b.end - 1, 1, b.end, 2, C.pink);
        p.format(b.end - 1, 1, b.end, 4, {
            textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
        });
    }
    p.merge(left.length - 1, 0, left.length, 2);
    p.bg(left.length - 1, 0, left.length, 4, C.title);
    p.format(left.length - 1, 0, left.length, 4, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    p.borders(0, 0, left.length, 4);

    // ── 오른쪽(E~): 부서·연령별 주차 출석 누적
    const { deptRow0, ageRow0, ageLabels } = layout;
    const ageHeaderRow = ageRow0 - 1;
    const rightEnd = ageRow0 + ageLabels.length;

    const excludedCriteria = sundays
        .map((s, i) => (excluded.has(s) ? colLetter(WEEK_COL0 + i) : null))
        .filter((c): c is string => c !== null);
    const statFormulas = (row: number): CellVal[] => {
        const rng = `${firstCol}${row}:${lastCol}${row}`;
        const exclusion = excludedCriteria.length
            ? `(${rng}>0)*${excludedCriteria.map((c) => `(COLUMN(${rng})<>COLUMN(${c}${row}))`).join('*')}`
            : `(${rng}>0)`;
        return [
            { formula: `=IFERROR(MAX(${rng}),0)` },
            {
                formula: `=IFERROR(SUMPRODUCT(${rng}*${exclusion})/SUMPRODUCT(${exclusion}),0)`,
            },
            { formula: `=IFERROR(AVERAGEIF(${rng},">0"),0)` },
        ];
    };

    const header: CellVal[] = ['부서명', '최대 출석', '명절 제외', '평균 출석'];
    sundays.forEach((s) => {
        const [yy, mm, dd] = s.split('-').map(Number);
        header.push({ formula: `=DATE(${yy},${mm},${dd})` });
    });
    p.values(0, 4, [header]);
    schoolDepts.forEach((dept, i) => p.values(deptRow0 + i, 4, [[dept.departmentName, ...statFormulas(deptRow0 + i + 1)]]));
    p.values(ageHeaderRow, 4, [['연령별 출석']]);
    ageLabels.forEach((label, i) => p.values(ageRow0 + i, 4, [[ageNumber(label), ...statFormulas(ageRow0 + i + 1)]]));

    // 이번 주 칸: 그 주 탭의 합계 칸을 참조(2026 재적 탭과 같은 방식)
    if (weekIdx >= 0) {
        const col = WEEK_COL0 + weekIdx;
        p.values(
            deptRow0,
            col,
            weeklyRefs.deptSumRows.map((row) => [f(`=IFERROR(${ref(weeklyTab, 3, row)})`)])
        );
        const rowsByAge = new Map<string, number[]>();
        for (const [label, row] of weeklyRefs.ageTotalRows) {
            const key = AGE_LIST.includes(label) ? label : '기타';
            rowsByAge.set(key, [...(rowsByAge.get(key) ?? []), row]);
        }
        p.values(
            ageRow0,
            col,
            ageLabels.map((l) => {
                const rows = rowsByAge.get(l);
                return [rows ? f(`=IFERROR(${rows.map((row) => ref(weeklyTab, 2, row)).join('+')})`) : 0];
            })
        );
    }

    const rightC2 = WEEK_COL0 + sundays.length;
    p.base(0, 4, rightEnd, rightC2);
    p.bg(0, 4, 1, rightC2, C.title);
    p.format(0, 4, 1, rightC2, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    p.format(0, WEEK_COL0, 1, rightC2, {
        numberFormat: { type: 'DATE', pattern: 'M/D' },
    });
    p.format(deptRow0, 6, rightEnd, 8, {
        numberFormat: { type: 'NUMBER', pattern: '0.00' },
    });
    p.bg(deptRow0, 4, rightEnd, 5, C.dept);
    p.bg(deptRow0, 5, rightEnd, 8, C.peach);
    // 명절 등 제외 주일은 회색으로 표시
    p.bg(0, WEEK_COL0, rightEnd, rightC2, C.white);
    sundays.forEach((s, i) => {
        if (excluded.has(s)) p.bg(0, WEEK_COL0 + i, rightEnd, WEEK_COL0 + i + 1, C.title);
    });
    p.bg(ageHeaderRow, 4, ageHeaderRow + 1, rightC2, C.white);
    p.format(ageHeaderRow, 4, ageHeaderRow + 1, 5, {
        textFormat: { bold: true, fontFamily: 'Arial', fontSize: 10 },
    });
    p.borders(0, 4, deptRow0 + schoolDepts.length, rightC2);
    p.borders(ageRow0, 4, rightEnd, rightC2);
    p.widths([90, 55, 60, 60, 90, 65, 65, 65]);
    p.widths(Array(sundays.length).fill(46), WEEK_COL0);
}

// ───────────────────────── 시트 작성 ─────────────────────────
interface SheetMeta {
    sheets?: {
        properties?: { sheetId?: number; title?: string; index?: number };
    }[];
}

function newSheetId(): number {
    return Math.floor(Math.random() * 2_000_000_000) + 1;
}

// 주일보고서 출력: MM.DD 탭을 올해 양식 모양으로 새로 그리고, 재적 탭을 현재 재적·이번 주 출석으로 갱신
export async function writeWeeklyReportToSheet(spreadsheetId: string, date: string): Promise<{ tabTitle: string }> {
    const token = await getAccessToken();
    const tabTitle = `${date.slice(5, 7)}.${date.slice(8, 10)}`;
    const year = Number(date.slice(0, 4));
    const [all, excludedRows, meta] = await Promise.all([
        buildAllWeeklyReports(date),
        db
            .select({ date: excludedWeeks.date })
            .from(excludedWeeks)
            .where(and(gte(excludedWeeks.date, `${year}-01-01`), lte(excludedWeeks.date, `${year}-12-31`))),
        sheetsFetch<SheetMeta>(
            token,
            `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.sheetId,sheets.properties.title`
        ),
    ]);
    const excluded = new Set(excludedRows.map((e) => e.date));
    const existing = new Map((meta.sheets ?? []).map((s) => [s.properties?.title ?? '', s.properties?.sheetId ?? 0]));

    const requests: Req[] = [];

    // 재적 탭: 없으면 맨 앞에 만들고, 있으면 그대로 두고 값만 갱신
    let enrolledId = existing.get(ENROLLED_TAB);
    if (enrolledId === undefined) {
        enrolledId = newSheetId();
        requests.push({
            addSheet: {
                properties: {
                    sheetId: enrolledId,
                    title: ENROLLED_TAB,
                    index: 0,
                    gridProperties: {
                        rowCount: LEFT_CLEAR_ROWS,
                        columnCount: WEEK_COL0 + 54,
                        frozenRowCount: 1,
                        frozenColumnCount: 0,
                    },
                },
            },
        });
    }

    // 주차 탭: 같은 날짜를 다시 출력하면 새로 그림
    const oldWeeklyId = existing.get(tabTitle);
    if (oldWeeklyId !== undefined) requests.push({ deleteSheet: { sheetId: oldWeeklyId } });
    const weeklyId = newSheetId();
    requests.push({
        addSheet: {
            properties: {
                sheetId: weeklyId,
                title: tabTitle,
                index: 1,
                gridProperties: {
                    rowCount: 150,
                    columnCount: COLS,
                    frozenRowCount: 4,
                    frozenColumnCount: 1,
                },
            },
        },
    });

    const layout = enrolledLayout(all.departments.filter((d) => d.kind === 'school'));
    const weekly = new SheetPainter(weeklyId);
    const weeklyRefs = paintWeeklyTab(weekly, date, all, layout);
    const enrolled = new SheetPainter(enrolledId);
    paintEnrolledTab(enrolled, date, all, excluded, layout, tabTitle, weeklyRefs);

    await sheetsFetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({
            requests: [...requests, ...weekly.requests, ...enrolled.requests],
        }),
    });

    return { tabTitle };
}
