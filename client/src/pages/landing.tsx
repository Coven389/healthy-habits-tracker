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
  const { signInEmail, signUpEmail, signInGoogle, signInMicrosoft } =
    useAuth();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      if (mode === "sign-in") {
        await signInEmail(email.trim(), password);
      } else {
        const { needsVerification } = await signUpEmail(
          name.trim() || "Friend",
          email.trim(),
          password,
        );
        if (needsVerification) {
          setMessage(
            "Account created — check your email for a verification code/link, then sign in.",
          );
          setMode("sign-in");
        }
      }
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-4 w-full max-w-md">
      <CardHeader>
        <CardTitle>
          {mode === "sign-in" ? "Sign in to sync" : "Create an account"}
        </CardTitle>
        <CardDescription>
          Optional — an account syncs your habits across devices. Guest mode
          above keeps working without one.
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
          {message && (
            <p className="text-sm text-muted-foreground" role="status">
              {message}
            </p>
          )}
          <Button type="submit" disabled={busy} data-testid="button-account">
            {busy
              ? "Please wait…"
              : mode === "sign-in"
                ? "Sign in"
                : "Create account"}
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
