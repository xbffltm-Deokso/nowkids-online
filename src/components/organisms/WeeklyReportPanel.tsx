'use client';

import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import CircularProgress from '@mui/material/CircularProgress';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import DateSelector from '@/components/molecules/DateSelector';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import ReportSettingsCard from '@/components/organisms/ReportSettingsCard';
import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';
import { getSundayOfCurrentWeek } from '@/utils/dateUtils';
import type { DepartmentWeeklyReportData } from '@/lib/weekly-report';

interface OverviewResponse {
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
}

export default function WeeklyReportPanel() {
    const { withPassword, dialogProps } = useAdminPassword();
    const [date, setDate] = useState(getSundayOfCurrentWeek());
    const [data, setData] = useState<OverviewResponse | null>(null);
    const [selectedId, setSelectedId] = useState('');
    const [form, setForm] = useState({
        offering: '',
        worshipTopic: '',
        thisWeekActivity: '',
        nextWeekActivity: '',
        notes: '',
    });
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [writingSheet, setWritingSheet] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    setLoading(true);
                    try {
                        const res = await fetch(`/api/admin/weekly-report?date=${date}`, {
                            headers: adminHeaders(password),
                        });
                        const json = await res.json();
                        if (!res.ok) throw new Error(json?.error || '주일보고 불러오기 실패');
                        // 보고만 하는 부서(교육2부 등)는 출석 부서 뒤로
                        json.departments = [...json.departments].sort(
                            (a: DepartmentWeeklyReportData, b: DepartmentWeeklyReportData) =>
                                Number(a.kind === 'report_only') - Number(b.kind === 'report_only')
                        );
                        setData(json);
                        setSelectedId((prev) =>
                            json.departments.some((d: DepartmentWeeklyReportData) => d.departmentId === prev)
                                ? prev
                                : (json.departments[0]?.departmentId ?? '')
                        );
                    } finally {
                        setLoading(false);
                    }
                },
                (err) => setError(err.message)
            ),
        [date, withPassword]
    );

    useEffect(() => {
        load();
    }, [load]);

    const current = data?.departments.find((d) => d.departmentId === selectedId) ?? null;

    useEffect(() => {
        if (!current) return;
        setForm({
            offering: current.report.offering !== null ? String(current.report.offering) : '',
            worshipTopic: current.report.worshipTopic,
            thisWeekActivity: current.report.thisWeekActivity || current.prevNextWeekActivity,
            nextWeekActivity: current.report.nextWeekActivity,
            notes: current.report.notes,
        });
    }, [current]);

    const handleSave = () => {
        if (!current) return;
        setError(null);
        setMessage(null);
        withPassword(
            async (password) => {
                setSaving(true);
                try {
                    const res = await fetch('/api/admin/weekly-report', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Admin-Password': encodeURIComponent(password),
                        },
                        body: JSON.stringify({
                            departmentId: current.departmentId,
                            date,
                            offering: form.offering === '' ? null : Number(form.offering),
                            worshipTopic: form.worshipTopic,
                            thisWeekActivity: form.thisWeekActivity,
                            nextWeekActivity: form.nextWeekActivity,
                            notes: form.notes,
                        }),
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json?.error || '저장 실패');
                    setMessage(`${current.departmentName} ${date} 주일보고가 저장되었습니다.`);
                    await load();
                } finally {
                    setSaving(false);
                }
            },
            (err) => setError(err.message)
        );
    };

    const handleWriteSheet = () => {
        if (!current) return;
        setError(null);
        setMessage(null);
        withPassword(
            async (password) => {
                setWritingSheet(true);
                try {
                    const res = await fetch('/api/admin/weekly-report/sheet', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Admin-Password': encodeURIComponent(password),
                        },
                        body: JSON.stringify({ departmentId: current.departmentId, date }),
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json?.error || '시트 작성 실패');
                    setMessage(`구글 시트 "${json.tabTitle}" 탭과 재적 탭 작성이 완료되었습니다.`);
                    await load();
                } finally {
                    setWritingSheet(false);
                }
            },
            (err) => setError(err.message)
        );
    };

    return (
        <Stack spacing={3}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="주일보고를 저장하거나 시트에 작성합니다." />

            <Paper sx={{ p: 2.5 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
                    <TypographyAtom variant="h6" fontWeight={700}>
                        주일보고
                    </TypographyAtom>
                    <DateSelector date={date} onDateChange={setDate} />
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 2 }}>
                    {data?.departments.map((d) => (
                        <Chip
                            key={d.departmentId}
                            label={`${d.departmentName}${d.kind === 'report_only' ? ' (보고)' : ''}`}
                            color={d.departmentId === selectedId ? 'primary' : d.report.sheetWrittenAt ? 'success' : 'default'}
                            variant={d.departmentId === selectedId ? 'filled' : 'outlined'}
                            onClick={() => setSelectedId(d.departmentId)}
                        />
                    ))}
                </Stack>
            </Paper>

            {error && (
                <Alert severity="error" onClose={() => setError(null)}>
                    {error}
                </Alert>
            )}
            {message && (
                <Alert severity="success" onClose={() => setMessage(null)}>
                    {message}
                </Alert>
            )}
            {loading && <CircularProgress size={24} />}

            {current && (
                <Paper sx={{ p: 3 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
                        <Stack direction="row" spacing={1} alignItems="center">
                            <TypographyAtom variant="h6" fontWeight={700}>
                                {current.departmentName} ({date})
                            </TypographyAtom>
                            {current.report.sheetWrittenAt ? (
                                <Chip
                                    size="small"
                                    color="success"
                                    label={`시트 작성 완료 · ${new Date(current.report.sheetWrittenAt).toLocaleString('ko-KR')}`}
                                />
                            ) : (
                                <Chip size="small" label={current.report.updatedAt ? '저장됨 (시트 미작성)' : '작성 전'} />
                            )}
                        </Stack>
                        <Stack direction="row" spacing={1}>
                            <Button variant="contained" onClick={handleSave} disabled={saving}>
                                {saving ? '저장 중...' : '보고 저장'}
                            </Button>
                            <Button variant="outlined" color="success" onClick={handleWriteSheet} disabled={writingSheet}>
                                {writingSheet ? '작성 중...' : '주일보고서 시트 작성'}
                            </Button>
                        </Stack>
                    </Stack>

                    {current.kind === 'school' && (
                        <Stack spacing={2} sx={{ mb: 2.5 }}>
                            <Alert severity="info">
                                학생 재적 <b>{current.studentEnrolled}명</b> · 출석 <b>{current.studentPresent}명</b> (새친구{' '}
                                <b>{current.newFriendPresent}명</b>) · 올해 평균 <b>{current.avgAttendance}명</b> · 최대{' '}
                                <b>{current.maxAttendance}명</b> | 교사{' '}
                                <b>
                                    {current.teacherPresent}/{current.teacherEnrolled}명
                                </b>
                                {current.absentTeachers.length > 0 &&
                                    ` (결석: ${current.absentTeachers.map((t) => `${t.name}${t.reason ? `-${t.reason}` : ''}`).join(', ')})`}
                            </Alert>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                {current.ageRows.map((ar) => (
                                    <Chip
                                        key={ar.ageLabel}
                                        size="small"
                                        variant="outlined"
                                        label={`${ar.ageLabel}: ${ar.present}/${ar.enrolled}`}
                                    />
                                ))}
                            </Stack>
                        </Stack>
                    )}

                    <Stack spacing={2}>
                        {current.kind === 'school' && (
                            <>
                                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                                    <TextField
                                        size="small"
                                        type="number"
                                        label="헌금 (원)"
                                        value={form.offering}
                                        onChange={(e) => setForm({ ...form, offering: e.target.value })}
                                        sx={{ width: { xs: '100%', sm: 200 } }}
                                    />
                                    <TextField
                                        size="small"
                                        label="예배 주제 (본문 / 설교제목)"
                                        value={form.worshipTopic}
                                        onChange={(e) => setForm({ ...form, worshipTopic: e.target.value })}
                                        fullWidth
                                    />
                                </Stack>
                                <TextField
                                    size="small"
                                    multiline
                                    minRows={2}
                                    label="이번 주 교육활동 (지난주 예정 자동 불러옴)"
                                    value={form.thisWeekActivity}
                                    onChange={(e) => setForm({ ...form, thisWeekActivity: e.target.value })}
                                    fullWidth
                                />
                                <TextField
                                    size="small"
                                    multiline
                                    minRows={2}
                                    label="다음 주 교육활동"
                                    value={form.nextWeekActivity}
                                    onChange={(e) => setForm({ ...form, nextWeekActivity: e.target.value })}
                                    fullWidth
                                />
                            </>
                        )}
                        <TextField
                            size="small"
                            multiline
                            minRows={2}
                            label="특이사항 / 건의사항"
                            value={form.notes}
                            onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            fullWidth
                        />
                    </Stack>
                </Paper>
            )}

            {data && (
                <Paper sx={{ p: 3 }}>
                    <TypographyAtom variant="h6" fontWeight={700} gutterBottom>
                        전체 부서 작성 현황 ({date})
                    </TypographyAtom>
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>부서</TableCell>
                                <TableCell align="right">학생 출석/재적</TableCell>
                                <TableCell align="right">교사 출석/재적</TableCell>
                                <TableCell align="right">헌금</TableCell>
                                <TableCell>상태</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {data.departments.map((d) => (
                                <TableRow
                                    key={d.departmentId}
                                    hover
                                    onClick={() => setSelectedId(d.departmentId)}
                                    sx={{ cursor: 'pointer' }}
                                >
                                    <TableCell>{d.departmentName}</TableCell>
                                    <TableCell align="right">
                                        {d.kind === 'school'
                                            ? `${d.studentPresent}/${d.studentEnrolled}${d.newFriendPresent > 0 ? ` (+${d.newFriendPresent})` : ''}`
                                            : '-'}
                                    </TableCell>
                                    <TableCell align="right">
                                        {d.kind === 'school' ? `${d.teacherPresent}/${d.teacherEnrolled}` : '-'}
                                    </TableCell>
                                    <TableCell align="right">
                                        {d.report.offering !== null ? `${d.report.offering.toLocaleString()}원` : '-'}
                                    </TableCell>
                                    <TableCell>
                                        <Chip
                                            size="small"
                                            color={d.report.sheetWrittenAt ? 'success' : d.report.updatedAt ? 'info' : 'default'}
                                            label={d.report.sheetWrittenAt ? '시트 작성 완료' : d.report.updatedAt ? '저장됨' : '작성 전'}
                                        />
                                    </TableCell>
                                </TableRow>
                            ))}
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                                <TableCell>
                                    <b>총합</b>
                                </TableCell>
                                <TableCell align="right">
                                    <b>
                                        {data.totals.studentPresent}/{data.totals.studentEnrolled}
                                    </b>
                                </TableCell>
                                <TableCell align="right">
                                    <b>
                                        {data.totals.teacherPresent}/{data.totals.teacherEnrolled}
                                    </b>
                                </TableCell>
                                <TableCell align="right">
                                    <b>{data.totals.offering.toLocaleString()}원</b>
                                </TableCell>
                                <TableCell />
                            </TableRow>
                        </TableBody>
                    </Table>
                </Paper>
            )}

            <ReportSettingsCard onChanged={load} />
        </Stack>
    );
}
