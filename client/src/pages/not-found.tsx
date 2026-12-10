import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-16 text-center">
      <h1 className="text-4xl font-bold">404</h1>
      <p className="mt-2 text-muted-foreground">
        That page doesn't exist. Let's get you back to your habits.
      </p>
      <Button asChild className="mt-6">
        <Link href="/">Back to today's habits</Link>
      </Button>
    </div>
  );
}
