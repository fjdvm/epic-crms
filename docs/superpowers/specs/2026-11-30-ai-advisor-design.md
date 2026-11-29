# AI Advisor chat in AI insights

## Context
The owner wants a chat **Advisor** inside AI insights. It opens as a side drawer where you can ask plain questions about the business ("what's my best product right now?", "what should I do next?", "which customers stopped buying?", "why is order #1234 late?") and get advice based on CREOMS's real data. On 2026-11-30 the owner also decided that **Staff use AI insights (Summary included) exactly as Managers do**. That changes the "Roles and permissions" rule, which says Staff get no AI insights.

Decided in conversation:
- **Data depth:** everything, individual customers included. Customer names go to the AI provider. Phone, email and address never do.
- **Approach C:** every question carries a pre-loaded shop snapshot, plus read-only look-up tools for specific customers, orders and products.
- **Staff access:** same as Managers in AI insights and the Advisor. Answers cover the whole shop, limited to the Modules the person holds.

Approaches considered: (A) snapshot only, cheap but can't answer about a named order or customer; (B) tools only, flexible but slow and costly even for simple questions; (C) chosen.

## Goals / non-goals / anti-goals
- **Goal:** a fast, grounded advisor for anyone who opens Overview. It names its numbers and links to the screen where a person acts.
- **Non-goals:** no actions taken by the AI, no customer-facing messages, no Admin AI settings, no saved chat history across visits (v1).
- **Anti-goals:** invented numbers; leaking areas the person doesn't hold; AI changing an order, ticket or payment; polling.

## Part 1: Role rule change (Staff get AI insights)
- `lib/portal/staff.ts`: `canSeeAiInsights` becomes true for anyone who holds the Dashboard (Overview) Module. `shellPages` adds `AI_INSIGHTS_PAGE` for any role. Update the comments.
- `lib/portal/config.ts`: take `FEEDBACK_MODULE` out of `MANAGER_AREAS`, so Feedback inside AI insights opens for Staff too. Check `lib/portal/access.ts` (`managerOnly`), `features/dashboard/attention.ts` and `features/notifications/portal-copies.ts` for Feedback / AI-insights manager checks and align them.
- `app/(app)/dashboard/ai-insights/page.tsx`: allow Staff to dismiss insight cards and answer Helpful / Not helpful (`canDismiss` and `canAnswer` in `features/ai-insights/store.ts`).
- **My call, please check:** publishing or hiding reviews and sending win-back offers still need a Manager, and Staff see "Request approval" there. They reach customers, and the rule lists them as Manager actions. Staff can see Feedback and complaint themes and reply drafts the way Managers do.
- Update AGENTS.md and CLAUDE.md ("Roles and permissions", Portal Modules, Staff "No access" line) with the 2026-11-30 decision, and note that the Figma notes are now out of date for Staff.
- Tests: update `tests/ai-insights-access.test.ts` and `tests/ai-insights-routes.test.ts`, and add a Staff test for the page and the routes.

