import { useState } from "react";
import { AgeScreen } from "@/components/age-screen";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { PublicLayout } from "@/components/public-layout";
import {
  AuthMessage,
  GuestButton,
  SocialButtons,
  VerifyCodeForm,
  useAuthErrorMessage,
} from "@/components/auth-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function CreateAccount() {
  const { account, neonConfigured, signUpEmail } = useAuth();
  const [, setLocation] = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [message, setMessage] = useAuthErrorMessage();
  // Eligibility is in-memory only for this mount — never restored
  // from storage (see lib/age-screen.ts).
  const [ageEligible, setAgeEligible] = useState(false);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { needsVerification } = await signUpEmail(
        name.trim() || "Friend",
        email.trim(),
        password,
      );
      if (needsVerification) {
        setVerifying(true);
      } else {
        setLocation("/habits");
      }
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Sign-up failed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto flex w-full max-w-md flex-col px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle as="h1">
              {verifying ? "Verify your email" : "Create your account"}
            </CardTitle>
            <CardDescription>
              {verifying
                ? "Almost there — enter the code we emailed you to finish."
                : "An account syncs your habits across devices. Your guest history on this device merges into it."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {account ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  You're already signed in as {account.email}.
                </p>
                <Button asChild>
                  <Link href="/habits">Open tracker</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/dashboard">Go to Dashboard</Link>
                </Button>
              </div>
            ) : !ageEligible ? (
              <AgeScreen onEligible={() => setAgeEligible(true)} />
            ) : verifying ? (
              <VerifyCodeForm
                email={email.trim()}
                onUseDifferentEmail={() => {
                  setVerifying(false);
                  setMessage(null);
                }}
              />
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
                className="flex flex-col gap-3"
              >
                <label className="text-sm font-medium" htmlFor="create-name">Your name</label>
                <Input
                  id="create-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  data-testid="input-account-name"
                />
                <label className="text-sm font-medium" htmlFor="create-email">Email</label>
                <Input
                  id="create-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Email"
                  autoComplete="email"
                  data-testid="input-account-email"
                />
                <label className="text-sm font-medium" htmlFor="create-password">Password</label>
                <Input
                  id="create-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password (8+ characters)"
                  autoComplete="new-password"
                  data-testid="input-account-password"
                />
                <AuthMessage message={message} />
                {neonConfigured ? (
                  <>
                    <Button
                      type="submit"
                      disabled={busy}
                      data-testid="button-create-account"
                    >
                      {busy ? "Please wait…" : "Create account"}
                    </Button>
                    <SocialButtons
                      busy={busy}
                      setBusy={setBusy}
                      setMessage={setMessage}
                      intent="create"
                    />
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Accounts aren't configured on this deployment — guest mode
                    below keeps working.
                  </p>
                )}
                <p className="text-center text-xs text-muted-foreground">
                  By creating an account you agree to the{" "}
                  <Link href="/terms" className="underline">Terms</Link> and{" "}
                  <Link href="/privacy" className="underline">Privacy Policy</Link>{" "}
                  (drafts pending adult/legal review). Your habits and
                  check-ins will be stored in your account and sync across
                  devices. Please don't put private medical details in
                  habit names.
                </p>
                <GuestButton />
                <p className="text-center text-sm text-muted-foreground">
                  Already have an account?{" "}
                  <Link href="/sign-in" className="underline">
                    Sign in
                  </Link>
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
