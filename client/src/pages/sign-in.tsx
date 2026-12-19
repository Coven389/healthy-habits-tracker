import { useState } from "react";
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

export default function SignIn() {
  const {
    account,
    neonConfigured,
    signInEmail,
    resendVerificationCode,
    signInMagicLink,
  } = useAuth();
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [message, setMessage] = useAuthErrorMessage();

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { needsVerification } = await signInEmail(email.trim(), password);
      if (needsVerification) {
        // Unverified account: send a fresh code and show the code step.
        await resendVerificationCode(email.trim()).catch(() => undefined);
        setVerifying(true);
      } else {
        setLocation("/habits");
      }
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : "Sign-in failed. Please check your details.",
      );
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
      setMessage(
        err instanceof Error
          ? err.message
          : "Couldn't send the sign-in link. Please try again.",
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
              {verifying ? "Verify your email" : "Welcome back"}
            </CardTitle>
            <CardDescription>
              {verifying
                ? "Your email isn't verified yet — enter the code we just sent."
                : "Sign in to sync your habits across devices."}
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
                <label className="text-sm font-medium" htmlFor="sign-in-email">Email</label>
                <Input
                  id="sign-in-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Email"
                  autoComplete="email"
                  data-testid="input-account-email"
                />
                <label className="text-sm font-medium" htmlFor="sign-in-password">Password</label>
                <Input
                  id="sign-in-password"
                  type="password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  autoComplete="current-password"
                  data-testid="input-account-password"
                />
                <AuthMessage message={message} />
                {neonConfigured ? (
                  <>
                    <Button type="submit" disabled={busy} data-testid="button-sign-in">
                      {busy ? "Please wait…" : "Sign in"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void sendMagicLink()}
                      data-testid="button-magic-link"
                    >
                      Email me a sign-in link
                    </Button>
                    <SocialButtons
                      busy={busy}
                      setBusy={setBusy}
                      setMessage={setMessage}
                      intent="sign-in"
                    />
                    <p className="text-center text-xs text-muted-foreground">
                      Google, Microsoft, and sign-in links are for
                      existing accounts. New here? Create an account
                      below (ages 13+).
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Accounts aren't configured on this deployment — guest mode
                    below keeps working.
                  </p>
                )}
                <GuestButton />
                <p className="text-center text-sm text-muted-foreground">
                  New here?{" "}
                  <Link href="/create-account" className="underline">
                    Create an account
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
