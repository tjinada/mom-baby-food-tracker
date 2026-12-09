import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
      // Two phones share this data: refresh stale screens when the app comes back to the front
      refetchOnWindowFocus: true,
      // Always run, even offline: the service worker answers reads from its cache,
      // and writes go to the offline queue. The default ("online") would pause both and hang the screen.
      networkMode: 'always',
    },
    mutations: {
      networkMode: 'always',
    },
  },
});
