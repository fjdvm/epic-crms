# Rate limiting for ecommerce + creoms — design

## Context / why
Stop spamming and bots, protect the app servers and Postgres, and cap AI (Groq/Gemini) cost — across every API endpoint in `brenraphaels-ecommerce` and `creoms`. When someone is limited, they see a clear banner instead of a confusing failure.

Today:
- ecommerce Order assistant has a daily cap (30/customer, 1000 model calls/day global, `lib/assistant/policy.ts`) but it returns HTTP 200 with the cap text as the assistant's reply, and the count→insert is not race-safe.
- creoms AI Advisor has a race-safe 40/day/staff cap with 429 (`features/ai-insights/advisor/log.ts` `reserveAsk`) — the pattern to copy.
- creoms ticket summary, drafted reply, unusual-activity explain, complaint-themes: no limits.
- No general per-minute/burst limit anywhere (only ecommerce login in-memory, feedback in Postgres).
- Both apps run as multi-replica containers on Azure Container Apps → limits must live in Postgres, not memory.

## Goals / non-goals / anti-goals
- Goals: burst limit on every `/api` route **and every server action** (57 `"use server"` files); per-user per-minute + daily limits on AI features; consistent 429 + `Retry-After`; banner in both UIs.
- Non-goals: Azure Front Door/WAF rules (possible later); admin-configurable limits (stay fixed in code, as today); token-based metering.
- Anti-goals: limiter outage takes the site down (→ **fail open** on DB errors, log it); webhooks/cron/service-to-service calls getting throttled; staff behind one store IP limiting each other; payments/checkout being blocked for normal shoppers.

## Approach (chosen: A)
- **A. Central Postgres-backed check in each app's `proxy.ts` + AI tier in the AI routes** ← chosen. Covers new routes automatically; costs one small DB upsert per API call.
- B. Per-route `withRateLimit()` wrapper — finer control but ~86 routes + 57 action files to touch, and new routes slip through.
- C. Azure edge (Front Door/WAF) + AI tier — best flood protection, but infra outside the repo, IP-only, no banners. Kept as a later add-on.

## Design

### 1. Limiter core (one module per app, same shape)
- `ecommerce: lib/rate-limit/limiter.ts`, `creoms: lib/rate-limit/limiter.ts`.
- Table `api_rate_limits(key text, window_start timestamptz, count int, primary key (key, window_start))` — ecommerce via Drizzle schema + migration in `drizzle/`; creoms in `crms` schema (same migration style as `crms.ai_advisor_messages`).
- Fixed 1-minute window, one atomic statement: `insert … on conflict (key, window_start) do update set count = api_rate_limits.count + 1 returning count`. No transaction or lock needed.
- `hit(key, limit, windowMs) → { allowed, remaining, retryAfterSec }`. On any DB error: log and allow (fail open).
- Cleanup: delete rows older than 1 day from an existing cron (ecommerce `api/cron/assistant-chat-retention`, creoms `api/cron/pending-audits` or similar).

### 2. General tier in `proxy.ts` (both apps)
- Next 16 `proxy.ts` runs on the Node runtime, so it can query Postgres.
- Applies to: every `/api/*` request, plus any request carrying a `Next-Action` header (server actions).
- Excluded: `/api/webhooks/*`, `/api/cron/*`, `/api/internal/*`, `/api/health`, `/api/ready`, `/api/auth/*` (Neon Auth), `/api/portal/*`, `/api/notifications/{sync,signal}` and `/api/internal/{ims-stock,pos-sales}` in creoms — same list the creoms matcher already skips.
- Keys and limits (my proposed defaults, tune later):
  - Per session cookie (when present): **60 req/min**.
  - Per client IP (always): **300 req/min** — catches cookie-rotating bots while letting a shared store/office IP through.
  - IP read the same way as `lib/customer/auth-rate-limit.ts:19` (last `x-forwarded-for` hop = Azure ingress).
- ecommerce: the current matcher skips `api/`; add `/api/:path*` to the matcher and branch early so the existing auth redirect logic stays unchanged for pages.
- On limit: `429` JSON `{ error: "rate_limited", scope: "burst", retryAfter }` + `Retry-After` header.

