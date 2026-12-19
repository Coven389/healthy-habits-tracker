import { useState } from "react";
import { Link } from "wouter";
import {
  isAtLeast13,
  loadAgeScreenResult,
  saveAgeScreenResult,
  type AgeScreenResult,
} from "@/lib/age-screen";
import { Button } from "@/components/ui/button";
import { GuestButton } from "@/components/auth-shared";
import { Input } from "@/components/ui/input";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * Neutral age screen (RC-10 Option 1): no default answer, no hint of
 * the "right" answer before entry, birth month/year never stored.
 * Under-13s are routed to guest mode, not blocked from the tracker.
 */
export function AgeScreen({
  onEligible,
}: {
  onEligible: () => void;
}) {
  const [result, setResult] = useState<AgeScreenResult | null>(() =>
    loadAgeScreenResult(),
  );
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (result === "eligible") {
    // Parent renders the account form; this is a fallback only.
    return (
      <Button type="button" onClick={onEligible}>
        Continue
      </Button>
    );
  }

  if (result === "under-13") {
    return (
      <div className="flex flex-col gap-3" data-testid="age-screen-under13">
        <p className="text-sm">
          Thanks for telling us! Accounts are for ages 13 and up, so you
          can't create one yet — but you can still use the full tracker
          as a guest. Guest habits stay only on this device.
        </p>
        <p className="text-sm text-muted-foreground">
          If you'd like your habits to sync across devices, ask a parent
          or guardian to help — they can use guest mode with you on this
          device.
        </p>
<GuestButton label="Continue as guest" />
        <Button asChild variant="outline">
          <Link href="/">Back to home</Link>
        </Button>
      </div>
    );
  }

  const submit = () => {
    const m = Number(month);
    const y = Number(year);
    if (!m || !y || String(y).length !== 4) {
      setError("Please choose your birth month and enter your birth year.");
      return;
    }
    const eligible = isAtLeast13(m, y);
    const next: AgeScreenResult = eligible ? "eligible" : "under-13";
    saveAgeScreenResult(next);
    setResult(next);
    if (eligible) onEligible();
  };

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="age-screen"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm">
        Before creating an account, please tell us when you were born.
        This is only used to check account eligibility — it is not
        stored or sent anywhere.
      </p>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Birth month
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="min-h-11 rounded-md border bg-background px-3 text-sm"
          data-testid="select-birth-month"
        >
          <option value="">Choose a month</option>
          {MONTHS.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Birth year
        <Input
          inputMode="numeric"
          autoComplete="bday-year"
          placeholder="YYYY"
          maxLength={4}
          value={year}
          onChange={(e) => setYear(e.target.value.replace(/\D/g, ""))}
          data-testid="input-birth-year"
        />
      </label>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" data-testid="button-age-screen-continue">
        Continue
      </Button>
      <GuestButton />
      <p className="text-center text-sm text-muted-foreground">
        Prefer not to? Use guest mode instead — no account needed.
      </p>
    </form>
  );
}
