import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { consumeAuthError } from "@/lib/auth-errors";
import { socialRequestSignUp } from "@/lib/age-screen";
import { useAuth } from "@/hooks/use-auth";
import { useHabits } from "@/hooks/use-habits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Friendly message banner for auth pages (errors + status notes). */
export function AuthMessage({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      className="rounded-md border bg-muted/50 px-3 py-2 text-sm"
      role="status"
      data-testid="text-auth-message"
    >
      {message}
    </p>
  );
}

/**
 * Pick up a failed Google/Microsoft callback (?error=<code>) once on
 * mount and show the friendly guidance. Returns [message, setMessage].
 */
export function useAuthErrorMessage() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    setMessage(consumeAuthError());
  }, []);
  return [message, setMessage] as const;
}

/**
 * Continue with Google / Microsoft buttons with shared busy handling.
 * intent="create" is rendered only after the neutral age screen on
 * /create-account and explicitly requests sign-up; intent="sign-in"
 * (the /sign-in page) never requests sign-up, so a brand-new social
 * identity cannot silently create an account there (RC-10).
 */
export function SocialButtons({
  busy,
  setBusy,
  setMessage,
  intent = "sign-in",
}: {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setMessage: (message: string | null) => void;
  intent?: "sign-in" | "create";
}) {
  const { signInGoogle, signInMicrosoft } = useAuth();
  const requestSignUp = socialRequestSignUp(intent);
  const verb = intent === "create" ? "Sign up with" : "Continue with";

  const start = (provider: "google" | "microsoft") => {
    setBusy(true);
    setMessage(null);
    const signIn = provider === "google" ? signInGoogle : signInMicrosoft;
    signIn(requestSignUp).catch((err: unknown) => {
      setMessage(
        err instanceof Error
          ? err.message
          : "That sign-in option isn't available yet. Please use email sign-in for now.",
      );
      setBusy(false);
    });
    // On success the browser redirects to the provider.
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => start("google")}
        data-testid="button-google"
      >
        {verb} Google
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => start("microsoft")}
        data-testid="button-microsoft"
      >
        {verb} Microsoft
      </Button>
    </>
  );
}

/**
 * Guest entry: keeps any existing local profile/history, otherwise
 * starts with a friendly default name. Goes straight to the tracker.
 */
export function GuestButton({ label = "Continue as guest" }: { label?: string }) {
  const { store, setProfile } = useHabits();
  const [, setLocation] = useLocation();
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => {
        if (!store.profile) setProfile("Friend");
        setLocation("/habits");
      }}
      data-testid="button-guest"
    >
      {label}
    </Button>
  );
}

/**
 * Verification-code step, shared by create-account (after sign-up) and
 * sign-in (unverified account routed here). On success the session is
 * adopted by useAuth and we go to the tracker.
 */
export function VerifyCodeForm({
  email,
  onUseDifferentEmail,
}: {
  email: string;
  onUseDifferentEmail: () => void;
}) {
  const { verifyEmailCode, resendVerificationCode } = useAuth();
  const [, setLocation] = useLocation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(30);
  const [message, setMessage] = useState<string | null>(
    `Enter the verification code we emailed to ${email}.`,
  );
  const timer = useRef<number | null>(null);

  const startCooldown = () => {
    setCooldown(30);
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(() => {
      setCooldown((seconds) => {
        if (seconds <= 1) {
          if (timer.current) window.clearInterval(timer.current);
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);
  };

  // A code was just sent by the sign-up / sign-in step that led here.
  useEffect(() => {
    startCooldown();
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await verifyEmailCode(email, code.trim());
      setLocation("/habits");
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Verification failed. Please try again.",
      );
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await resendVerificationCode(email);
      setMessage("New code sent — check your email.");
      startCooldown();
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Couldn't resend the code. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-3"
    >
      <label className="text-sm font-medium" htmlFor="verification-code">Verification code</label>
      <Input
        id="verification-code"
        value={code}
        onChange={(event) =>
          setCode(event.target.value.replace(/\D/g, "").slice(0, 8))
        }
        placeholder="Verification code"
        autoComplete="one-time-code"
        inputMode="numeric"
        required
        data-testid="input-verification-code"
      />
      <AuthMessage message={message} />
      <Button type="submit" disabled={busy} data-testid="button-verify">
        {busy ? "Please wait…" : "Verify and sign in"}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={busy || cooldown > 0}
        onClick={() => void resend()}
        data-testid="button-resend-code"
      >
        {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
      </Button>
      <button
        type="button"
        className="min-h-11 py-2 text-sm text-muted-foreground underline"
        onClick={onUseDifferentEmail}
      >
        Use a different email
      </button>
    </form>
  );
}
