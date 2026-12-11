import { useCallback, useEffect, useRef, useState } from "react";
import { useHabits } from "@/hooks/use-habits";
import { neon, neonConfigured, type AccountUser } from "@/lib/neon";
import { ensureProfile, mergeOnSignIn, setSyncUser } from "@/lib/sync";

/**
 * Auth hook with two modes:
 *
 * 1. Guest mode (always available): a first name in localStorage, exactly
 *    as before. This is the only mode when VITE_NEON_DATABASE_URL is unset.
 * 2. Account mode (Neon configured): real Managed Better Auth session.
 *    Signing in merges local history into the account (see lib/sync.ts);
 *    signing out returns to guest mode without deleting local data.
 *
 * App.tsx's expected shape (user / isLoading / isAuthenticated /
 * isLoggingOut / logout) is preserved; account fields are additive.
 */
export function useAuth() {
  const { store, setProfile, clearProfile } = useHabits();
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [isLoading, setIsLoading] = useState(neonConfigured);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const mergedFor = useRef<string | null>(null);

  const adoptSession = useCallback(
    async (user: AccountUser | null) => {
      setAccount(user);
      setSyncUser(user?.id ?? null);
      if (user && mergedFor.current !== user.id) {
        mergedFor.current = user.id;
        const firstName = user.name?.trim().split(/\s+/)[0];
        if (firstName) setProfile(firstName);
        await ensureProfile(user.id, user.name ?? "");
        await mergeOnSignIn(user.id);
      }
      if (!user) mergedFor.current = null;
    },
    [setProfile],
  );

  // Restore an existing Neon session on load (account mode only).
  useEffect(() => {
    if (!neon) return;
    let cancelled = false;
    neon.auth
      .getSession()
      .then(async ({ data }) => {
        if (cancelled) return;
        await adoptSession(
          data?.user
            ? {
                id: data.user.id,
                email: data.user.email,
                name: data.user.name,
                image: data.user.image,
              }
            : null,
        );
      })
      .catch((err) => console.warn("Neon session restore failed:", err))
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [adoptSession]);

  const signInEmail = useCallback(
    async (email: string, password: string) => {
      if (!neon) throw new Error("Accounts are not configured.");
      const { data } = await neon.auth.signIn.email({ email, password });
      if (data?.user) {
        await adoptSession({
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          image: data.user.image,
        });
      }
    },
    [adoptSession],
  );

  const signUpEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (!neon) throw new Error("Accounts are not configured.");
      const { data } = await neon.auth.signUp.email({ name, email, password });
      // If email verification is required, data.user exists but there may
      // be no session yet; adopt only when a session came back.
      if (data?.user && data.token) {
        await adoptSession({
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          image: data.user.image,
        });
        return { needsVerification: false };
      }
      return { needsVerification: true };
    },
    [adoptSession],
  );

  const signInSocial = useCallback(
    async (provider: "google" | "microsoft") => {
      if (!neon) throw new Error("Accounts are not configured.");
      const label = provider === "google" ? "Google" : "Microsoft";
      let result: unknown;
      try {
        result = await neon.auth.signIn.social({
          provider,
          callbackURL: window.location.origin,
        });
      } catch {
        throw new Error(
          `${label} sign-in isn't available yet. Please use email sign-in for now.`,
        );
      }
      // Better Auth returns { error } instead of throwing when the
      // provider isn't configured on the Neon branch yet.
      const error = (result as { error?: { message?: string } } | null)
        ?.error;
      if (error) {
        throw new Error(
          `${label} sign-in isn't available yet. Please use email sign-in for now.`,
        );
      }
      // Redirects to the provider; session is restored on return.
    },
    [],
  );

  const signInGoogle = useCallback(
    () => signInSocial("google"),
    [signInSocial],
  );
  const signInMicrosoft = useCallback(
    () => signInSocial("microsoft"),
    [signInSocial],
  );

  const logout = useCallback(async () => {
    if (account && neon) {
      setIsLoggingOut(true);
      try {
        await neon.auth.signOut();
      } catch (err) {
        console.warn("Neon sign-out failed:", err);
      } finally {
        setIsLoggingOut(false);
      }
      await adoptSession(null);
      // Fall through to guest mode: keep the local name/history so the
      // tracker keeps working on this device. (Clearing the name too
      // would send the user back to the landing page.)
      return;
    }
    clearProfile();
  }, [account, adoptSession, clearProfile]);

  const guestProfile = store.profile;
  const firstName =
    account?.name?.trim().split(/\s+/)[0] || guestProfile?.firstName;

  return {
    user:
      account || guestProfile
        ? {
            firstName: firstName || "Friend",
            lastName: undefined as string | undefined,
            profileImageUrl: account?.image ?? undefined,
          }
        : null,
    isLoading,
    isAuthenticated: account !== null || guestProfile !== null,
    isLoggingOut,
    logout,
    // Account-mode extras (additive; guest UI can ignore them).
    neonConfigured,
    account,
    signInEmail,
    signUpEmail,
    signInGoogle,
    signInMicrosoft,
  };
}