## Part 2: Advisor drawer (UI)
- **Figma first:** read the AI insights screen note and "Roles & access" (`577:10412`) in file `76nS6Pw2TXA6fWfUvTmzJ1`, plus nodes 4:2 and 4:5 in `eylSWUgpECPu1EjkFHNvUN`. Reuse the drawer, card and token styles from node 836:11278.
- Add an "Ask AI" button in the AI insights page header, next to the export button. It opens `components/ui/sheet.tsx` with `side="right"`, the same pattern as `features/ai-insights/insight-grid.tsx`.
- New `features/ai-insights/advisor/drawer.tsx` (client):
  - Empty state with 4–6 starter questions, such as "Best product right now", "What should I do next?", "Customers who stopped buying", "Stock running low" and "Late orders".
  - Your message shows instantly, followed by a "Thinking…" bubble. The reply streams in.
  - Below each answer: "Based on" chips listing the data it used (Summary 7/30 days, Customer: Juan D., Order #1234), and links rendered only for whitelisted CREOMS paths (`/orders/...`, `/customer-profiles/...`, `/products...`, `/tickets/...`). Every other URL shows as plain text.
  - A "New chat" button and the remaining daily questions ("38 left today"). The fixed drawer scrolls inside.
  - The conversation lives in component state for the visit, with the unsent draft in sessionStorage wrapped in try/catch. Nothing is stored across visits.
- Plain error messages when the AI is unavailable ("The AI couldn't answer just now. Try again."), the cap is reached, or access is refused. No polling. Read-only, so the optimistic rule doesn't apply beyond showing the message at once.

## Part 3: Advisor server
- **Route:** `app/api/dashboard/ai-insights/advisor/route.ts`, POST, with header `x-creoms-ai-insight: 1` like the sibling route.
  - Runs `requireModule(DASHBOARD_MODULE)` and `heldModules(AI_INSIGHTS_MODULES + CUSTOMER_PROFILES etc.)`.
  - Takes `{ messages: {role, text}[] }`, keeping at most the last 12 turns and 2000 characters per message.
  - Returns a text stream.
- **Model:** new `lib/ai/advisor.ts` with `advisorStream()` on `streamText` from `ai` v7, using `configuredStructuredModels()` (Groq, then Gemini).
  - Tools via `tool()` with zod inputs. `stopWhen: stepCountIs(5)`, `maxOutputTokens: 900`, 45 s timeout, `temperature: 0.2`, `maxRetries: 0`.
  - Fall back to Gemini only if Groq fails before the first text arrives.
  - Prompts and errors are never logged (same as `lib/ai/structured.ts`).
  - Read `node_modules/ai/docs` (03-ai-sdk-core streaming and tools) before writing it.
- **System prompt** (inline `SYSTEM` constant, in the style of `features/ai-insights/run.ts`):
  - You are the shop's advisor. Quote only numbers that appear in the snapshot or in tool results. Say when data is missing.
  - Give 1–3 next actions, each with the link from the data. Never claim you did anything. Never promise refunds, discounts or replacements.
  - Answer in the user's language (English/Filipino).
  - The prompt tells it the person's role. For Staff, suggest "request approval" instead of Manager-only actions.
- **Snapshot** (`features/ai-insights/advisor/snapshot.ts`):
  - Built from `loadLatestRun(crms, 7)` and `(crms, 30)` (stats, insights, AI summary, product ranking) plus `loadNowFacts` (stock, expiring, SLA).
  - Filtered with `visibleInsights` / `visibleStats` by held Modules. Cached for the request.
- **Read-only tools** (`features/ai-insights/advisor/tools.ts`). Each checks a held Module and returns compact JSON with a `link`:

  | Tool | Module | Built on |
  | --- | --- | --- |
  | `productDetail(name)` | Products & Stocks | `productFactsIn`, `stockFactsAt` |
  | `findCustomers(query)`, `customerHistory(id)` | Customer Profiles | `features/customer-profiles/customers.ts` |
  | `lapsedCustomers(days)` | Customer Profiles | `customersByStageAt` in `features/dashboard/customers.ts` |
  | `orderDetail(orderNumber)` | Orders / Payments / Fulfilment / Returns (`ORDER_DETAIL_MODULES`) | order queries |
  | `periodFigures(days)` | per held Module | `loadDashboardFigures`, `bestSellersIn` |
  | `ticketTrends()` | Tickets | `slaFactsAt` |

  - Customer output gives the name, order count, spend, last order date and stage. Phone, email and address are never included. Free text such as notes and messages goes through `maskText` from `features/tickets/ai-text.ts` and is capped.
- **Cap:** 40 questions per person per Manila day, fixed in code (`ADVISOR_DAILY_CAP`), counted from the log table. The route refuses with 429 and a plain message once it's reached.
- **Log:** new table `crms.ai_advisor_messages` (`docs/db/crms-ai-advisor.sql`) with id, staff_id, staff_name, question, tools called with their arguments, answer, model, created_at and operation id.
  - Also record `ai_advisor.asked` through `recordAudit` / `staffAuditActor` (`lib/audit-trail.ts`).
  - Apply the migration to Neon (pre-approved) and verify it.

## Verification
- Unit tests (`tests/ai-advisor-*.test.ts`), with the model mocked:
  - the cap and its 429 message
  - Module gating per tool: Staff without Customer Profiles get no customer tool
  - no phone or email in tool output
  - link whitelist rendering
  - streaming route refusal without the header or Module
  - a Staff and Manager access matrix
  - the drawer's instant message and "Thinking…" state, plus the error rollback text
- Run `npx next typegen`, `npx tsc --noEmit` and `npm test`. `tests/no-polling.test.ts` must stay green.
- Manual: `npm run dev`. Sign in as Staff and as a Manager, open `/dashboard/ai-insights`, open Ask AI, try the starter questions and "why is order #X late?", and confirm the links, chips and cap counter work. Then check that the log rows exist in Neon.
- Then a PR per AGENTS.md (branch from origin/main, squash auto-merge), plus a separate live-production verification ticket.
