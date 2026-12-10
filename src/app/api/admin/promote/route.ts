import { NextRequest, NextResponse } from 'next/server';
import { ApiError, withErrorHandling } from '@/lib/api-utils';
import { clientIp, requireAdmin } from '@/lib/admin-auth';
import { buildPromotionPreview, executePromotion, type UngradedOverride } from '@/lib/promotion';

// GET /api/admin/promote — 부서 설정 기반 연말 진급 미리보기
export const GET = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const preview = await buildPromotionPreview();
    return NextResponse.json(preview);
});

// POST /api/admin/promote — 부서 기반 연말 진급 실행 (한 해에 한 번)
export const POST = withErrorHandling(async (req: NextRequest) => {
    await requireAdmin(req);
    const body = await req.json().catch(() => ({}));
    const overrides: UngradedOverride[] = Array.isArray(body?.overrides) ? body.overrides : [];

    const result = await executePromotion(overrides, clientIp(req));
    if ('error' in result && result.error) {
        throw new ApiError(409, result.error);
    }
    return NextResponse.json(result);
});
