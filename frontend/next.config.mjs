/** @type {import('next').NextConfig} */
const nextConfig = {
  // AI answers can take longer than the 30 seconds Next.js allows a proxied request by default.
  experimental: { proxyTimeout: 120_000 },
  async rewrites() {
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:3001';
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
