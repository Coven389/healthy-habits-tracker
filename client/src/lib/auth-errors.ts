/**
 * Friendly messages for OAuth callback failures. Better Auth redirects
 * back to errorCallbackURL with ?error=<code> when a social sign-in or
 * account-link attempt fails on the provider/Neon side.
 */
const MESSAGES: Record<string, string> = {
  account_not_linked:
    "That Google/Microsoft account uses the same email as your existing account here, but it isn't connected to it yet — so it can't sign you in directly. Sign in with your email and password (or a magic link) first, then open the Dashboard and use Connect Google / Connect Microsoft. After connecting once, that button will sign you straight in.",
  unable_to_link_account:
    "Couldn't connect that account. The provider must verify the same email as your account (for Microsoft, the app needs the xms_edov/acct claims).",
  email_does_not_match:
    "That provider account uses a different email than your account here, so it can't be connected. Use the provider account with the same email.",
  account_already_linked_to_different_user:
    "That provider account is already connected to a different account here.",
  email_not_verified:
    "The provider didn't verify that email address, so sign-in was blocked.",
  email_not_found:
    "The provider didn't share an email address, so sign-in couldn't finish.",
  invalid_code:
    "Sign-in couldn't be completed with the provider. Please try again.",
  oauth_provider_not_found:
    "That sign-in option isn't available yet. Please use email sign-in for now.",
};

/** Read ?error= from the URL, return a friendly message, and clean the URL. */
export function consumeAuthError(): string | null {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("error");
  if (!code) return null;
  params.delete("error");
  params.delete("error_description");
  const query = params.toString();
  window.history.replaceState(
    null,
    "",
    window.location.pathname + (query ? `?${query}` : ""),
  );
  return (
    MESSAGES[code] ||
    "Sign-in didn't finish. Please try again, or use email sign-in."
  );
}
