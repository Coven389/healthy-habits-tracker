import { useCallback, useEffect, useRef, useState } from "react";
import { useHabits } from "@/hooks/use-habits";
import { neon, neonConfigured, type AccountUser } from "@/lib/neon";
import {
  clearQueue,
  ensureProfile,
  getSyncStatus,
  mergeOnSignIn,
  pendingSyncCount,
  setSyncUser,
} from "@/lib/sync";
import { clearStoreNamespace, loadStore } from "@/lib/habits";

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
/**
 * RC-10 guest minimization: only contact Neon on load when this device
 * has evidence of a session (flag set at sign-in/sign-up/magic-link/
 * social start, cleared on sign-out / no session). First-time guests
 * make no Neon request. The flag holds no identity — just "1".
 */
const SESSION_FLAG = "hht-has-session";
function setSessionFlag(on: boolean) {
  try {
    if (on) window.localStorage.setItem(SESSION_FLAG, "1");
    else window.localStorage.removeItem(SESSION_FLAG);
  } catch { /* ignore */ }
}
function hasSessionFlag(): boolean {
  try { return window.localStorage.getItem(SESSION_FLAG) === "1"; }
  catch { return false; }
}

export function useAuth() {
  const { store, setProfile, clearProfile } = useHabits();
  const [account, setAccount] = useState<AccountUser | null>(null);
  const [isLoading, setIsLoading] = useState(
    () => neonConfigured && hasSessionFlag(),
  );
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const mergedFor = useRef<string | null>(null);

  const adoptSession = useCallback(
    async (user: AccountUser | null) => {
      // Namespace-first (CB-06): setSyncUser switches the store namespace
      // immediately, so profile writes and pushes land in the account
      // cache, never the guest cache. Merge is single-flight in sync.ts,
      // so per-component useAuth instances cannot race it (CB-05).
      setSessionFlag(Boolean(user));
      setSyncUser(user?.id ?? null);
      setAccount(user);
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
    if (!neon || !hasSessionFlag()) return;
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
      const { data, error } = await neon.auth.signIn.email({
        email,
        password,
      });
      // Neon requires verified email (403 EMAIL_NOT_VERIFIED): route the
      // user to the code-entry step instead of showing a dead-end error.
      if (error?.code === "EMAIL_NOT_VERIFIED") {
        return { needsVerification: true };
      }
      if (error) {
        throw new Error(
          error.message || "Sign-in failed. Please check your details.",
        );
      }
      if (data?.user) {
        await adoptSession({
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          image: data.user.image,
        });
      }
      return { needsVerification: false };
    },
    [adoptSession],
  );

  const signUpEmail = useCallback(
    async (name: string, email: string, password: string) => {
      if (!neon) throw new Error("Accounts are not configured.");
      const { data, error } = await neon.auth.signUp.email({
        name,
        email,
        password,
      });
      if (error) {
        throw new Error(
          error.message || "Sign-up failed. Please try again.",
        );
      }
      // Email verification is required on the Neon branch: data.user
      // exists but token is null until the emailed code is entered.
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

  // Verify the emailed code (POST email-otp/verify-email). On success
  // Neon establishes a session; adopt it so local history merges/syncs
  // exactly like any other sign-in.
  const verifyEmailCode = useCallback(
    async (email: string, otp: string) => {
      if (!neon) throw new Error("Accounts are not configured.");
      const { data, error } = await neon.auth.emailOtp.verifyEmail({
        email,
        otp,
      });
      if (error) {
        throw new Error(
          error.code === "INVALID_OTP"
            ? "That code isn't right or has expired. Check the email and try again, or resend a new code."
            : error.message || "Verification failed. Please try again.",
        );
      }
      if (data?.user && data.token) {
        await adoptSession({
          id: data.user.id,
          email: data.user.email,
          name: data.user.name,
          image: data.user.image,
        });
        return;
      }
      // Verified but no token in the response: pick the session up.
      const session = await neon.auth.getSession();
      if (session.data?.user) {
        await adoptSession({
          id: session.data.user.id,
          email: session.data.user.email,
          name: session.data.user.name,
          image: session.data.user.image,
        });
        return;
      }
      throw new Error(
        "Email verified — please sign in with your email and password.",
      );
    },
    [adoptSession],
  );

  const resendVerificationCode = useCallback(async (email: string) => {
    if (!neon) throw new Error("Accounts are not configured.");
    const { error } = await neon.auth.emailOtp.sendVerificationOtp({
      email,
      type: "email-verification",
    });
    if (error) {
      throw new Error(
        error.message || "Couldn't resend the code. Please try again.",
      );
    }
  }, []);

  // Passwordless sign-in for EXISTING accounts (POST
  // sign-in/magic-link). RC-10: Neon "Allow New User Registration"
  // for magic link must be OFF (neon/AUTH_AGE_GATE.md) — there is no
  // client flag, so server config is what stops a magic link from
  // creating an account without the age screen. New users create an
  // account on /create-account instead. The emailed link verifies on
  // Neon's auth domain and redirects back to callbackURL with a
  // session, which the restore-on-load effect picks up.
  const signInMagicLink = useCallback(async (email: string) => {
    if (!neon) throw new Error("Accounts are not configured.");
    setSessionFlag(true);
    const { error } = await neon.auth.signIn.magicLink({
      email,
      callbackURL: `${window.location.origin}/habits`,
    });
    if (error) {
      throw new Error(
        error.message ||
          "Couldn't send the sign-in link. Please try again.",
      );
    }
  }, []);

  const signInSocial = useCallback(
    async (provider: "google" | "microsoft", requestSignUp = false) => {
      if (!neon) throw new Error("Accounts are not configured.");
      setSessionFlag(true);
      const label = provider === "google" ? "Google" : "Microsoft";
      let result: unknown;
      try {
        result = await neon.auth.signIn.social({
          provider,
          // RC-10: true only from the age-screened /create-account
          // flow; /sign-in passes false so new social identities are
          // not implicitly registered (with Neon disableImplicitSignUp).
          requestSignUp,
          callbackURL: `${window.location.origin}/habits`,
          // On failure Neon redirects here with ?error=<code>; the
          // sign-in page turns that into friendly guidance (e.g.
          // account_not_linked: sign in by email, then connect the
          // provider from the Dashboard) instead of Better Auth's
          // default error page.
          errorCallbackURL: `${window.location.origin}/sign-in`,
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
    (requestSignUp = false) => signInSocial("google", requestSignUp),
    [signInSocial],
  );
  const signInMicrosoft = useCallback(
    (requestSignUp = false) => signInSocial("microsoft", requestSignUp),
    [signInSocial],
  );

  // Account linking: connect Google/Microsoft to the signed-in email
  // account so any of them signs into the same user (same habit data).
  // Server rules (Better Auth): the provider email must match the
  // account email and be verified by the provider (for Microsoft that
  // needs the xms_edov/acct ID-token claims in Entra), and the provider
  // account must not already belong to a different user. Failures come
  // back as ?error=<code> on errorCallbackURL.
  const listLinkedProviders = useCallback(async (): Promise<string[]> => {
    if (!neon) return [];
    const { data, error } = await neon.auth.listAccounts();
    if (error || !data) return [];
    return data.map((a) => a.providerId);
  }, []);

  const linkSocialAccount = useCallback(
    async (provider: "google" | "microsoft") => {
      if (!neon) throw new Error("Accounts are not configured.");
      const label = provider === "google" ? "Google" : "Microsoft";
      const callbackURL = `${window.location.origin}/dashboard`;
      let result: unknown;
      try {
        result = await neon.auth.linkSocial({ provider, callbackURL, errorCallbackURL: callbackURL });
      } catch {
        throw new Error(
          `Couldn't start connecting ${label}. Please try again.`,
        );
      }
      const error = (result as { error?: { message?: string } } | null)
        ?.error;
      if (error) {
        throw new Error(
          error.message ||
            `Couldn't start connecting ${label}. Please try again.`,
        );
      }
      // Redirects to the provider; returns to /dashboard either way.
    },
    [],
  );

  const logout = useCallback(async () => {
    if (account && neon) {
      // RC-36: never silently discard unsynced changes on sign-out.
      // They stay queued on this device for the next sign-in; the user
      // is told and can cancel.
      const pending = pendingSyncCount(account.id);
      if (
        pending > 0 &&
        !window.confirm(
          `You have ${pending} unsynced change${pending === 1 ? "" : "s"}. ` +
            "They will stay saved on this device and sync next time you " +
            "sign in to this account. Sign out anyway?",
        )
      ) {
        return;
      }
      setSessionFlag(false);
      setIsLoggingOut(true);
      try {
        await neon.auth.signOut();
      } catch (err) {
        console.warn("Neon sign-out failed:", err);
      } finally {
        setIsLoggingOut(false);
      }
      // CB-06: purge the account cache on sign-out when nothing is
      // pending, so the next person on a shared device cannot see it.
      // Pending sync/overflow/decisions keep the cache for next sign-in.
      const accountStore = loadStore(account.id);
      const clean =
        getSyncStatus().pending === 0 &&
        accountStore.overflowHabits.length === 0 &&
        accountStore.pendingMergeDecisions.length === 0;
      await adoptSession(null);
      if (clean) {
        clearStoreNamespace(account.id);
        clearQueue(account.id);
      }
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
    verifyEmailCode,
    resendVerificationCode,
    signInMagicLink,
    signInGoogle,
    signInMicrosoft,
    listLinkedProviders,
    linkSocialAccount,
  };
}
