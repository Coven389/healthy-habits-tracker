import { QueryClient } from "@tanstack/react-query";

// The repaired app is fully client-side (see lib/habits.ts), so there is no
// server to query. QueryClient is kept because App.tsx provides it and it
// leaves a clean seam if a real API (e.g. Supabase) is added later.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
  },
});
