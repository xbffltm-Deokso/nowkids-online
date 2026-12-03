'use client';

import { useCallback, useEffect, useState } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TypographyAtom from '@/components/atoms/TypographyAtom';
import { fetchAdminLogs } from '@/lib/api-client';
import { AdminLog } from '@/types';
import DepartmentLinksSection from '@/components/organisms/DepartmentLinksSection';
import DepartmentManagerSection from '@/components/organisms/DepartmentManagerSection';
import PromotionExportSection from '@/components/organisms/PromotionExportSection';
import PromotionSection from '@/components/organisms/PromotionSection';
import RosterSyncSection from '@/components/organisms/RosterSyncSection';

const ACTION_LABEL: Record<AdminLog['action'], string> = {
    import: '가져오기',
    export: '추출',
    promote: '진급 처리',
    link: '출석 링크',
    department: '부서 관리',
    report: '주일보고',
    teacher: '교사 관리',
};

// Admin "부서·진급·개인정보" 탭
export default function AdminDataPanel({ onDepartmentsChanged }: { onDepartmentsChanged?: () => void } = {}) {
    const [logs, setLogs] = useState<AdminLog[]>([]);
    const [deptVersion, setDeptVersion] = useState(0);

    const loadLogs = useCallback(() => {
        fetchAdminLogs().then(setLogs).catch(() => setLogs([]));
    }, []);

    useEffect(() => {
        loadLogs();
    }, [loadLogs]);

    const refreshDepartments = () => {
        setDeptVersion((v) => v + 1);
        onDepartmentsChanged?.();
    };

    return (
        <Stack spacing={3}>
            <Alert severity="info">
                생년월일·연락처·주소는 화면에 표시되지 않고 서버에만 저장됩니다. 주요 작업은 아래 기록에 남습니다.
            </Alert>

            <DepartmentManagerSection onChanged={refreshDepartments} />
            <DepartmentLinksSection key={deptVersion} />

            <RosterSyncSection
                onApplied={() => {
                    loadLogs();
                    refreshDepartments();
                }}
            />

            <PromotionExportSection key={`export-${deptVersion}`} onExported={loadLogs} />
            <PromotionSection
                onPromoted={() => {
                    loadLogs();
                    refreshDepartments();
                }}
            />

            <Paper sx={{ p: 3 }}>
                <TypographyAtom variant="h6" fontWeight="bold" gutterBottom>
                    작업 기록
                </TypographyAtom>
                {logs.length === 0 ? (
                    <TypographyAtom variant="body2" color="text.secondary">기록이 없습니다.</TypographyAtom>
                ) : (
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>시각</TableCell>
                                <TableCell>작업</TableCell>
                                <TableCell>내용</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {logs.map((log) => (
                                <TableRow key={log.id}>
                                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                        {new Date(log.createdAt).toLocaleString('ko-KR')}
                                    </TableCell>
                                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{ACTION_LABEL[log.action] ?? log.action}</TableCell>
                                    <TableCell>{log.summary}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </Paper>
        </Stack>
    );
}
