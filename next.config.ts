import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

const trustedMediaHosts = [
  'https://*.public.blob.vercel-storage.com',
  'https://res.cloudinary.com',
  ...(process.env.EXTRA_ALLOWED_MEDIA_HOSTS
    ? process.env.EXTRA_ALLOWED_MEDIA_HOSTS.split(',')
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith('http') ? h : `https://${h}`))
    : []),
].join(' ');

const cspDirectives = [
  "default-src 'self'",
  isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://vercel.live"
    : "script-src 'self' 'unsafe-inline' https://vercel.live",
  "style-src 'self' 'unsafe-inline' https://vercel.live",
  `img-src 'self' data: blob: ${trustedMediaHosts} https://vercel.live https://vercel.com`,
  `media-src 'self' blob: ${trustedMediaHosts}`,
  `connect-src 'self' ${trustedMediaHosts} https://blob.vercel-storage.com https://*.vercel-storage.com https://api.cloudinary.com https://vercel.live wss://ws-us3.pusher.com`,
  "font-src 'self' data: https://vercel.live https://assets.vercel.com",
  "frame-src https://vercel.live",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

export const SECURITY_HEADERS = [
  {
    key: 'Content-Security-Policy',
    value: cspDirectives,
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=()',
  },
  {
    key: 'X-DNS-Prefetch-Control',
    value: 'off',
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.public.blob.vercel-storage.com',
      },
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
