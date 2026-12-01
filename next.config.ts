import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Baseline browser protections for the public site. /api/booking/* sets its own (stricter) headers.
  async headers() {
    return [{
      source: '/((?!api/).*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
      ],
    }];
  },
  // Self-contained server for the Docker image (Dockerfile). `npm run start` still works but logs a
  // warning suggesting `node .next/standalone/server.js`; `npm run dev` is unaffected.
  output: 'standalone',
  // Rewrites are fixed at build time. The production image is built without STUDIO_ADMIN_URL, so the
  // storefront never proxies the admin or its cookies (/admin redirects via STUDIO_ADMIN_PUBLIC_URL).
  async rewrites() {
    const value = process.env.STUDIO_ADMIN_URL;
    if (!value) return [];
    const admin = new URL(value);
    if (!['http:', 'https:'].includes(admin.protocol) || admin.pathname !== '/' || admin.search || admin.hash || admin.username || admin.password) {
      throw new Error('STUDIO_ADMIN_URL must be an HTTP(S) origin without credentials or a path.');
    }
    return {
      beforeFiles: [
        { source: '/assets/:path*', destination: `${admin.origin}/assets/:path*` },
        { source: '/logo.jpg', destination: `${admin.origin}/logo.jpg` },
      ],
      afterFiles: [],
      // Existing /api/booking/* handlers keep priority. Admin auth stays on /api,
      // matching the upstream refresh-cookie path; proxying preserves Set-Cookie.
      fallback: [{ source: '/api/:path*', destination: `${admin.origin}/api/:path*` }],
    };
  },
};

export default nextConfig;
