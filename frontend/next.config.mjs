/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: false,
  },
  // Next 16 builds with Turbopack by default; webpack() config is not
  // recognized, so the react-router-dom -> compat shim alias lives here.
  turbopack: {
    resolveAlias: {
      'react-router-dom': './src/lib/router-compat.tsx',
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
};

export default nextConfig;
