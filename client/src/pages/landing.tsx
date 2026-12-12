import { useState } from "react";
import { CheckSquare, Flame, Sparkles } from "lucide-react";
import { useHabits } from "@/hooks/use-habits";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

function AccountCard() {
  const {
    signInEmail,
    signUpEmail,
    verifyEmailCode,
    resendVerificationCode,
    signInMagicLink,
    signInGoogle,
    signInMicrosoft,
  } = useAuth();
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "verify">(
    "sign-in",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  const showError = (err: unknown, fallback: string) =>
    setMessage(err instanceof Error ? err.message : fallback);

  const startResendCooldown = () => {
    setResendCooldown(30);
    const timer = window.setInterval(() => {
      setResendCooldown((seconds) => {
        if (seconds <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);
  };

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (mode === "verify") {
        await verifyEmailCode(email.trim(), code.trim());
        // Session adopted by useAuth; App routes into the tracker.
      } else if (mode === "sign-in") {
        const { needsVerification } = await signInEmail(
          email.trim(),
          password,
        );
        if (needsVerification) {
          // Make sure a fresh code is on its way, then ask for it.
          await resendVerificationCode(email.trim()).catch(() => undefined);
          setMode("verify");
          setMessage(
            "Your email isn't verified yet — we sent a code to your inbox. Enter it below.",
          );
          startResendCooldown();
        }
      } else {
        const { needsVerification } = await signUpEmail(
          name.trim() || "Friend",
          email.trim(),
          password,
        );
        if (needsVerification) {
          setMode("verify");
          setMessage(
            "Account created — enter the verification code we emailed you.",
          );
          startResendCooldown();
        }
      }
    } catch (err) {
      showError(err, "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await resendVerificationCode(email.trim());
      setMessage("New code sent — check your email.");
      startResendCooldown();
    } catch (err) {
      showError(err, "Couldn't resend the code. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const sendMagicLink = async () => {
    if (!email.trim()) {
      setMessage("Enter your email above first, then request a sign-in link.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await signInMagicLink(email.trim());
      setMessage(
        "Check your email — we sent a sign-in link. It expires in 5 minutes.",
      );
    } catch (err) {
      showError(err, "Couldn't send the sign-in link. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-4 w-full max-w-md">
      <CardHeader>
        <CardTitle>
          {mode === "verify"
            ? "Verify your email"
            : mode === "sign-in"
              ? "Sign in to sync"
              : "Create an account"}
        </CardTitle>
        <CardDescription>
          {mode === "verify"
            ? `Enter the code we emailed to ${email.trim() || "your inbox"}.`
            : "Optional — an account syncs your habits across devices. Guest mode above keeps working without one."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-3"
        >
          {mode === "verify" ? (
            <Input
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
          ) : (
            <>
              {mode === "sign-up" && (
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  data-testid="input-account-name"
                />
              )}
              <Input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Email"
                autoComplete="email"
                data-testid="input-account-email"
              />
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Password (8+ characters)"
                autoComplete={
                  mode === "sign-in" ? "current-password" : "new-password"
                }
                data-testid="input-account-password"
              />
            </>
          )}
          {message && (
            <p className="text-sm text-muted-foreground" role="status">
              {message}
            </p>
          )}
          <Button type="submit" disabled={busy} data-testid="button-account">
            {busy
              ? "Please wait…"
              : mode === "verify"
                ? "Verify and sign in"
                : mode === "sign-in"
                  ? "Sign in"
                  : "Create account"}
          </Button>
          {mode === "verify" && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy || resendCooldown > 0}
                onClick={() => void resendCode()}
                data-testid="button-resend-code"
              >
                {resendCooldown > 0
                  ? `Resend code in ${resendCooldown}s`
                  : "Resend code"}
              </Button>
              <button
                type="button"
                className="text-sm text-muted-foreground underline"
                onClick={() => {
                  setMode("sign-in");
                  setCode("");
                  setMessage(null);
                }}
              >
                Use a different email
              </button>
            </>
          )}
          {mode !== "verify" && (
            <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void sendMagicLink()}
            data-testid="button-magic-link"
          >
            Email me a sign-in link
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setMessage(null);
              signInGoogle().catch((err: unknown) => {
                setMessage(
                  err instanceof Error
                    ? err.message
                    : "Google sign-in isn't available yet.",
                );
                setBusy(false);
              });
            }}
            data-testid="button-google"
          >
            Continue with Google
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setMessage(null);
              signInMicrosoft().catch((err: unknown) => {
                setMessage(
                  err instanceof Error
                    ? err.message
                    : "Microsoft sign-in isn't available yet.",
                );
                setBusy(false);
              });
            }}
            data-testid="button-microsoft"
          >
            Continue with Microsoft
          </Button>
          <button
            type="button"
            className="text-sm text-muted-foreground underline"
            onClick={() =>
              setMode(mode === "sign-in" ? "sign-up" : "sign-in")
            }
          >
            {mode === "sign-in"
              ? "New here? Create an account"
              : "Already have an account? Sign in"}
          </button>
            </>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

export default function Landing() {
  const { setProfile } = useHabits();
  const { neonConfigured } = useAuth();
  const [name, setName] = useState("");

  const start = () => {
    setProfile(name.trim() || "Friend");
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col items-center px-4 py-10">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10">
          <Sparkles className="h-5 w-5 text-primary" />
        </span>
        <span className="text-lg font-bold">Healthy Habits Tracker</span>
      </div>

      <h1 className="mt-10 max-w-2xl text-center text-4xl font-bold tracking-tight">
        Seven small habits. One healthier day at a time.
      </h1>
      <p className="mt-4 max-w-xl text-center text-muted-foreground">
        Check off your daily wellness habits, build a streak, and watch your
        progress grow — with a little encouragement along the way.
      </p>

      <img
        src="/hero-wellness.png"
        alt="Illustration of a calm, healthy daily routine"
        className="mt-8 w-full max-w-3xl rounded-xl border object-cover"
      />

      <Card className="mt-8 w-full max-w-md">
        <CardHeader>
          <CardTitle>Start tracking today</CardTitle>
          <CardDescription>
            No account or password — your habits are saved only in this
            browser, on this device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              start();
            }}
            className="flex flex-col gap-3"
          >
            <label htmlFor="first-name" className="text-sm font-medium">
              What should we call you?
            </label>
            <Input
              id="first-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your first name"
              autoComplete="given-name"
              data-testid="input-first-name"
            />
            <Button type="submit" data-testid="button-start">
              Start my daily check-in
            </Button>
          </form>
        </CardContent>
      </Card>

      {neonConfigured && <AccountCard />}

      <div className="mt-10 grid w-full max-w-3xl gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CheckSquare className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">Daily check-off</CardTitle>
            <CardDescription>
              Water, movement, healthy food, fresh air, learning, kindness,
              and sleep — seven habits, one simple list.
            </CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <Flame className="h-5 w-5 text-primary" />
            <CardTitle className="text-base">Streaks & progress</CardTitle>
            <CardDescription>
              See your streak, weekly chart, and completion rate so good days
              turn into a routine.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  );
}
