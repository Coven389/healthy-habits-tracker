/**
 * RC-10 Option 1: neutral age screen before account creation.
 * Birth month/year are used only in memory to compute eligibility —
 * never stored or transmitted. "Eligible" is NEVER persisted: it lives
 * only in React state for the current page mount, so it cannot be
 * forged by writing sessionStorage or inherited by the next person on
 * a shared device. Only an "under-13" result is kept in sessionStorage
 * (neutral-screen retry friction; cleared when the tab closes).
 */
export type AgeScreenResult = "eligible" | "under-13";

const KEY = "hht-age-screen-result";

/** True if someone born in month/year (1-12) is at least 13 on `now`.
 *  Month granularity: turning 13 this month counts as eligible only
 *  once the birth month has fully arrived is unknowable without the
 *  day, so the birth month itself is treated conservatively as not
 *  yet 13 unless the year difference exceeds 13. */
export function isAtLeast13(
  birthMonth: number,
  birthYear: number,
  now: Date = new Date(),
): boolean {
  if (
    !Number.isInteger(birthMonth) ||
    birthMonth < 1 ||
    birthMonth > 12 ||
    !Number.isInteger(birthYear) ||
    birthYear < 1900 ||
    birthYear > now.getFullYear()
  ) {
    return false;
  }
  const ageYears = now.getFullYear() - birthYear;
  if (ageYears > 13) return true;
  if (ageYears < 13) return false;
  // Exactly 13 by year: eligible only after the birth month has passed,
  // since the birth day is not collected.
  return now.getMonth() + 1 > birthMonth;
}

/** Only the under-13 result is ever read back; a stored "eligible"
 *  value (legacy or forged) is ignored by design. */
export function loadAgeScreenResult(): AgeScreenResult | null {
  try {
    return window.sessionStorage.getItem(KEY) === "under-13"
      ? "under-13"
      : null;
  } catch {
    return null;
  }
}

export function saveAgeScreenResult(result: AgeScreenResult): void {
  try {
    if (result === "under-13") window.sessionStorage.setItem(KEY, result);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage unavailable — the in-memory result still applies.
  }
}

/**
 * Account-creation paths audit (RC-10): every route that can create a
 * Neon account, and whether neutral age eligibility must come first.
 * Existing-account sign-in paths must not be age-gated; they are made
 * sign-in-only instead (social: requestSignUp=false; magic link:
 * Neon "Allow New User Registration" must be OFF — see
 * neon/AUTH_AGE_GATE.md). Account linking requires an existing
 * signed-in account, so it cannot create one.
 */
export type AuthPath =
  | "email-sign-up"
  | "social-sign-up"
  | "email-sign-in"
  | "social-sign-in"
  | "magic-link-sign-in"
  | "link-social-account";

export function requiresAgeEligibility(path: AuthPath): boolean {
  return path === "email-sign-up" || path === "social-sign-up";
}

/** Better Auth social sign-in: only the age-screened create-account
 *  flow may explicitly request sign-up. The sign-in page never does,
 *  so with Neon disableImplicitSignUp a new social identity is
 *  rejected instead of silently creating an account. */
export function socialRequestSignUp(intent: "sign-in" | "create"): boolean {
  return intent === "create";
}
