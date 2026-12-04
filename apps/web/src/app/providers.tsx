import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../api/client';

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        // Retry network blips and server errors once; never retry 4xx (they won't succeed).
        retry: (failureCount, error) =>
          failureCount < 1 && !(error instanceof ApiError && (error.status ?? 500) < 500),
      },
    },
  });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  // Framer Motion follows the visitor's reduced-motion setting everywhere (only this prop
  // is set, so components with their own MotionConfig, like the 3D view, are unaffected).
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </QueryClientProvider>
  );
}
