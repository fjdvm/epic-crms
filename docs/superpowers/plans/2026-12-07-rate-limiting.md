# Rate limiting (ecommerce + creoms) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Burst limits on every API route and server action, per-user AI limits, and a rate-limit banner in both apps.

**Architecture:** A fixed-window Postgres counter (`api_rate_limits`, one atomic upsert) per app. Each `proxy.ts` uses it for the burst tier, keyed by session cookie and by IP. AI features take an injected gate before the real model call. A client banner listens for a `rate-limited` window event, emitted by a wrapped `fetch` on any 429 and by the chat UIs.

**Tech Stack:** Next.js 16 (proxy.ts, Node runtime), Postgres (Drizzle in ecommerce, `postgres` in creoms), Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-12-07-rate-limiting-design.md` (same in both apps). Neither app is a git repo, so there are no commit steps.

## Global Constraints
- Burst: 60 req/min per session cookie, 300 req/min per IP. IP = last `x-forwarded-for` hop.
- AI: ecommerce assistant 5 model calls/min per customer, daily 30 messages kept. creoms Advisor 5/min plus 40/day kept. creoms shared AI bucket 10/min and 150/day per staff. Daily windows start at Manila midnight.
- 429 body `{ error: "rate_limited", scope, retryAfter }` plus a `Retry-After` header.
- Fail open: a limiter DB error logs and allows the request.
- Never limited: `/api/webhooks/*`, `/api/cron/*`, `/api/internal/*`, `/api/health`, `/api/ready`, `/api/auth/*`, `/api/portal/*`, and creoms' existing matcher exclusions.
- ecommerce assistant/handoff keep HTTP 200 with today's fallback paths and add a `rateLimit` field. Auto-fired creoms AI features fall back to "unavailable" quietly.
- Banner copy: burst "You're going a bit fast. Try again in {n}s." · ai_minute "Too many questions at once. Wait {n}s." · ai_daily "You've used today's questions. They reset at midnight (Manila)." · ai_unavailable "The assistant is busy right now. You can still send your question to our team."

## Review Focus
1. Limiter DB down: requests are still served (limiter test "fails open").
2. Webhook/cron/internal/health traffic never gets a 429 (proxy target tests).
3. Two staff on one IP each get their own 60/min (proxy key test).
4. A plain 429 with no JSON body (server action) still shows the burst banner (banner notice-from-response test).
5. Manila midnight rollover for the 150/day bucket (ai-gate test at 15:59Z vs 16:00Z).

---

### Task 1: ecommerce limiter core
**Files:** Create `lib/rate-limit/limiter.ts`, migration `drizzle/0073_api_rate_limits.sql` (+ journal entry), schema `apiRateLimits` in `lib/db/schema.ts`; Modify `app/api/cron/assistant-chat-retention/route.ts` (also prune). Test `__tests__/rate-limit-limiter.test.ts`.
**Produces:** `type Window = { start: Date; end: Date }`, `minuteWindow(now: Date): Window`, `type HitResult = { allowed: boolean; count: number; retryAfterSec: number }`, `type Limiter = { hit(key: string, limit: number, window: Window, now?: Date): Promise<HitResult>; prune(before: Date): Promise<number> }`, `createLimiter(db): Limiter`, `getLimiter(): Limiter`.
- [ ] Tests: 3 hits with limit 2 → allowed, allowed, blocked with retryAfterSec ≥ 1; the next minute window allows again; a DB that throws → `{ allowed: true }`; prune deletes old rows.
- [ ] Implement `insert … on conflict (key, window_start) do update set count = count + 1 returning count`.
- [ ] `npm test -- rate-limit-limiter` passes.

### Task 2: ecommerce proxy burst tier
**Files:** Create `lib/rate-limit/burst.ts`; Modify `proxy.ts` (add `"/api/:path*"` as `matcher[1]`, keep `matcher[0]`), `lib/auth/route-access.ts` (export `sessionCookieValue(cookies)`). Test `__tests__/rate-limit-burst.test.ts`.
**Produces:** `isRateLimitTarget(pathname: string, headers: Headers): boolean`, `clientIp(headers: Headers): string`, `checkBurst(input: { pathname; headers; session?: string }, limiter: Limiter, now?: Date): Promise<Response | null>`, `rateLimitedResponse(scope, retryAfter): Response`.
- [ ] Tests: targets `/api/shop/search` and a page POST with `next-action`; not `/api/webhooks/xendit`, `/api/cron/x`, `/api/internal/stock`, `/api/health`, `/api/auth/session`, or a plain page GET. The 61st hit on one session → 429 with `Retry-After` and scope `burst`; two sessions on one IP → each allowed 60. IP takes the last XFF hop.
- [ ] The proxy branches on `/api/` first (burst only, then `NextResponse.next()`); pages keep the existing access logic, then burst when `next-action` is present.

### Task 3: ecommerce assistant AI tier
**Files:** Modify `lib/assistant/answer.ts`, `lib/assistant/chat-store.ts` (`claimMessage`), `lib/assistant-handoff/handoff.ts`, both assistant routes. Create `lib/assistant/rate-limit.ts`. Test `__tests__/order-assistant-rate-limit.test.ts`.
**Produces:** `type RateLimitNotice = { scope: "burst" | "ai_minute" | "ai_daily" | "ai_unavailable"; retryAfter?: number; resetsAt?: string }` (in `lib/rate-limit/notice.ts`), `AssistantReply.rateLimit?`, `HandoffDraft.rateLimit?`, deps `aiMinute?: () => Promise<HitResult>`, `assistantMinuteLimit = 5`, `ChatStore.claimMessage(customerId, chatId, since, cap, body): Promise<boolean>` (advisory lock, count, insert customer turn).
- [ ] Tests: the cap reply carries `rateLimit.scope "ai_daily"` with `resetsAt` = next Manila midnight; a blocked aiMinute → fallback, reason `ai_minute`, card and ticket button kept, no model call; budget → `ai_unavailable`; a product answer doesn't call aiMinute; handoff with a blocked aiMinute → dropped draft plus rateLimit.

### Task 4: ecommerce banner
**Files:** Create `lib/rate-limit/notice.ts` (`announceRateLimit`, `noticeFromResponse`, `bannerCopy`), `components/shared/rate-limit-banner.tsx`; Modify `app/(site)/layout.tsx`, `components/features/assistant/assistant-chat.tsx`. Test `__tests__/rate-limit-banner.test.tsx`.
- [ ] Tests: `bannerCopy` for all four scopes; `noticeFromResponse` on a JSON 429 and on a plain 429 with only `Retry-After`; the banner renders on the event and hides at zero; a chat reply with `rateLimit` emits it.

### Tasks 5–8: creoms (same shape)
5. `lib/rate-limit/limiter.ts` on its own `postgres` client (CREOMS_WRITER_DATABASE_URL, max 2), plus `docs/db/crms-api-rate-limits.sql`; prune in `api/cron/pending-audits`.
6. `lib/rate-limit/burst.ts` + `proxy.ts`: after the session check, burst on `/api/*` or `next-action`.
7. `lib/rate-limit/ai-gate.ts`: `takeAiCall(staffId, now?) → { allowed: true } | { allowed: false; scope; retryAfter }`, 10/min plus 150/day from Manila midnight. Advisor 5/min (`advisor-min:<id>`) → 429. Deps `aiGate?` in summary, explain, themes (quiet unavailable) and draft (`{ ok: false, reason, rateLimited: { scope, retryAfter } }`).
8. Banner in `components/rate-limit-banner.tsx` using `components/ui/alert.tsx`, mounted in `app/(app)/layout.tsx`; the drawer and draft panel emit it.

### Task 9: Verify
- [ ] `npm test`, `npx tsc --noEmit`, `npm run lint` in both apps.
