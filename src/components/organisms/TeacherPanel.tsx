'use client';

import { useCallback, useEffect, useState } from 'react';
import Stack from '@mui/material/Stack';
import Paper from '@mui/material/Paper';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import TeacherAttendanceCard from '@/components/organisms/TeacherAttendanceCard';
import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';
import { DepartmentDetail, TeacherInfo } from '@/types';

const EMPTY = {
    id: '',
    name: '',
    classId: '',
    role: '',
    phone: '',
    active: true,
};

export default function TeacherPanel({ department }: { department: DepartmentDetail }) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [list, setList] = useState<TeacherInfo[]>([]);
    const [recordedWeeks, setRecordedWeeks] = useState(0);
    const [form, setForm] = useState(EMPTY);
    const [version, setVersion] = useState(0);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    const res = await fetch(`/api/admin/teachers?departmentId=${department.id}`, {
                        headers: adminHeaders(password),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data?.error || '교사 명단 불러오기 실패');
                    setList(data.teachers ?? []);
                    setRecordedWeeks(data.recordedWeeks ?? 0);
                },
                (err) => setError(err.message)
            ),
        [department.id, withPassword]
    );

    useEffect(() => {
        setForm(EMPTY);
        load();
    }, [load]);

    const handleSave = () => {
        if (!form.name.trim()) return setError('교사 이름을 입력해 주세요.');
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch('/api/admin/teachers', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Admin-Password': encodeURIComponent(password),
                    },
                    body: JSON.stringify({
                        id: form.id || undefined,
                        departmentId: department.id,
                        name: form.name,
                        classId: form.classId || null,
                        role: form.role || null,
                        phone: form.phone || null,
                        active: form.active,
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || '저장 실패');
                setForm(EMPTY);
                await load();
                setVersion((v) => v + 1);
            },
            (err) => setError(err.message)
        );
    };

    // 명단에서 담당 반을 고르면 바로 저장
    const handleClassChange = (t: TeacherInfo, classId: string) => {
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch('/api/admin/teachers', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Admin-Password': encodeURIComponent(password),
                    },
                    body: JSON.stringify({
                        id: t.id,
                        departmentId: department.id,
                        name: t.name,
                        classId: classId || null,
                        role: t.role,
                        phone: t.phone,
                        active: t.active,
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || '담당 반 저장 실패');
                setList((prev) => prev.map((x) => (x.id === t.id ? { ...x, classId: classId || null } : x)));
            },
            (err) => setError(err.message)
        );
    };

    const handleDelete = (id: string) => {
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch(`/api/admin/teachers?id=${id}`, {
                    method: 'DELETE',
                    headers: { 'X-Admin-Password': encodeURIComponent(password) },
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => null);
                    throw new Error(data?.error || '삭제 실패');
                }
                await load();
                setVersion((v) => v + 1);
            },
            (err) => setError(err.message)
        );
    };

    const classByTeacher = new Map(list.map((t) => [t.id, t.classId]));

    return (
        <Stack spacing={3}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="교사 명단을 수정합니다." />
            <TeacherAttendanceCard department={department} version={version} onSaved={load} classByTeacher={classByTeacher} />

            <Paper sx={{ p: 3 }}>
                <TypographyAtom variant="h6" fontWeight={700} gutterBottom>
                    교사 명단 ({department.name})
                </TypographyAtom>
                <TypographyAtom variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    교적 명단 동기화 시 교사 행이 자동으로 반영되며, 아래에서 직접 추가·수정할 수도 있습니다. 표에서 담당 반을 고르면 바로 저장되고, 그 반의
                    출석 화면에 선생님 이름이 나옵니다. (올해 교사 출결 기록{' '}
                    {recordedWeeks}주)
                </TypographyAtom>
                {error && (
                    <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
                        {error}
                    </Alert>
                )}

                <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center" sx={{ mb: 2 }}>
                    <TextField
                        size="small"
                        label="이름"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        sx={{ width: 120 }}
                    />
                    <TextField
                        size="small"
                        label="역할"
                        placeholder="담임/부장 등"
                        value={form.role}
                        onChange={(e) => setForm({ ...form, role: e.target.value })}
                        sx={{ width: 130 }}
                    />
                    <TextField
                        select
                        size="small"
                        label="담당 반"
                        value={form.classId}
                        onChange={(e) => setForm({ ...form, classId: e.target.value })}
                        sx={{ minWidth: 130 }}
                    >
                        <MenuItem value="">없음</MenuItem>
                        {department.classes.map((c) => (
                            <MenuItem key={c.id} value={c.id}>
                                {c.name}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField
                        size="small"
                        label="연락처"
                        placeholder="010-0000-0000"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        sx={{ width: 150 }}
                    />
                    <Button variant="contained" onClick={handleSave}>
                        {form.id ? '수정 저장' : '교사 추가'}
                    </Button>
                    {form.id && <Button onClick={() => setForm(EMPTY)}>취소</Button>}
                </Stack>

                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>이름</TableCell>
                            <TableCell>역할</TableCell>
                            <TableCell>담당 반</TableCell>
                            <TableCell>연락처</TableCell>
                            <TableCell>올해 출석률</TableCell>
                            <TableCell>상태</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {list.map((t) => (
                            <TableRow key={t.id}>
                                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    <IconButton
                                        size="small"
                                        title="수정"
                                        onClick={() =>
                                            setForm({
                                                id: t.id,
                                                name: t.name,
                                                classId: t.classId ?? '',
                                                role: t.role ?? '',
                                                phone: t.phone ?? '',
                                                active: t.active,
                                            })
                                        }
                                    >
                                        <EditIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton size="small" color="error" title="삭제" onClick={() => handleDelete(t.id)} sx={{ mr: 1 }}>
                                        <DeleteIcon fontSize="small" />
                                    </IconButton>
                                    {t.name}
                                </TableCell>
                                <TableCell>{t.role ?? '-'}</TableCell>
                                <TableCell>
                                    {department.classes.length === 0 ? (
                                        '-'
                                    ) : (
                                        <TextField
                                            select
                                            size="small"
                                            value={department.classes.some((c) => c.id === t.classId) ? t.classId : ''}
                                            onChange={(e) => handleClassChange(t, e.target.value)}
                                            slotProps={{ select: { displayEmpty: true }, htmlInput: { 'aria-label': `${t.name} 담당 반` } }}
                                            sx={{ minWidth: 130 }}
                                        >
                                            <MenuItem value="">없음</MenuItem>
                                            {department.classes.map((c) => (
                                                <MenuItem key={c.id} value={c.id}>
                                                    {c.name}
                                                </MenuItem>
                                            ))}
                                        </TextField>
                                    )}
                                </TableCell>
                                <TableCell>{t.phone ?? '-'}</TableCell>
                                <TableCell>
                                    {t.attendanceRate !== null ? `${t.attendanceRate}% (${t.presentWeeks}/${t.totalWeeks})` : '-'}
                                </TableCell>
                                <TableCell>
                                    <Chip size="small" color={t.active ? 'success' : 'default'} label={t.active ? '활동' : '비활동'} />
                                </TableCell>
                            </TableRow>
                        ))}
                        {list.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={6}>
                                    <TypographyAtom variant="body2" color="text.secondary">
                                        등록된 교사가 없습니다.
                                    </TypographyAtom>
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </Paper>
        </Stack>
    );
}
