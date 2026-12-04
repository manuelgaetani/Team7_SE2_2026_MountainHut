import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { shouldRetry } from './api/client.ts';
import { router } from './router.tsx';
import './index.css';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: shouldRetry }, mutations: { retry: false } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
