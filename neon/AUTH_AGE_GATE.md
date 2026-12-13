# Auth age gate (RC-10 Option 1) — paths, enforcement, limits

Accounts are 13+. Under-13s use guest mode (full tracker, on-device
only). The neutral age screen collects birth month/year in memory
only — never stored or transmitted. "Eligible" is never persisted
(React state for the current page mount only); only an "under-13"
result is kept in sessionStorage for retry friction in the tab.

## Account-creation path audit

| Path | Can create account? | Gate |
|---|---|---|
| `/create-account` email sign-up | Yes | Age screen first |
| `/create-account` Google/Microsoft | Yes | Age screen first; `requestSignUp: true` sent only here |
| `/sign-in` email + password | No (existing only) | Not age-gated |
| `/sign-in` Google/Microsoft | Was yes (implicit) | `requestSignUp: false`; sign-in intent only |
| `/sign-in` magic link | Yes if Neon allows new registration | Server config required (below) |
| Dashboard Connect Google/Microsoft | No (links to signed-in account) | Existing session required |
| Verification code | Completes an already-started sign-up/sign-in | Inherits the path above |

## Required Neon configuration (adult admin, before public release)

Client flags alone do not stop implicit registration; Neon Managed
Better Auth server settings complete the gate. Verify/set in the
Neon Console for the production branch (no change made by Muse):

1. **Magic Link → "Allow New User Registration": OFF.** Magic links
   then sign in existing accounts only; there is no client flag for
   this. Until this is off, a magic link to a new email can still
   create an account without the age screen.
2. **Social providers (Google/Microsoft) → disable implicit
   sign-up** (`disableImplicitSignUp`) if the console exposes it.
   With it on, `/sign-in` social (`requestSignUp: false`) rejects
   new identities, while age-screened `/create-account`
   (`requestSignUp: true`) can still register. If the console does
   not expose it, record that and rely on the UI intent separation
   plus the actual-knowledge procedure in the Terms draft.

After changing either setting, test with synthetic accounts:
new social identity via /sign-in is rejected, via /create-account
(after age screen) succeeds; magic link to a new email creates
nothing, to an existing account signs in.

## Server limitation (honest residual)

This is a client-side neutral age screen in front of a managed auth
service. A determined user can lie about birth month/year, and a
direct API caller can call Neon auth endpoints (including social
sign-in with `requestSignUp: true`) without this UI at all. True
server-side age enforcement would need a backend proxy/hooks in
front of account creation, which Managed Better Auth does not
provide here. Mitigations in place: neutral screen with no stored
birthdate, eligible never persisted, under-13 retry friction,
sign-in paths made sign-in-only, required Neon settings above, and
the Terms actual-knowledge procedure (pause/delete under-13
accounts when learned). Adult-admin/legal review decides whether
this residual is acceptable for launch or a backend gate is built.
