import type { Metadata } from 'next';
import React from 'react';
import { AppProvider } from '@/components/providers/AppProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'PulseReel — Red Social de Video Corto Vertical (9:16)',
  description:
    'Plataforma social inmersiva de video corto vertical estilo TikTok construida con Next.js, Neon PostgreSQL Serverless, Drizzle ORM y Vercel Blob.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark" suppressHydrationWarning>
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
