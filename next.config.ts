import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Their addresses until December 2026
    return [
      { source: '/dashboard/people', destination: '/dashboard/users', permanent: true },
      { source: '/dashboard/settings/newsletter', destination: '/dashboard/publish', permanent: true },
    ];
  },
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload',
        },
        {
          key: 'Content-Security-Policy',
          value:
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'",
        },
      ],
    },
  ],
};

export default nextConfig;
