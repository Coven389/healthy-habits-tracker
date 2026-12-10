import { useHabits } from "@/hooks/use-habits";

/**
 * Replacement for the original Replit-Auth hook, keeping the shape App.tsx
 * expects. There is no server account: a "profile" is just a first name
 * stored in this browser (see lib/habits.ts). Do not treat this as security.
 */
export function useAuth() {
  const { store, clearProfile } = useHabits();
  const profile = store.profile;

  return {
    user: profile
      ? {
          firstName: profile.firstName,
          lastName: undefined as string | undefined,
          profileImageUrl: undefined as string | undefined,
        }
      : null,
    isLoading: false,
    isAuthenticated: profile !== null,
    isLoggingOut: false,
    logout: clearProfile,
  };
}
