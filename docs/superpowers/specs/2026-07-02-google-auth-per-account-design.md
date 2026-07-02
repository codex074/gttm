# Google Sign-In + Per-Account Data — Design

## Context

Dime Port Dashboard currently persists portfolio data to a single shared Firestore
document (`portfolios/default`), publicly readable/writable (no security rules are
checked into the repo, and an unauthenticated `curl` against the Firestore REST API
confirms open access). Any visitor to the deployed site sees and can mutate the same
data. This spec adds Google Sign-In so each Google account gets its own private
portfolio.

This is sub-project 1 of 2. Sub-project 2 (edit/delete existing transactions) is
out of scope here and will be designed separately once this data model lands, since
it needs to target `portfolios/{email}/transactions` rather than the current shared path.

## Goals

- Any Google account can sign in and get its own portfolio; no invite/allow-list.
- The whole app is gated behind sign-in when Firebase is configured — no more
  anonymous viewing of any portfolio data.
- New accounts start with an empty portfolio, not the demo/mock seed data.
- Firestore rules enforce that a user can only read/write their own portfolio.
- The legacy `portfolios/default` document (255 imported transactions, recomputed
  aggregates from the earlier session) is deleted after this ships — it isn't
  migrated to any account.
- Local development without a configured Firebase project keeps working exactly as
  today (in-memory seed data, no auth).

## Non-goals

- Editing or deleting existing transactions (sub-project 2).
- Multi-portfolio-per-account, sharing a portfolio between accounts, or roles.
- Email/password or other auth providers — Google only.
- Migrating any existing Firestore data into a real user's account.

## Data model

Old:
```
portfolios/default                       (single shared doc, portfolioId from env var)
portfolios/default/transactions/{docId}
```

New:
```
portfolios/{email}                       (email = signed-in Google account email)
portfolios/{email}/transactions/{docId}
```

`VITE_FIREBASE_PORTFOLIO_ID` is removed from `.env.example`/`.env.local` — the
portfolio id is always the signed-in user's email, never configured statically.

## Components

### `src/services/firebase.ts`

Today this module computes `portfolioDoc` / `portfolioTransactions` once at import
time from a static env-var portfolio id. Since the path now depends on who's
signed in, it changes to export:

- `auth` — `getAuth(app)` (or `null` if `!isFirebaseConfigured`)
- `googleProvider` — `new GoogleAuthProvider()`
- `getPortfolioDoc(email: string)` — `doc(database, 'portfolios', email)`
- `getPortfolioTransactionsCollection(email: string)` — `collection(database, 'portfolios', email, 'transactions')`

`isFirebaseConfigured` stays as the existing capability check.

### `src/hooks/useAuth.ts` (new)

```ts
function useAuth(): {
  user: User | null;
  authLoading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}
```

- Subscribes to `onAuthStateChanged(auth, ...)` on mount; unsubscribes on unmount.
- `authLoading` starts `true` (while Firebase Auth is resolving persisted session)
  and flips to `false` once the first auth state callback fires.
- `signIn` calls `signInWithPopup(auth, googleProvider)`; errors (popup closed,
  blocked, network) are caught and surfaced as a toast-style message the caller can
  display — not thrown uncaught.
- `signOut` calls `firebaseSignOut(auth)`.
- When `!isFirebaseConfigured`, `auth` is `null`; the hook returns `user: null`,
  `authLoading: false` immediately, and `signIn`/`signOut` are no-ops. This is what
  keeps local dev (no `.env.local`) working without a login screen.

### `src/hooks/usePortfolioState.ts`

Takes a new parameter: `usePortfolioState(accountEmail: string | null)`.

- All three existing `useEffect`s that build `portfolioDoc`/`portfolioTransactions`
  refs now depend on `accountEmail` and call `getPortfolioDoc(accountEmail)` /
  `getPortfolioTransactionsCollection(accountEmail)` — re-subscribing whenever the email changes
  (sign-in, sign-out, or switching Google accounts).
- When `accountEmail` is `null` (signed out, or Firebase not configured), the hook does not
  subscribe to Firestore at all and falls back to local in-memory `seedState()`,
  matching today's not-configured behavior.
