# MAIKHAO Foundation — Volunteer App

Runnable skeleton: **Login (100% backend-free) + Complete Profile + App Shell**.
Built to be extended feature-by-feature on top of this structure.

## What's new in this version
- **No backend at all.** Cloud Functions have been removed entirely. Signup
  is verified by a 6-digit OTP that's generated *and emailed* straight from
  the browser using **[EmailJS](https://www.emailjs.com)**'s free tier (200
  emails/month, no server/credit card needed). See "How signup OTP works"
  below.
- **Complete Profile / Create Account step** — shown once, right after a
  user's first successful sign-in (email/password, or Google), before they
  reach the app shell. Collects: username, name, Facebook (optional),
  Instagram (optional), and a newsletter opt-in checkbox.
- **`users/{uid}`** — profile data in Realtime Database.
- **`email-allow/{uid}`** — a separate list containing only the emails of
  users who opted in to receive newsletters, exactly as requested. This is
  what the foundation would export/read (via the Firebase Console, not the
  client app) when actually sending a newsletter.

## What's included
- `login.html` / `js/login.js` — Email/password sign in & sign up (create
  account gated by an EmailJS-sent OTP) and Google popup sign-in, Thai error
  messages
- `reset-password.html` / `js/reset-password.js` — our own branded page for
  setting a new password after clicking Firebase's password-reset link
- `complete-profile.html` / `js/complete-profile.js` — the "create account"
  step; also reachable later as an edit screen from the Profile tab (`?edit=1`)
- `services/auth-service.js` — all Firebase Auth calls (sign up, sign in,
  Google, password reset, logout, auth state)
- `services/otp-service.js` — generates the signup OTP and sends it via
  EmailJS, entirely client-side. **This is the piece that replaces the old
  Cloud Functions backend.**
- `services/profile-service.js` — reads/writes `users/{uid}` and `email-allow/{uid}`
- `index.html` / `js/app.js` — Auth guard → profile-completeness guard → splash
  screen → 4-tab shell with client-side routing (no reload)
- `components/bottom-nav.js` — Reusable bottom nav (Home / Daily Cleanups / Events / Profile)
- `pages/*.js` — Home/Cleanups/Events are still placeholders; Profile now shows real data
- `firebase/firebase-config.js` + `firebase/firebase-init.js` — Firebase
  app/auth/db init, plus the EmailJS config used by `otp-service.js`
- `database.rules.json` — security rules for `users` and `email-allow`
- `firebase.json` — Hosting + Database rules wiring (no Functions section anymore)
- `css/*.css` — Design tokens (ocean/beach glassmorphism palette) + shared styles

`verify-email.html` / `js/verify-email.js` are leftover from an earlier
link-based verification design and aren't linked from anywhere anymore —
safe to delete, or keep around if you want a fallback verification page later.

## Not included yet (by request — build on top of this later)
- Avatar picker / photo upload
- Onboarding walkthrough (5-page swipe)
- Real Home/Cleanups/Events content
- Tutorial/Quiz/Todo/Mission flows, Supabase Storage upload
- Notifications, Contact Us, tips/help system
- Username-uniqueness enforcement (currently not validated server-side —
  add a `usernames/{username}` index + rule if you need hard uniqueness)

---

## How signup OTP works (no backend)

1. User types their email on the "create account" step and taps
   **"ส่งรหัส OTP"**.
2. `services/otp-service.js` generates a random 6-digit code with
   `crypto.getRandomValues`, keeps it in an in-memory variable (email, code,
   expiry, attempt count), and calls `emailjs.send(...)` directly from the
   browser to email it — no server round-trip.
3. User types the code back in; `verifySignupOtp()` checks it against that
   in-memory record (10 min expiry, 5 max attempts, 60s resend cooldown).
4. Only once it matches does `confirmSignupOtp()` in `auth-service.js`
   actually call `createUserWithEmailAndPassword` — so no account is ever
   created for an email nobody proved they own.
5. The phone number typed on that same step is stashed in
   `sessionStorage` (`signupPhone`) since there's no backend left to write
   it into the database on the account's behalf; `profile-service.js`
   picks it up automatically the first time the profile is saved.

