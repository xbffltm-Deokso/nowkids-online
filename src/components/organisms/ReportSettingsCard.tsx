'use client';

import { useCallback, useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Alert from '@mui/material/Alert';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import { adminHeaders, useAdminPassword } from '@/hooks/useAdminPassword';

interface SheetRow {
    year: number;
    spreadsheetId: string;
    sheetUrl: string | null;
}

interface ExcludedRow {
    date: string;
    reason: string;
}

export default function ReportSettingsCard({ onChanged }: { onChanged?: () => void }) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [sheets, setSheets] = useState<SheetRow[]>([]);
    const [excluded, setExcluded] = useState<ExcludedRow[]>([]);
    const [year, setYear] = useState(String(new Date().getFullYear()));
    const [sheetUrl, setSheetUrl] = useState('');
    const [exDate, setExDate] = useState('');
    const [exReason, setExReason] = useState('');
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(
        () =>
            withPassword(
                async (password) => {
                    const res = await fetch('/api/admin/report-settings', {
                        headers: adminHeaders(password),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data?.error || '설정 불러오기 실패');
                    setSheets(data.sheets ?? []);
                    setExcluded(data.excludedWeeks ?? []);
                },
                (err) => setError(err.message)
            ),
        [withPassword]
    );

    useEffect(() => {
        load();
    }, [load]);

    const saveSheet = () => {
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch('/api/admin/report-settings', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Admin-Password': encodeURIComponent(password),
                    },
                    body: JSON.stringify({ type: 'sheet', year: Number(year), sheetUrl }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || '시트 저장 실패');
                setSheetUrl('');
                await load();
                onChanged?.();
            },
            (err) => setError(err.message)
        );
    };

    const addExcluded = () => {
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch('/api/admin/report-settings', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Admin-Password': encodeURIComponent(password),
                    },
                    body: JSON.stringify({
                        type: 'excluded_week',
                        date: exDate,
                        reason: exReason,
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || '제외 주일 추가 실패');
                setExDate('');
                setExReason('');
                await load();
                onChanged?.();
            },
            (err) => setError(err.message)
        );
    };

    const removeExcluded = (date: string) => {
        setError(null);
        withPassword(
            async (password) => {
                const res = await fetch(`/api/admin/report-settings?type=excluded_week&date=${date}`, {
                    method: 'DELETE',
                    headers: { 'X-Admin-Password': encodeURIComponent(password) },
                });
                if (!res.ok) throw new Error('삭제 실패');
                await load();
                onChanged?.();
            },
            (err) => setError(err.message)
        );
    };

    return (
        <Paper sx={{ p: 3 }}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="주일보고서 설정을 변경합니다." />
            <TypographyAtom variant="h6" fontWeight={700} gutterBottom>
                주일보고서 시트 · 평균 제외 주일 설정
            </TypographyAtom>
            {error && (
                <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
                    {error}
                </Alert>
            )}

            <Stack spacing={2.5}>
                <Stack spacing={1}>
                    <TypographyAtom variant="subtitle2" fontWeight={700}>
                        연도별 구글 시트
                    </TypographyAtom>
                    <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center">
                        <TextField size="small" label="연도" value={year} onChange={(e) => setYear(e.target.value)} sx={{ width: 100 }} />
                        <TextField
                            size="small"
                            label="구글 시트 URL 또는 ID"
                            placeholder="https://docs.google.com/spreadsheets/d/..."
                            value={sheetUrl}
                            onChange={(e) => setSheetUrl(e.target.value)}
                            sx={{ flex: 1, minWidth: 260 }}
                        />
                        <Button variant="outlined" onClick={saveSheet}>
                            시트 등록
                        </Button>
                    </Stack>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {sheets.map((s) => (
                            <Chip
                                key={s.year}
                                size="small"
                                label={`${s.year}년 (${s.spreadsheetId.slice(0, 10)}...)`}
                                component="a"
                                href={s.sheetUrl ?? `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}`}
                                target="_blank"
                                clickable
                            />
                        ))}
                        {sheets.length === 0 && (
                            <TypographyAtom variant="caption" color="text.secondary">
                                등록된 시트가 없습니다.
                            </TypographyAtom>
                        )}
                    </Stack>
                </Stack>

                <Stack spacing={1}>
                    <TypographyAtom variant="subtitle2" fontWeight={700}>
                        평균 출석 제외 주일 (명절 등)
                    </TypographyAtom>
                    <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center">
                        <TextField size="small" type="date" value={exDate} onChange={(e) => setExDate(e.target.value)} />
                        <TextField
                            size="small"
                            label="사유"
                            placeholder="설날, 추석 등"
                            value={exReason}
                            onChange={(e) => setExReason(e.target.value)}
                        />
                        <Button variant="outlined" onClick={addExcluded}>
                            제외 추가
                        </Button>
                    </Stack>
                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {excluded.map((e) => (
                            <Chip key={e.date} size="small" label={`${e.date} (${e.reason})`} onDelete={() => removeExcluded(e.date)} />
                        ))}
                        {excluded.length === 0 && (
                            <TypographyAtom variant="caption" color="text.secondary">
                                등록된 제외 주일이 없습니다.
                            </TypographyAtom>
                        )}
                    </Stack>
                </Stack>
            </Stack>
        </Paper>
    );
}
