'use client';

import React, { useState, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { ToastProvider } from '../src/components/ui/feedback';
import { useSessionBootstrap } from '../src/features/auth/useSession';
import { useThemeApplication } from '../src/components/layout/Sidebar';

function AppRuntimeEffects() {
  useSessionBootstrap();
  useThemeApplication();
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: (failureCount, error) => {
              const status = (error as { status?: number })?.status ?? 0;
              if ([400, 401, 403, 404, 409, 413, 429].includes(status)) return false;
              return failureCount < 2;
            },
            staleTime: 15_000,
          },
          mutations: { retry: 0 },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig
        reducedMotion="user"
        transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.85 }}
      >
        <AppRuntimeEffects />
        <ToastProvider>
          <Suspense fallback={null}>{children}</Suspense>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
