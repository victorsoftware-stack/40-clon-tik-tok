import React, { Suspense } from 'react';
import { FeedClient } from '@/components/feed/FeedClient';
import { AppShell } from '@/components/layout/AppShell';

export default function HomePage() {
  return (
    <AppShell immersiveFeed>
      <Suspense
        fallback={
          <div className="flex h-dvh items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-cyan-500 border-t-transparent" />
          </div>
        }
      >
        <FeedClient />
      </Suspense>
    </AppShell>
  );
}
