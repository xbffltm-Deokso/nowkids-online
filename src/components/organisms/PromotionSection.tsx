'use client';

import { useState } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Chip from '@mui/material/Chip';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import PasswordDialog from '@/components/molecules/PasswordDialog';
import { useAdminPassword } from '@/hooks/useAdminPassword';
import { fetchPromotionPreview, promoteStudents } from '@/lib/api-client';
import { PromoteResult, PromotionPreview } from '@/types';

// 부서 설정 기반 연말 진급 처리 (미리보기 + 통합 부서 개별 지정)
export default function PromotionSection({ onPromoted }: { onPromoted?: () => void }) {
    const { withPassword, dialogProps } = useAdminPassword();
    const [preview, setPreview] = useState<PromotionPreview | null>(null);
    const [overrides, setOverrides] = useState<Record<string, string>>({}); // studentId -> ''(유지) | deptId | '__graduate__'
    const [loading, setLoading] = useState(false);
    const [promoting, setPromoting] = useState(false);
    const [result, setResult] = useState<PromoteResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    const openPreview = () => {
        setError(null);
        withPassword(
            async (password) => {
                setLoading(true);
                try {
                    const data = await fetchPromotionPreview(password);
                    const init: Record<string, string> = {};
                    for (const c of data.ungradedCandidates) {
                        init[c.studentId] = c.suggested ? (c.defaultToDepartmentId ?? '__graduate__') : '';
                    }
                    setOverrides(init);
                    setPreview(data);
                } finally {
                    setLoading(false);
                }
            },
            (err) => setError(`진급 미리보기를 불러오지 못했습니다: ${err.message}`)
        );
    };

    const handleExecute = () => {
        if (!preview) return;
        const overrideList = Object.entries(overrides)
            .filter(([, target]) => Boolean(target))
            .map(([studentId, target]) =>
                target === '__graduate__' ? { studentId, toDepartmentId: null, graduate: true } : { studentId, toDepartmentId: target }
            );
        setPreview(null);
        withPassword(
            async (password) => {
                setPromoting(true);
                try {
                    setResult(await promoteStudents(password, overrideList));
                    onPromoted?.();
                } finally {
                    setPromoting(false);
                }
            },
            (err) => setError(`진급 처리 실패: ${err.message}`)
        );
    };

    return (
        <Paper sx={{ p: 3 }}>
            <PasswordDialog {...dialogProps} title="관리자 비밀번호" message="연말 진급 처리를 실행합니다." />

            <Dialog open={preview !== null} onClose={() => setPreview(null)} maxWidth="md" fullWidth>
                <DialogTitle>{preview?.year}년 진급 처리 미리보기</DialogTitle>
                <DialogContent>
                    {preview && (
                        <Stack spacing={2} sx={{ mt: 1 }}>
                            {preview.alreadyPromoted && <Alert severity="error">{preview.year}년에는 이미 진급 처리를 완료했습니다.</Alert>}
                            {preview.gradedGroups.length === 0 ? (
                                <TypographyAtom variant="body2" color="text.secondary">
                                    학년이 설정된 부서의 진급 대상자가 없습니다.
                                </TypographyAtom>
                            ) : (
                                <Table size="small">
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>현재</TableCell>
                                            <TableCell>변경 후</TableCell>
                                            <TableCell align="right">인원</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {preview.gradedGroups.map((g) => (
                                            <TableRow key={g.fromGradeId}>
                                                <TableCell>
                                                    {g.fromDepartmentName} {g.fromGradeName}
                                                </TableCell>
                                                <TableCell>
                                                    {g.action === 'graduate' ? (
                                                        <Chip size="small" color="warning" label="졸업·진급 (목록 제외)" />
                                                    ) : (
                                                        <b>
                                                            {g.toDepartmentName}
                                                            {g.toGradeName ? ` ${g.toGradeName}` : ''}
                                                        </b>
                                                    )}
                                                </TableCell>
                                                <TableCell align="right">{g.count}명</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}

                            {preview.ungradedCandidates.length > 0 && (
                                <Stack spacing={1}>
                                    <TypographyAtom variant="subtitle2" fontWeight={700}>
                                        학년 없는 부서 개별 지정 (생년월일 세는 나이 기준)
                                    </TypographyAtom>
                                    <Table size="small">
                                        <TableHead>
                                            <TableRow>
                                                <TableCell>부서</TableCell>
                                                <TableCell>이름</TableCell>
                                                <TableCell>나이</TableCell>
                                                <TableCell>이동 대상</TableCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {preview.ungradedCandidates.map((c) => (
                                                <TableRow key={c.studentId}>
                                                    <TableCell>{c.departmentName}</TableCell>
                                                    <TableCell>
                                                        {c.name} {c.suggested && <Chip size="small" color="info" label="권장" />}
                                                    </TableCell>
                                                    <TableCell>{c.age !== null ? `${c.age}세` : '미상'}</TableCell>
                                                    <TableCell>
                                                        <TextField
                                                            select
                                                            size="small"
                                                            value={overrides[c.studentId] ?? ''}
                                                            onChange={(e) =>
                                                                setOverrides((prev) => ({
                                                                    ...prev,
                                                                    [c.studentId]: e.target.value,
                                                                }))
                                                            }
                                                            sx={{ minWidth: 160 }}
                                                        >
                                                            <MenuItem value="">유지</MenuItem>
                                                            {preview.departments
                                                                .filter((d) => d.id !== c.departmentId)
                                                                .map((d) => (
                                                                    <MenuItem key={d.id} value={d.id}>
                                                                        {d.name}로 이동
                                                                    </MenuItem>
                                                                ))}
                                                            <MenuItem value="__graduate__">졸업·진급</MenuItem>
                                                        </TextField>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </Stack>
                            )}

                            <Alert severity="warning">
                                한 해에 한 번만 실행할 수 있습니다. 진급 시 반은 미배정으로 초기화되며 출석 기록과 이동 이력은 그대로
                                보존됩니다. 먼저 위에서 진급자 DB를 추출해 두세요.
                            </Alert>
                        </Stack>
                    )}
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setPreview(null)}>취소</Button>
                    <Button variant="contained" color="warning" onClick={handleExecute} disabled={Boolean(preview?.alreadyPromoted)}>
                        진급 실행
                    </Button>
                </DialogActions>
            </Dialog>

            <TypographyAtom variant="h6" fontWeight="bold" gutterBottom>
                연말 진급 처리
            </TypographyAtom>
            <TypographyAtom variant="body2" color="text.secondary" gutterBottom>
                부서 설정(학년 순서·다음 부서)에 따라 전 부서를 한 번에 진급시킵니다. 학년이 없는 통합 부서는 생년월일 기준으로 대상자를
                확인해 개별 지정할 수 있습니다.
            </TypographyAtom>
            {error && (
                <Alert severity="error" sx={{ my: 1 }} onClose={() => setError(null)}>
                    {error}
                </Alert>
            )}
            <Button
                variant="outlined"
                color="warning"
                sx={{ mt: 1 }}
                onClick={openPreview}
                disabled={loading || promoting}
                startIcon={loading || promoting ? <CircularProgress size={16} /> : undefined}
            >
                진급 미리보기
            </Button>
            {result && (
                <Alert severity="success" sx={{ mt: 2 }}>
                    {result.year}년 진급 처리 완료: 졸업·진급 {result.graduated}명
                    {result.moved.length > 0 && `, ${result.moved.map((m) => `${m.from}→${m.to} ${m.count}명`).join(', ')}`}
                </Alert>
            )}
        </Paper>
    );
}
