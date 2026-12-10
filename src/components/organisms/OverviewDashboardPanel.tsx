'use client';

import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Box from '@mui/material/Box';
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
import { getSundayOfCurrentWeek } from '@/utils/dateUtils';

interface DeptStat {
    departmentId: string;
    departmentName: string;
    serviceTime: string | null;
    enrolled: number;
    present: number;
    newFriendPresent: number;
    recorded: number;
    attendanceRate: number;
    completionRate: number;
    careNeeded: number;
    missingClasses: string[];
}

interface DashboardResponse {
    date: string;
    summary: {
        enrolled: number;
        present: number;
        newFriendPresent: number;
        recorded: number;
        attendanceRate: number;
        completionRate: number;
        careNeeded: number;
        missingClassesCount: number;
    };
    departments: DeptStat[];
    weeklyTrend: { date: string; present: number; recorded: number }[];
}

export default function OverviewDashboardPanel({ onSelectDepartment }: { onSelectDepartment?: (id: string) => void }) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [date, setDate] = useState(getSundayOfCurrentWeek());
    const [data, setData] = useState<DashboardResponse | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    setLoading(true);
                    setError(null);
                    try {
                        const res = await fetch(`/api/admin/dashboard?date=${date}`, {
                            headers: adminHeaders(password),
                        });
                        const json = await res.json();
                        if (!res.ok) throw new Error(json?.error || '대시보드 불러오기 실패');
                        setData(json);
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

    return (
        <Stack spacing={3}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="관리 화면을 엽니다." />
            <Paper sx={{ p: 2.5 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5}>
                    <TypographyAtom variant="h6" fontWeight={700}>
                        교육1부 전체 대시보드 · 출석 입력 현황
                    </TypographyAtom>
                    <DateSelector date={date} onDateChange={setDate} />
                </Stack>
            </Paper>

            {error && <Alert severity="error">{error}</Alert>}
            {loading && <CircularProgress size={24} />}

            {data && (
                <>
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
                            gap: 2,
                        }}
                    >
                        <Paper sx={{ p: 2.5 }}>
                            <TypographyAtom variant="caption" color="text.secondary">
                                전체 출석 / 재적
                            </TypographyAtom>
                            <TypographyAtom variant="h5" fontWeight={700}>
                                {data.summary.present} / {data.summary.enrolled}명
                            </TypographyAtom>
                            <TypographyAtom variant="body2" color="primary.main">
                                출석률 {data.summary.attendanceRate}%
                                {data.summary.newFriendPresent > 0 && ` (새친구 +${data.summary.newFriendPresent})`}
                            </TypographyAtom>
                        </Paper>
                        <Paper sx={{ p: 2.5 }}>
                            <TypographyAtom variant="caption" color="text.secondary">
                                출석 입력 완료율
                            </TypographyAtom>
                            <TypographyAtom variant="h5" fontWeight={700}>
                                {data.summary.completionRate}%
                            </TypographyAtom>
                            <TypographyAtom variant="body2" color="text.secondary">
                                기록 {data.summary.recorded} / {data.summary.enrolled}명
                            </TypographyAtom>
                        </Paper>
                        <Paper sx={{ p: 2.5 }}>
                            <TypographyAtom variant="caption" color="text.secondary">
                                미입력 반
                            </TypographyAtom>
                            <TypographyAtom
                                variant="h5"
                                fontWeight={700}
                                color={data.summary.missingClassesCount > 0 ? 'warning.main' : 'success.main'}
                            >
                                {data.summary.missingClassesCount}개
                            </TypographyAtom>
                            <TypographyAtom variant="body2" color="text.secondary">
                                {data.summary.missingClassesCount === 0 ? '모든 반 입력 완료' : '확인 필요'}
                            </TypographyAtom>
                        </Paper>
                        <Paper sx={{ p: 2.5 }}>
                            <TypographyAtom variant="caption" color="text.secondary">
                                관심 필요 (3주 연속 미출석)
                            </TypographyAtom>
                            <TypographyAtom variant="h5" fontWeight={700} color="error.main">
                                {data.summary.careNeeded}명
                            </TypographyAtom>
                            <TypographyAtom variant="body2" color="text.secondary">
                                부서별 심방·연락 참고
                            </TypographyAtom>
                        </Paper>
                    </Box>

                    <Paper sx={{ p: 3 }}>
                        <TypographyAtom variant="h6" fontWeight={700} gutterBottom>
                            부서별 출석 · 미입력 반 현황 ({date})
                        </TypographyAtom>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>부서</TableCell>
                                    <TableCell align="right">재적</TableCell>
                                    <TableCell align="right">출석</TableCell>
                                    <TableCell align="right">출석률</TableCell>
                                    <TableCell align="right">입력률</TableCell>
                                    <TableCell align="right">관심 필요</TableCell>
                                    <TableCell>미입력 반</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {data.departments.map((d) => (
                                    <TableRow
                                        key={d.departmentId}
                                        hover
                                        onClick={() => onSelectDepartment?.(d.departmentId)}
                                        sx={{ cursor: onSelectDepartment ? 'pointer' : 'default' }}
                                    >
                                        <TableCell>
                                            <b>{d.departmentName}</b>
                                            {d.serviceTime && (
                                                <TypographyAtom component="span" variant="caption" color="text.secondary" sx={{ ml: 0.5 }}>
                                                    ({d.serviceTime})
                                                </TypographyAtom>
                                            )}
                                        </TableCell>
                                        <TableCell align="right">{d.enrolled}명</TableCell>
                                        <TableCell align="right">
                                            {d.present}명{d.newFriendPresent > 0 ? ` (+${d.newFriendPresent})` : ''}
                                        </TableCell>
                                        <TableCell align="right">{d.attendanceRate}%</TableCell>
                                        <TableCell align="right">{d.completionRate}%</TableCell>
                                        <TableCell align="right">{d.careNeeded}명</TableCell>
                                        <TableCell>
                                            {d.missingClasses.length === 0 ? (
                                                <Chip size="small" color="success" variant="outlined" label="완료" />
                                            ) : (
                                                <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                                                    {d.missingClasses.map((c) => (
                                                        <Chip key={c} size="small" color="warning" label={c} />
                                                    ))}
                                                </Stack>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Paper>

                    {data.weeklyTrend.length > 0 && (
                        <Paper sx={{ p: 3 }}>
                            <TypographyAtom variant="h6" fontWeight={700} gutterBottom>
                                최근 주별 전체 출석 추이
                            </TypographyAtom>
                            <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                                {data.weeklyTrend.map((w) => (
                                    <Chip
                                        key={w.date}
                                        variant={w.date === date ? 'filled' : 'outlined'}
                                        color={w.date === date ? 'primary' : 'default'}
                                        label={`${w.date.slice(5)}: ${w.present}명 출석 (${w.recorded}명 기록)`}
                                        onClick={() => setDate(w.date)}
                                    />
                                ))}
                            </Stack>
                        </Paper>
                    )}
                </>
            )}
        </Stack>
    );
}
