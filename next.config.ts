import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Baseline browser protections. API routes set their own (stricter, no-store) headers.
  async headers() {
    return [{
      source: '/((?!api/).*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
      ],
    }, {
      // The admin app holds a session; never cache it or let it be framed.
      source: '/admin/:path*',
      headers: [{ key: 'Cache-Control', value: 'no-store' }, { key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
    }];
  },
  // The `pg` driver and native argon2 bindings stay as Node.js externals.
  serverExternalPackages: ['pg', '@node-rs/argon2'],
};

export default nextConfig;
