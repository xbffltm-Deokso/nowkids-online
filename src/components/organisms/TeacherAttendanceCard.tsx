'use client';

import { useCallback, useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import Chip from '@mui/material/Chip';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import CircularProgress from '@mui/material/CircularProgress';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import DateSelector from '@/components/molecules/DateSelector';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';
import { DepartmentDetail, TeacherAttendanceItem } from '@/types';
import { getSundayOfCurrentWeek } from '@/utils/dateUtils';

interface Props {
    department: DepartmentDetail;
    version: number;
    onSaved?: () => void;
    classByTeacher?: Map<string, string | null>; // 명단에서 방금 바꾼 담당 반 (다시 불러오면 입력 중인 결석 표시가 사라지므로 따로 받음)
}

export default function TeacherAttendanceCard({ department, version, onSaved, classByTeacher }: Props) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [date, setDate] = useState(getSundayOfCurrentWeek());
    const [items, setItems] = useState<TeacherAttendanceItem[]>([]);
    const [recorded, setRecorded] = useState(false);
    const [linkCount, setLinkCount] = useState(0);
    const [touched, setTouched] = useState<Set<string>>(new Set()); // 이 화면에서 바꾼 교사
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    setLoading(true);
                    setError(null);
                    try {
                        const res = await fetch(`/api/admin/teacher-attendance?departmentId=${department.id}&date=${date}`, {
                            headers: adminHeaders(password),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data?.error || '불러오기 실패');
                        setItems(data.items ?? []);
                        setRecorded(Boolean(data.recorded));
                        setLinkCount(data.linkCount ?? 0);
                        setTouched(new Set());
                    } finally {
                        setLoading(false);
                    }
                },
                (err) => setError(err.message)
            ),
        [department.id, date, withPassword]
    );

    useEffect(() => {
        load();
    }, [load, version]);

    const touch = (teacherId: string) => setTouched((prev) => new Set(prev).add(teacherId));

    const toggleAbsent = (teacherId: string) => {
        touch(teacherId);
        setItems((prev) =>
            prev.map((it) =>
                it.teacherId === teacherId
                    ? {
                          ...it,
                          present: !it.present,
                          reason: !it.present ? '' : it.reason,
                      }
                    : it
            )
        );
    };

    const setReason = (teacherId: string, reason: string) => {
        touch(teacherId);
        setItems((prev) => prev.map((it) => (it.teacherId === teacherId ? { ...it, reason } : it)));
    };

    const handleSave = () => {
        setError(null);
        setMessage(null);
        withPassword(
            async (password) => {
                setSaving(true);
                try {
                    const res = await fetch('/api/admin/teacher-attendance', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Admin-Password': encodeURIComponent(password),
                        },
                        body: JSON.stringify({ date, records: items.map((it) => ({ ...it, touched: touched.has(it.teacherId) })) }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data?.error || '저장 실패');
                    await load(); // 그사이 선생님이 입력한 값까지 다시 보여 줌
                    setMessage(`${date} 교사 출결이 저장되었습니다.`);
                    onSaved?.();
                } finally {
                    setSaving(false);
                }
            },
            (err) => setError(err.message)
        );
    };

    const presentCount = items.filter((i) => i.present).length;
    const absentCount = items.length - presentCount;
    const className = (id: string | null) => department.classes.find((c) => c.id === id)?.name ?? '-';

    return (
        <Paper sx={{ p: 3 }}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="교사 출결을 저장합니다." />
            <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1.5} sx={{ mb: 2 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                    <TypographyAtom variant="h6" fontWeight={700}>
                        주별 교사 출결
                    </TypographyAtom>
                    <Chip size="small" color={recorded ? 'success' : 'default'} label={recorded ? '저장됨' : '미저장 (기본 전원 출석)'} />
                    {linkCount > 0 && <Chip size="small" color="info" label={`선생님이 직접 입력 ${linkCount}명`} />}
                </Stack>
                <Stack direction="row" spacing={1.5} alignItems="center">
                    <DateSelector date={date} onDateChange={setDate} />
                    <Button variant="contained" onClick={handleSave} disabled={saving || items.length === 0}>
                        {saving ? '저장 중...' : '출결 저장'}
                    </Button>
                </Stack>
            </Stack>

            <TypographyAtom variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                기본값은 전원 출석입니다. 결석한 교사만 체크하고 사유(예: 출산, 간호, 병결)를 입력해 주세요. · 재적 <b>{items.length}명</b>{' '}
                / 출석 <b>{presentCount}명</b> / 결석 <b>{absentCount}명</b>
            </TypographyAtom>

            {error && (
                <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>
                    {error}
                </Alert>
            )}
            {message && (
                <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setMessage(null)}>
                    {message}
                </Alert>
            )}

            {loading ? (
                <CircularProgress size={24} />
            ) : items.length === 0 ? (
                <TypographyAtom variant="body2" color="text.secondary">
                    등록된 활동 교사가 없습니다.
                </TypographyAtom>
            ) : (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>이름</TableCell>
                            <TableCell>역할</TableCell>
                            <TableCell>담당 반</TableCell>
                            <TableCell align="center">결석</TableCell>
                            <TableCell>결석 사유</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {items.map((it) => (
                            <TableRow key={it.teacherId}>
                                <TableCell>{it.name}</TableCell>
                                <TableCell>{it.role ?? '-'}</TableCell>
                                <TableCell>{className(classByTeacher?.has(it.teacherId) ? classByTeacher.get(it.teacherId)! : it.classId)}</TableCell>
                                <TableCell align="center">
                                    <Checkbox
                                        size="small"
                                        checked={!it.present}
                                        onChange={() => toggleAbsent(it.teacherId)}
                                        color="error"
                                    />
                                </TableCell>
                                <TableCell>
                                    <TextField
                                        size="small"
                                        placeholder="결석 사유"
                                        disabled={it.present}
                                        value={it.reason}
                                        onChange={(e) => setReason(it.teacherId, e.target.value)}
                                        fullWidth
                                    />
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </Paper>
    );
}
