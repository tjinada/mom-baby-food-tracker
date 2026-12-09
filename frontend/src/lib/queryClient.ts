import { QueryClient } from '@tanstack/react-query';

// Create query client - exported so it can be used by API interceptors
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});
