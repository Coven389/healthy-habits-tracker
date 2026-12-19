import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  BarChart3,
  CheckSquare,
  CloudUpload,
  Flame,
  KeyRound,
  ListChecks,
} from "lucide-react";
import { HABITS } from "@/lib/habits";
import { useAuth } from "@/hooks/use-auth";
import { useHabits } from "@/hooks/use-habits";
import { PublicLayout } from "@/components/public-layout";
import { AuthMessage, useAuthErrorMessage } from "@/components/auth-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const FEATURES = [
  {
    icon: CheckSquare,
    title: "Seven daily habits",
    text: "Water, movement, healthy food, fresh air, learning, kindness, and sleep — one simple check-off list for the day.",
  },
  {
    icon: Flame,
    title: "Streaks that motivate",
    text: "See your current streak, best streak, and weekly completion so good days turn into a routine.",
  },
  {
    icon: BarChart3,
    title: "Progress you can see",
    text: "A progress page and dashboard show how each habit is going over the week and month.",
  },
  {
    icon: CloudUpload,
    title: "Syncs with an account",
    text: "Create a free account and your check-offs sync across devices. Guest history on this device merges in when you sign up.",
  },
];

const STEPS = [
  {
    icon: ListChecks,
    title: "1. Check off today",
    text: "Open the tracker and tick each habit as you do it — it takes seconds.",
  },
  {
    icon: Flame,
    title: "2. Build your streak",
    text: "Come back tomorrow and keep the chain going. Small days add up.",
  },
  {
    icon: KeyRound,
    title: "3. Keep it everywhere",
    text: "Sign in with email, a magic link, Google, or Microsoft — or just continue as a guest on this device.",
  },
];

export default function HomePage() {
  const { account, isAuthenticated } = useAuth();
  const { store, setProfile } = useHabits();
  const [, setLocation] = useLocation();
  const [guestName, setGuestName] = useState("");
  const [message] = useAuthErrorMessage();
  const isGuest = isAuthenticated && !account;

  const startAsGuest = () => {
    if (!store.profile) setProfile(guestName.trim() || "Friend");
    setLocation("/habits");
  };

  return (
    <PublicLayout>
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center px-4 py-10">
        <h1 className="max-w-2xl text-center text-4xl font-bold tracking-tight">
          Seven small habits. One healthier day at a time.
        </h1>
        <p className="mt-4 max-w-xl text-center text-muted-foreground">
          Check off your daily wellness habits, build a streak, and watch your
          progress grow — with a little encouragement along the way.
        </p>

        <div className="mt-6 w-full max-w-xl">
          <AuthMessage message={message} />
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {account || isGuest ? (
            <>
              <Button asChild size="lg">
                <Link href="/habits">Open tracker</Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/dashboard">Dashboard</Link>
              </Button>
              {isGuest && (
                <Button asChild variant="ghost" size="lg">
                  <Link href="/create-account">Create account to sync</Link>
                </Button>
              )}
            </>
          ) : (
            <>
              <Button asChild size="lg">
                <Link href="/create-account">Create account</Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </>
          )}
        </div>

        {!account && (
          <Card className="mt-8 w-full max-w-md">
            <CardHeader>
              <CardTitle as="h2">Continue as guest</CardTitle>
              <CardDescription>
                No account or password — your habits are saved only in this
                browser, on this device. You can create an account later and
                your history merges in.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  startAsGuest();
                }}
                className="flex flex-col gap-3"
              >
                {!store.profile && (
                  <>
                    <label htmlFor="guest-name" className="text-sm font-medium">
                      What should we call you?
                    </label>
                    <Input
                      id="guest-name"
                      value={guestName}
                      onChange={(event) => setGuestName(event.target.value)}
                      placeholder="Nickname (optional)"
                      autoComplete="nickname"
                      data-testid="input-first-name"
                    />
                  </>
                )}
                <Button type="submit" data-testid="button-guest-start">
                  {isGuest
                    ? "Continue as guest — open tracker"
                    : "Start my daily check-in"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <picture className="mt-10 w-full max-w-3xl">
          <source
            type="image/webp"
            srcSet="/hero-wellness-480.webp 480w, /hero-wellness-768.webp 768w, /hero-wellness-1024.webp 1024w, /hero-wellness-1408.webp 1408w"
            sizes="(max-width: 640px) calc(100vw - 2rem), 768px"
          />
          <img
            src="/hero-wellness-1024.jpg"
            srcSet="/hero-wellness-480.jpg 480w, /hero-wellness-768.jpg 768w, /hero-wellness-1024.jpg 1024w, /hero-wellness-1408.jpg 1408w"
            sizes="(max-width: 640px) calc(100vw - 2rem), 768px"
            width={1408}
            height={768}
            fetchPriority="high"
            decoding="async"
            alt="Illustration of a calm, healthy daily routine"
            className="w-full rounded-xl border object-cover"
          />
        </picture>

        <div className="mt-10 grid w-full gap-4 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <Card key={feature.title}>
              <CardHeader>
                <feature.icon className="h-5 w-5 text-primary" />
                <CardTitle as="h2" className="text-base">{feature.title}</CardTitle>
                <CardDescription>{feature.text}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">
          How it works
        </h2>
        <div className="mt-4 grid w-full gap-4 sm:grid-cols-3">
          {STEPS.map((step) => (
            <Card key={step.title}>
              <CardHeader>
                <step.icon className="h-5 w-5 text-primary" />
                <CardTitle as="h3" className="text-base">{step.title}</CardTitle>
                <CardDescription>{step.text}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>

        <h2 className="mt-12 text-2xl font-bold tracking-tight">
          Today's seven habits
        </h2>
        <ul className="mt-4 grid w-full max-w-3xl gap-2 sm:grid-cols-2">
          {HABITS.map((habit) => (
            <li
              key={habit.id}
              className="rounded-md border px-3 py-2 text-sm"
            >
              <span className="font-medium">{habit.title}</span>
              <span className="text-muted-foreground">
                {" "}
                — {habit.description}
              </span>
            </li>
          ))}
        </ul>

        <Card className="mt-12 w-full max-w-3xl">
          <CardHeader>
            <CardTitle as="h2" className="text-base">Ways to sign in</CardTitle>
            <CardDescription>
              Email and password (with a verification code), a magic link
              emailed to you, Google, or Microsoft. Already have an account?
              Connect Google and Microsoft from the Dashboard so they all sign
              into the same account and habit history. Prefer no account?
              Guest mode keeps everything on this device.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {account ? (
              <Button asChild>
                <Link href="/dashboard">Manage connected sign-in methods</Link>
              </Button>
            ) : (
              <>
                <Button asChild>
                  <Link href="/create-account">Create account</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/sign-in">Sign in</Link>
                </Button>
                <Button variant="ghost" onClick={startAsGuest}>
                  Continue as guest
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
