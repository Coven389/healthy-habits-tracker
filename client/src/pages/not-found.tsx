import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-16 text-center">
      <h1 className="text-4xl font-bold">404</h1>
      <p className="mt-2 text-muted-foreground">
        That page doesn't exist. Let's get you back to your habits.
      </p>
      <div className="mt-6 flex gap-3">
        <Button asChild>
          <Link href="/habits">Today's habits</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/">Home</Link>
        </Button>
      </div>
    </main>
  );
}