**Trade-offs of going fully backend-free** (worth knowing, not blockers for
a small community app):
- The OTP is visible in the browser's Network tab (it's in the EmailJS
  request body) and lives in page memory — fine for "prove you own this
  inbox," not for anything higher-stakes.
- Rate limiting (60s cooldown, 5 attempts) is enforced in the browser only;
  a determined attacker could call the EmailJS API directly and ignore it.
- The OTP resets if the page reloads mid-flow — the user just requests a
  new one.
- "Forgot password" now uses Firebase Auth's **built-in**
  `sendPasswordResetEmail()`, which sends from Firebase's shared
  `@<project>.firebaseapp.com` address rather than your own domain. That's
  the one thing you give up by removing the backend — if it starts landing
  in spam, fixing that for real requires a server again (Admin SDK +
  your own verified sending domain, same idea as the old `functions/index.js`).

## Setup

### 1. Firebase project basics
1. Open `firebase/firebase-config.js` and paste in your real Firebase project config.
2. In Firebase Console → **Authentication → Sign-in method**, enable **Email/Password** and **Google**.
3. Firebase Console → **Authentication → Templates → Password reset** →
   "Customize action URL" → set it to `https://your-domain.com/reset-password.html`
   so the emailed reset link opens our branded page instead of Firebase's default.
4. No Blaze plan / Cloud Functions needed — the free **Spark** plan is enough.

### 2. EmailJS (for the signup OTP)
1. Sign up free at [emailjs.com](https://www.emailjs.com) (200 emails/month, no card).
2. **Email Services** → Add New Service → connect an inbox you own (Gmail,
   Outlook, etc.) → copy its **Service ID**.
3. **Email Templates** → Create New Template. Set the "To Email" field to
   `{{to_email}}`, and put `{{otp_code}}` somewhere in the body, e.g.:
   > รหัส OTP ของคุณคือ: **{{otp_code}}** (หมดอายุใน 10 นาที)

   Copy the **Template ID**.
4. **Account → General** → copy your **Public Key**.
5. Paste all three into `firebase/firebase-config.js` → `emailjsConfig`.

### 3. Deploy
```
firebase deploy --only hosting,database
```

### 4. Serve locally for development
```
npx serve .
```
(Must be served over http/https, not `file://`, for ES modules and Google
popup login to work. Open on a mobile-width browser, 390–430px, or a real
device.)

## How the auth + profile flow works now
1. **Create account** — user requests + confirms the OTP (see above), which
   creates the Firebase Auth account and signs them in immediately with no
   further verification step required (the OTP already proved the email).
2. **Sign in** (existing account) — straightforward email/password check,
   no `emailVerified` gate — there's nothing left to gate on since Firebase
   never issued its own verification link for these accounts.
3. **First real sign-in** (after account creation, or first Google sign-in)
   — `js/app.js` checks `users/{uid}` in Realtime Database. If it's missing
   or `profileComplete` isn't `true`, the user is routed to
   `complete-profile.html` before ever seeing the app shell.
4. Submitting that form writes `users/{uid}` and — only if the newsletter
   checkbox was ticked — also writes `email-allow/{uid}: { email, optInAt }`.
   Unchecking it later (via Profile → "แก้ไขโปรไฟล์") removes that entry.
5. From then on, sign-in goes straight to the app shell.

## Security notes / next hardening steps
- `database.rules.json` restricts `users/{uid}` and `email-allow/{uid}` to
  the owning user only; `email-allow` isn't client-readable at all — read it
  via the Firebase Console when actually sending a newsletter.
- The signup OTP's rate limiting/attempt cap is client-side only (see
  trade-offs above) — if abuse becomes a real problem, that's the signal to
  bring back a minimal backend (even just Firebase App Check on a Cloud
  Function) purely for the OTP endpoint.
- Consider adding RTDB-side username uniqueness before launch if duplicate
  usernames would be a problem.

## Notes
- All Firebase client SDK imports use the official CDN (v10.12.2, modular).
  EmailJS is imported the same way, via the `@emailjs/browser` ESM CDN
  build. No build step, no `npm install`, required for the app itself.
- Everything client-side is ES6 modules — no bundler needed.
- Bottom nav tabs currently just swap placeholder content for Home/Cleanups/Events;
  wire real pages into `pages/*.js` as you build them.