- First-time bootstrap (doc doesn't exist for this email) writes `emptyState()`
  instead of `seedState()`.
- `remoteStateFingerprint` / `remoteTransactions` refs must reset when the email
  changes, so stale data from a previous account doesn't leak into a fresh
  subscription during the brief window before the new snapshot arrives.

### `src/data/seed.ts`

Add `emptyState(fxRate = 36.5): PortfolioState` alongside the existing
`seedState()`: same shape, zeroed/empty values (`holdings: []`, `cash: []`,
`closed: []`, `txs: []`, `prices: {}`, `realized: 0`, `divClosed: 0`,
`investedAll: 0`, default `tab`/`filter`/`form`/`fx`). `seedState()` is unchanged
and stays in use for the no-Firebase local-dev path.

### `App.tsx`

- Calls `useAuth()`. Render logic:
  - `isFirebaseConfigured && authLoading` → loading screen (reuse the existing
    "กำลังโหลดข้อมูลพอร์ต…" pattern).
  - `isFirebaseConfigured && !user` → new sign-in screen (see below), nothing else
    rendered.
  - Otherwise (signed in, or Firebase not configured) → existing app shell, with
    `usePortfolioState(user?.email ?? null)`.

### Sign-in screen (new, e.g. `src/screens/SignInScreen.tsx`)

Simple branded screen reusing the app's visual language (teal gradient, Mitr
headings): logo/title, one button "เข้าสู่ระบบด้วย Google" calling `signIn()`, and
inline error text if `signIn` rejects (e.g. popup blocked).

### `Header.tsx`

When signed in, add a small element on the right side: Google account photo (or
initial) + email, and a "ออกจากระบบ" (sign out) button calling `signOut()`. Hidden
entirely when `!isFirebaseConfigured` or not signed in.

## Security rules

New `firestore.rules`:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /portfolios/{email} {
      allow read, write: if request.auth != null
        && request.auth.token.email == email;

      match /transactions/{txId} {
        allow read, write: if request.auth != null
          && request.auth.token.email == email;
      }
      match /imports/{importId} {
        allow read, write: if request.auth != null
          && request.auth.token.email == email;
      }
    }
  }
}
```

`firebase.json` gains a `"firestore": { "rules": "firestore.rules" }` block so
`firebase deploy` (or `firebase deploy --only firestore:rules`) pushes these.
This closes the currently-open read/write access — required for per-account
isolation to be real rather than cosmetic.

## Firebase project setup (manual, one-time)

Not automatable from this repo — needs to be done in the Firebase console before
this ships:
1. Authentication → Sign-in method → enable Google provider.
2. Authentication → Settings → Authorized domains: confirm `money-e3a51.web.app`
   (and `localhost` for dev) are present (Firebase adds these by default for a
   Firebase Hosting project, but worth confirming).

## Error handling

- `signInWithPopup` rejection (user closes popup, popup blocked, network error):
  caught in `useAuth`, surfaced as inline text on the sign-in screen. Does not
  crash the app or leave it in a loading state.
- Firestore permission-denied (e.g. rules misconfigured, or a stale session):
  the existing `onSnapshot` error callbacks in `usePortfolioState` already set
  `persistenceError`; this continues to work unchanged since it's keyed off the
  same subscriptions, just now scoped per account email.
- Switching Google accounts mid-session (rare, but possible via `signIn` again
  while already signed in) re-runs the bootstrap logic for the new email exactly
  like a fresh sign-in.

## Migration / cleanup steps (ordered)

1. Enable Google provider + confirm authorized domains (console, manual).
2. Implement and deploy code changes (this spec) + `firestore.rules`.
3. Verify: sign in with a real Google account, confirm an empty portfolio is
   created at `portfolios/{email}`, confirm a `curl` without credentials against
   `portfolios/{email}` now returns a permission error.
4. Delete the legacy shared data: `firebase firestore:delete --recursive
   portfolios/default --force` (run with explicit confirmation — destructive,
   irreversible, removes the 255 previously-imported transactions).

## Testing plan

No test suite exists in this repo (per `CLAUDE.md`). Verification is manual:
- Local dev without `.env.local`: app loads with seed data, no sign-in screen,
  behaves exactly as before.
- Local dev with `.env.local` configured: sign-in screen appears; signing in
  creates an empty portfolio for that account; adding a transaction persists to
  `portfolios/{email}/transactions` and survives a refresh; signing out returns to
  the sign-in screen; signing in with a second Google account sees a separate,
  empty portfolio.
- Production: same checks against the deployed site; confirm unauthenticated
  REST access to `portfolios/{email}` is rejected after rules deploy.
