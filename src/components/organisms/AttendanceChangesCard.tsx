'use client';

import { useCallback, useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Collapse from '@mui/material/Collapse';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';

interface ChangeRow {
    id: number;
    studentName: string;
    date: string;
    oldStatus: boolean | null;
    newStatus: boolean | null;
    oldReason: string | null;
    newReason: string | null;
    via: string;
    createdAt: string;
}

function fmtStatus(s: boolean | null, reason: string | null): string {
    if (s === null) return '기록 없음';
    return s ? '출석' : `결석${reason ? `(${reason})` : ''}`;
}

export default function AttendanceChangesCard({ departmentId, onReverted }: { departmentId: string; onReverted?: () => void }) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState<ChangeRow[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    const res = await fetch(`/api/admin/attendance-changes?departmentId=${departmentId}`, {
                        headers: adminHeaders(password),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data?.error || '변경 기록 불러오기 실패');
                    setRows(data);
                },
                (err) => setError(err.message)
            ),
        [departmentId, withPassword]
    );

    useEffect(() => {
        if (open) load();
    }, [open, load]);

    const handleRevert = (id: number) => {
        setError(null);
        setMessage(null);
        withPassword(
            async (password) => {
                const res = await fetch('/api/admin/attendance-changes', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Admin-Password': encodeURIComponent(password),
                    },
                    body: JSON.stringify({ changeId: id }),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json?.error || '되돌리기 실패');
                setMessage('이전 출석 값으로 되돌렸습니다.');
                await load();
                onReverted?.();
            },
            (err) => setError(err.message)
        );
    };

    return (
        <Paper variant="outlined" sx={{ p: 2, mt: 3 }}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="출석 변경 기록을 이전 값으로 되돌립니다." />
            <Stack direction="row" justifyContent="space-between" alignItems="center">
                <TypographyAtom variant="subtitle1" fontWeight={700}>
                    출석 변경 기록 · 되돌리기
                </TypographyAtom>
                <Button size="small" onClick={() => setOpen((v) => !v)}>
                    {open ? '접기' : '최근 변경 보기'}
                </Button>
            </Stack>

            <Collapse in={open}>
                <Stack spacing={1.5} sx={{ mt: 2 }}>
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
                    {rows.length === 0 ? (
                        <TypographyAtom variant="body2" color="text.secondary">
                            최근 출석 변경 기록이 없습니다.
                        </TypographyAtom>
                    ) : (
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>시각</TableCell>
                                    <TableCell>경로</TableCell>
                                    <TableCell>날짜</TableCell>
                                    <TableCell>학생</TableCell>
                                    <TableCell>변경 내용</TableCell>
                                    <TableCell align="right">작업</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {rows.map((r) => (
                                    <TableRow key={r.id}>
                                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{new Date(r.createdAt).toLocaleString('ko-KR')}</TableCell>
                                        <TableCell>
                                            <Chip size="small" label={r.via === 'link' ? '교사 링크' : '관리자'} variant="outlined" />
                                        </TableCell>
                                        <TableCell>{r.date}</TableCell>
                                        <TableCell>{r.studentName}</TableCell>
                                        <TableCell>
                                            {fmtStatus(r.oldStatus, r.oldReason)} → <b>{fmtStatus(r.newStatus, r.newReason)}</b>
                                        </TableCell>
                                        <TableCell align="right">
                                            <Button size="small" color="warning" onClick={() => handleRevert(r.id)}>
                                                되돌리기
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Stack>
            </Collapse>
        </Paper>
    );
}
