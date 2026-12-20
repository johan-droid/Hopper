/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: false,
  },
  // Development uses Turbopack; production builds opt into Webpack because
  // Turbopack's PostCSS worker cannot bind its port in the managed build runner.
  // The react-router-dom shim is mirrored here and in tsconfig paths.
  turbopack: {
    resolveAlias: {
      'react-router-dom': './src/lib/router-compat.tsx',
    },
  },
  // Enable JSX runtime configuration for Webpack
  jsc: {
    // Disable the namespace check that webpack doesn't support by default
    transform: {
      react: {
        throwIfNamespace: false,
      },
    },
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: process.env.VITE_API_URL
          ? `${process.env.VITE_API_URL}/api/:path*`
          : 'http://127.0.0.1:3000/api/:path*',
      },
    ];
  },
  async headers() {
    const isProd = process.env.NODE_ENV === 'production';
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://avatars.githubusercontent.com https://github.com",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co https://api.github.com",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https://github.com",
    ].join('; ');

    const securityHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      },
      { key: 'Content-Security-Policy', value: csp },
    ];

    if (isProd) {
      securityHeaders.push({
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains; preload',
      });
    }

    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
