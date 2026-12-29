import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** @type {(phase: string) => import('next').NextConfig} */
const config = (phase) => phase === PHASE_DEVELOPMENT_SERVER
  ? {
      // AI answers can take longer than the 30 seconds Next.js allows a proxied request by default.
      experimental: { proxyTimeout: 120_000 },
      rewrites: async () => [{ source: '/api/:path*', destination: 'http://localhost:3001/api/:path*' }],
    }
  : { output: 'export' }; // plain files in out/, served by the Go server

export default config;
