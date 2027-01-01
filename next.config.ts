import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Their addresses until January 2027
    return [
      { source: '/dashboard/people', destination: '/dashboard/users', permanent: true },
      { source: '/dashboard/settings/email', destination: '/dashboard/settings/publish', permanent: true },
      { source: '/dashboard/settings/newsletter', destination: '/dashboard/publish/newsletter', permanent: true },
      { source: '/dashboard/publish/extra/:id', destination: '/dashboard/publish/web-page/:id', permanent: true },
      { source: '/dashboard/publish/extra', destination: '/dashboard/publish/web-page', permanent: true },
      { source: '/dashboard/publish/kept/:id', destination: '/dashboard/publish/web-page/:id', permanent: true },
      { source: '/dashboard/publish/next', destination: '/dashboard/publish/newsletter', permanent: true },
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
