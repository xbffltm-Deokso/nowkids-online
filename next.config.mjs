/** @type {import('next').NextConfig} */
const nextConfig = {
    images: {
        unoptimized: true,
    },
    typescript: {
        ignoreBuildErrors: false,
    },
    eslint: {
        ignoreDuringBuilds: false,
    },
    poweredByHeader: false,
    // 기본 보안 헤더 — ch2ch 북마클릿이 /ch2ch-sync.js를 다른 사이트에서 불러오므로 CORP(same-origin)는 걸지 않음
    async headers() {
        return [
            {
                source: '/:path*',
                headers: [
                    // 검색 결과에 나오지 않게. robots.txt로 막으면 검색엔진이 이 표시를 읽지 못하므로 두지 않음
                    { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
                    { key: 'X-Frame-Options', value: 'DENY' },
                    { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
                ],
            },
        ];
    },
};

export default nextConfig;