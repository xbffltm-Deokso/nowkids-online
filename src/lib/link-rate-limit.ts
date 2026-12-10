import { NextRequest } from 'next/server';
import { and, count, eq, gte, lt } from 'drizzle-orm';
import { db } from '@/lib/db';
import { linkWriteHits } from '@/lib/schema';
import { ApiError } from '@/lib/api-utils';
import { clientIp } from '@/lib/admin-auth';

const WINDOW_MS = 10 * 60 * 1000; // 10분
// 교회 와이파이는 교사 100여 명이 IP 하나를 같이 씀 → 주일 1시에 몰려 저장하고 고쳐 다시 저장해도 넉넉하게
const MAX_HITS_PER_IP = 600;
const RETENTION_MS = 24 * 60 * 60 * 1000; // 24시간 지난 기록 자동 정리

// 교사 출석 링크 저장 요청 횟수 제한 (DB 기반, 오래된 기록 자동 삭제)
export async function enforceLinkRateLimit(req: NextRequest, departmentId: string): Promise<void> {
    const ip = clientIp(req);
    const now = Date.now();

    const [row] = await db
        .select({ n: count() })
        .from(linkWriteHits)
        .where(and(eq(linkWriteHits.ip, ip), gte(linkWriteHits.createdAt, new Date(now - WINDOW_MS))));

    if ((row?.n ?? 0) >= MAX_HITS_PER_IP) {
        throw new ApiError(429, '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    }

    await db.insert(linkWriteHits).values({ ip, departmentId });
    await db.delete(linkWriteHits).where(lt(linkWriteHits.createdAt, new Date(now - RETENTION_MS)));
}
