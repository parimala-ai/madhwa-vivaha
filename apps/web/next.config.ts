import type { NextConfig } from 'next';

const apiOrigin = process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['*.trycloudflare.com', '192.168.*.*'],
  transpilePackages: ['@madhwa/shared'],
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`
      }
    ];
  }
};

export default nextConfig;