- **Server actions blocked by the proxy** (my call): the proxy returns a plain 429 and the caller's action throws (error boundary + banner). At 60/min per session only scripted spam realistically hits this, so we accept the rough edge rather than touching all 57 action files. Revisit if real users report it.

### 3. AI tier (per verified user, inside the route/action)
Principle (my call): **count only real model calls**, checked *after* cache/keyword/product shortcuts, so cheap answers never use up AI allowance. Daily windows reset at **Manila midnight**, using the existing `startOfShopDay` / `manilaMidnight` helpers (daily counts stay as row counts with an advisory lock, like `reserveAsk`; the 1-minute limiter is only for per-minute limits).

- **ecommerce `assistant/messages`:**
  - **5 model calls/min per customer** (key `ai:<userId>`).
  - The daily cap of 30 stays and becomes race-safe with `pg_advisory_xact_lock`.
  - **Keep today's fallback behaviour** (HTTP 200, the message is saved, the order card and ticket button are still shown) and add `rateLimit: { scope: "ai_minute" | "ai_daily" | "ai_unavailable", retryAfter?, resetsAt? }` to the response so the chat shows the banner. A customer can always still reach a human. No 429 or 503 here.
- **ecommerce `assistant/handoff`:**
  - Counts toward the per-minute limit, not toward the daily 30 (same as today).
  - When limited or out of budget, it keeps today's "dropped draft" path so the customer can write their own note to staff.
- **creoms Advisor:** the daily 40 stays. Add **5/min per staff**. It keeps returning 429 as it does today.
- **creoms draft reply** (server action, user-initiated): shared per-staff AI bucket **10/min and 150/day**. It returns a typed `{ rateLimited, scope, retryAfter }` result, and the UI shows the banner.
- **creoms ticket summary, unusual-activity explain, complaint-themes** (fired automatically when a page loads): they use the same bucket, but only when the model is actually called (not when a saved copy exists). When limited, they **quietly show their existing "unavailable" state** with no 429 and no banner, so nobody sees a warning about questions they never asked.

### 4. Banner
- One client component per app, `RateLimitBanner`, mounted in the root layout (ecommerce `app/(site)/layout.tsx`; creoms `app/(app)/layout.tsx`).
- It listens for a `rate-limited` window event. Emitters:
  - a single wrapped `window.fetch` installed by the banner component, catching any 429 (this also catches server-action requests, which use fetch);
  - the ecommerce chat when a 200 response includes `rateLimit`, the Advisor on a 429, and the creoms draft UI when the action returns `rateLimited`.
- Look: a full-width strip under the header, using creoms `components/ui/alert.tsx`; ecommerce gets a small matching component (there's no Alert there yet).
  ```
  ┌──────────────────────────────────────────────────────────┐
  │ ⚠ You're going a bit fast. Try again in 42s.          ✕ │
  └──────────────────────────────────────────────────────────┘
  ```
  - Copy changes by `scope`: burst → "going a bit fast"; ai_minute → "Too many questions at once — wait 42s"; ai_daily → "You've used today's questions. Resets at midnight (Manila)"; ai_unavailable → "The assistant is busy right now. You can still send your question to our team."
  - Live countdown, auto-hides at zero (daily stays until dismissed).
- In chat: `assistant-chat.tsx` (ecommerce) and the Advisor `drawer.tsx` (creoms) also disable the input during the countdown instead of showing `failureReply()`.

## Left to the builder
- Exact file layout, Drizzle migration naming, test style (follow each app's existing tests around `rate-limit.ts` / advisor `log.ts`).
- Whether to share code between apps (they have no shared package; copying the ~60-line limiter is fine).

## Verification
- Unit tests: limiter (window rollover, fail-open), proxy exclusion list, the race-safe daily cap (parallel calls never exceed the cap).
- Run each app locally (`npm run dev`), then:
  - fire 70 quick `curl`s at e.g. `/api/shop/search` → expect 429 with `Retry-After` after 60;
  - send 6 model-answered assistant messages in a minute → banner, countdown, ticket button still shown;
  - open more than 10 uncached tickets in creoms within a minute → summaries quietly show "unavailable", no banner;
  - check webhooks/cron still return normally under load.
- `npm run lint && npm run typecheck && npm test` in both apps.

