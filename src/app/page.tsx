import { and, asc, eq, isNull } from 'drizzle-orm';
import Container from '@mui/material/Container';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import { db } from '@/lib/db';
import { departments, divisions } from '@/lib/schema';
import TypographyAtom from '@/components/atoms/TypographyAtom';

// 처음 화면: 부서별 출석 화면(교사 링크)으로 가는 버튼 + 관리 화면 버튼
// 출석 링크가 아직 없는 부서는 버튼을 눌 수 없게 두고, 관리 → 부서 출석 링크에서 만들도록 안내
export const dynamic = 'force-dynamic';

export default async function HomePage() {
    const rows = await db
        .select({
            id: departments.id,
            name: departments.name,
            serviceTime: departments.serviceTime,
            token: departments.linkToken,
        })
        .from(departments)
        .innerJoin(divisions, eq(divisions.id, departments.divisionId))
        .where(and(eq(departments.kind, 'school'), isNull(departments.archivedAt)))
        .orderBy(asc(divisions.sortOrder), asc(departments.sortOrder));

    return (
        <Container maxWidth="sm" sx={{ py: { xs: 4, sm: 6 } }}>
            <Box sx={{ mb: 3 }}>
                <TypographyAtom variant="overline" color="text.secondary" sx={{ lineHeight: 1.4 }}>
                    덕소교회 교회학교 · 지금세대교육부
                </TypographyAtom>
                <TypographyAtom variant="h5" component="h1" fontWeight={700}>
                    출석 체크
                </TypographyAtom>
                <TypographyAtom variant="body2" color="text.secondary">
                    부서를 눌러 출석 화면으로 들어가세요.
                </TypographyAtom>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '1fr 1fr 1fr' }, gap: 1.5 }}>
                {rows.map((d) =>
                    d.token ? (
                        <Button
                            key={d.id}
                            href={`/t/${d.token}`}
                            variant="contained"
                            size="large"
                            sx={{ py: 2.5, flexDirection: 'column', lineHeight: 1.3 }}
                        >
                            <span style={{ fontSize: 18, fontWeight: 700 }}>{d.name}</span>
                            {d.serviceTime && <span style={{ fontSize: 12, opacity: 0.85 }}>{d.serviceTime} 예배</span>}
                        </Button>
                    ) : (
                        <Button
                            key={d.id}
                            disabled
                            variant="outlined"
                            size="large"
                            sx={{ py: 2.5, flexDirection: 'column', lineHeight: 1.3 }}
                        >
                            <span style={{ fontSize: 18, fontWeight: 700 }}>{d.name}</span>
                            <span style={{ fontSize: 12 }}>출석 링크 없음</span>
                        </Button>
                    )
                )}
            </Box>
            {rows.length === 0 && (
                <TypographyAtom variant="body2" color="text.secondary">
                    등록된 부서가 없습니다.
                </TypographyAtom>
            )}

            <Stack direction="row" justifyContent="flex-end" sx={{ mt: 4 }}>
                <Button href="/admin" variant="outlined">
                    관리
                </Button>
            </Stack>
        </Container>
    );
}
