import { useState } from "react";
import { CheckSquare, Flame, Sparkles } from "lucide-react";
import { useHabits } from "@/hooks/use-habits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function Landing() {
  const { setProfile } = useHabits();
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
