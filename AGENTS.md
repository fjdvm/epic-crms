<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## UI foundation and CREOMS reference (Figma)

- **UI foundation, always use:** [Bren Raphael's CRM - Orders Prototype, node 836:11278](https://www.figma.com/design/76nS6Pw2TXA6fWfUvTmzJ1/Bren-Raphael-s-CRM---Orders-Prototype?node-id=836-11278&p=f&t=BDZjt3iVMQxKa5U7-0). Build every UI from it: reuse its components, tokens, spacing and layout.
- **CREOMS reference:** [Bren Raphael's CRM - Orders Prototype, node 0:1](https://www.figma.com/design/76nS6Pw2TXA6fWfUvTmzJ1/Bren-Raphael-s-CRM---Orders-Prototype?node-id=0-1&p=f&t=BDZjt3iVMQxKa5U7-0). Consult it for how CREOMS screens and flows should look.

- **Additional references (refer to these for every issue, now and later):**
  - [CRM - Orders Prototype, node 0:1 (alternate link)](https://www.figma.com/design/76nS6Pw2TXA6fWfUvTmzJ1/Bren-Raphael-s-CRM---Orders-Prototype?node-id=0-1&p=f&t=U6jCdaCh8OVliOcC-0)
  - [Bren Raphael's UI/UX Redesign, node 4:2](https://www.figma.com/design/eylSWUgpECPu1EjkFHNvUN/Bren-Raphael-s-%E2%80%94-UI-UX-Redesign?node-id=4-2&p=f&t=RrP0eFROL4GpoPXz-0) (file key `eylSWUgpECPu1EjkFHNvUN`)
  - [Bren Raphael's UI/UX Redesign, node 4:5](https://www.figma.com/design/eylSWUgpECPu1EjkFHNvUN/Bren-Raphael-s-%E2%80%94-UI-UX-Redesign?node-id=4-5&p=f&t=RrP0eFROL4GpoPXz-0)

Fetch them with the Figma MCP tools (`get_design_context`, `get_screenshot`; file keys `76nS6Pw2TXA6fWfUvTmzJ1` and `eylSWUgpECPu1EjkFHNvUN`) before building or changing UI.

## Roles and permissions (rule)

Every feature, screen and ticket must follow these roles. Where a ticket or the code disagrees with this section, this section wins; raise the conflict instead of silently picking one. The roles are also in the Figma CRM prototype (page `0:1`, section "Roles & access", node `577:10412`). On 2026-11-23 the owner decided that CEO, VP, CREOMS Manager and General Manager have the same access and permissions, and removed the CEO's separate final approval over the Approval limit. On 2026-11-29 the owner decided that Admin also has the same CREOMS access and permissions as a Manager, while keeping sole control of the Portal. The Figma "Roles & access" section and the per-screen notes still show the CEO and Admin as read-only and need the same change; until then this section wins.

### Portal Modules (owner's decision, 2026-11-29)

The Portal's CREOMS checkboxes mirror the sidebar: **Overview** (Summary, and AI insights with Feedback for everyone holding it), **Customer Profiles**, **Orders**, **Products & Stocks**, **Payments**, **Fulfilment**, **Returns**, **Customer Support** (Tickets and Conversations; Ticket reports for Manager-level Roles) and **Management** (Approvals and Commerce Settings, Manager-level Roles only). Overview and Customer Support are stored as "Dashboard" and "Tickets". There are no Feedback, Reports or Conversations Modules: Feedback is an area inside Overview for everyone holding it, and the Ticket reports are a Manager-only area inside Customer Support (`AREAS` and `MANAGER_AREAS` in `lib/portal/config.ts`). There is no online Senior/PWD discount and no ID check (owner's decision, 2026-12-04): the shop gives the Senior/PWD discount only to walk-in customers in the store.

The sidebar itself (owner's decision, 2026-11-30) groups the same pages as **Overview** (Summary, AI insights), **Business** (Customers, Orders, Products, Transactions, Delivery, Returns), **Support** (Tickets, Conversations) and **Manage** (Approvals, Settings). Customers (owner's decision, 2026-12-03), Products, Transactions, Delivery and Settings are the sidebar and page-title names for Customer Profiles, Products & Stocks, Payments, Fulfilment and Commerce Settings; the Portal Module names are unchanged. Payments and Fulfilment also took their new names as URLs (owner's decision, 2026-11-30): `/transactions` and `/delivery`, with permanent redirects from `/payments` and `/fulfilment`; the other URLs are unchanged.

### Read the Figma notes on every screen

Every screen in the CRM prototype has a dark note card beside it stating who can open it and what each role may do (for example "Access: Staff · CREOMS Manager · Admin (view) · CEO (view)", where "(view)" means read-only; "CEO (view)" and "Admin (view)" notes are out of date, since the CEO and Admin now act as Managers, and "Staff see 'Request approval' on Manager-only actions"). Frames also carry rule text, such as the approval rules on the Payments, Fulfilment and Returns screens. Before building or changing any screen, read the notes on that screen and on the "Roles & access" section, and follow them. If a note disagrees with this section, raise it instead of silently picking one. The notes are text layers on the canvas, not Figma comments (the comments API returns nothing for them); a `get_metadata` dump of the page can be searched for them.

### Staff / Employee

Handle the shop's daily work and can do anything that is easy to undo. Dashboard shows only their own work for the day.
- **Customer Profiles:** add and edit customers; write notes and tasks.
- **Orders:** confirm Cash on Delivery orders, quote the delivery fee, check the cash-on-delivery flags. Online (Xendit) orders pay first (owner's decision, 2026-11-30): the Customer pays at checkout with the fee, discount and total fixed there, so Staff never confirm them. Orders are placed by Customers on the storefront; Staff never create them (Replacement Orders were retired on 2026-12-06; the old ones stay as history). Cancelling a paid Order refunds it (owner's decision, 2026-11-30), so Staff see "Request approval" with a reason; a Manager cancels it directly or by approving, and the refund is named after that Manager. Rejecting a placed Order or cancelling an unpaid one is a Manager's decision too (owner's decision, 2026-12-04): Staff see "Request approval" with a reason the Customer will be shown, the Order stays as it is until a Manager approves, and the approval cancels it under that Manager's name. One request per Order waits at a time. A Customer's own Cancel follows the Order's phase (owner's decision, 2026-12-06): in **To pay** it cancels the Order at once on the storefront (nothing was paid); in **To ship** it is a cancel request that only a Manager decides, on the Order page or Approvals, while the Managers holding Orders are emailed and the Order waits (no packing or shipping); approving a paid Order refunds it through Xendit under that Manager's name. From **To receive** on, the Customer cannot cancel (a problem after delivery is a Return); a Manager's own cancellation after dispatch is unchanged. Staff see "Customer asked to cancel · a Manager decides".
- **Payments:** Online payment (owner's decision, 2026-11-30): GCash, Maya and bank Orders are paid on Xendit's page straight from checkout ("Pay", no Staff confirmation first) and Xendit's webhook marks them paid and emails the Customer a receipt; Staff do not mark those paid. Manual payment proofs are retired (owner's decision, 2026-11-30, #826): Customers cannot send one, and nobody in CREOMS checks a proof, marks an Order paid by hand or "approves anyway". Without Xendit the storefront offers Cash on Delivery only. **Cash on Delivery is hidden, not retired (owner's decision, 2026-12-06):** the storefront offers only GCash, Maya and bank through Xendit, and CREOMS shows no COD Order, payment, flag, setting or dashboard row anywhere (existing COD Orders included). The code and saved rows stay behind `COD_ENABLED` (off) in `features/orders/payment-methods.ts` here and `lib/orders/cod.ts` on the storefront.
- **Refunds (owner's decision, 2026-11-30):** every refund goes through Xendit once a Manager approves it, and is recorded once in the storefront's `order_refunds` and listed on Transactions: a cancelled paid Order (before or after dispatch) and a refunded Return. GCash and Maya payments are refunded against their Xendit invoice; a bank payment or a Cash on Delivery Return is paid out by Xendit to the account the Customer gives (they are emailed a link when none is saved). Xendit's webhook settles it. A Manager can Check a refund with Xendit, Retry one Xendit refused, or record one sent by hand with proof when Xendit cannot send it. The Return page has no hand refund (owner's decision, 2026-12-02): it offers only Refund through Xendit, and a refund Xendit cannot send is recorded by hand only on Transactions. Refunds are never optimistic.
- **Fulfilment:** pack, dispatch with the Lalamove or Grab link or **Book Lalamove now** (owner's decision, 2026-11-30: the storefront books from the Customer's checkout pin), mark orders delivered, record failed deliveries. The Delivery page lists every delivery and opens each one with a map, the rider and the courier's own status (Lalamove bookings read live on open and on Refresh; manual bookings show what Staff entered). A Lalamove booking that Lalamove reports Completed marks the Order delivered by itself, with Lalamove's proof of delivery (owner's decision, 2026-11-30); for Cash on Delivery, Staff then record the cash collected. When Lalamove finds no rider (the booking Expired, was Rejected, or was Cancelled before pickup) the Order goes back to To ship by itself, and everyone holding Fulfilment gets a bell alert and an email to book again or use a manual courier (owner's decision, 2026-12-06). A cancellation after a failed delivery the Customer caused (Customer not home, Wrong or incomplete address, Refused the item, Recipient unreachable) refunds the items and keeps the delivery fee; any other reason refunds in full (owner's decision, 2026-12-06). **Failed Lalamove deliveries (owner's decision, 2026-12-06):** when Lalamove reports the rider could not deliver after pickup, the storefront records the failed delivery by itself ("Recipient unreachable"); CREOMS opens one unclaimed high-priority Delivery Issue Ticket and alerts Fulfilment holders and every Manager-level person once, by bell and email. The Customer then requests a refund from their order (a cancellation after dispatch a Manager approves, delivery fee kept) or asks for a redelivery: a Manager sends a Xendit pay link for a fresh Lalamove quote after confirming the goods are still good to send (Staff see "Request approval"), Xendit's webhook marks it paid and the team is told, and Staff or a Manager press **Book Lalamove now**; the shop pays any difference from the paid fee. This repeats if it fails again. Emails go out on Lalamove's own events only (rider accepted, picked up, finding a new rider, failed, delivered with Lalamove's proof), never on a timer. Staff mark only a manual booking delivered, with the courier's delivery page link instead of a photo; a Lalamove booking made in the app is marked delivered by Lalamove. Confirming a Delivery Order uses the live Lalamove quote the Customer saw at checkout, locked.
- **Returns:** inspect what came back, record whether it goes back to stock or gets written off, request a refund. Returns are refund-only (owner's decision, 2026-12-06): no replacement (a Customer who wants a new item places a new Order); a Customer asks only after delivery and only on an online-paid (Xendit) Order, with a reason and proof; a Manager approves; the refund goes through Xendit. Cash on Delivery Returns are hidden from Customers for now (switched off on the storefront, not retired). Old Replaced Returns and Replacement Orders stay readable as history. The shop's policy (owner's decision, 2026-11-30, refund-only since 2026-12-06): refund for damaged, defective or spoiled products, subject to verification; the Customer sends photos and a video showing the batch code and expiry date; Staff's QA check records whether both match and whether it is a product fault or courier damage. Damage caused by Lalamove, Grab or J&T Express after a proper handover is not covered: a Manager declines it through **Decide return** with the reason (owner's decision, 2026-12-05: the separate "Courier damage…" button and its automatic Support Ticket are removed). **Lot codes and the IMS write-off (owner's decision, 2026-12-06):** the Customer gives the lot code of each returned item; Staff and Managers may correct it (logged with their name) until the item is written off. The Return page shows whether each code exists in IMS for that product (Found in IMS, Not found in IMS, Different product). A rejected Return changes nothing in IMS. When a Manager's refund starts for goods that do not come back, the storefront opens a Pending Approval Stock Write-Off in IMS for that lot (IMS puts the sold unit back into the lot and holds it, so stock is not counted down twice); damaged goods that came back are written off in IMS at inspection. If IMS refuses, the refund stands and the Return shows why with **Retry write-off** (Manager).
- **Tickets and Conversations:** claim, reply, put tickets on hold, escalate, resolve, write internal notes, use AI assist.
- **AI insights (owner's decision, 2026-11-30):** Staff open AI insights exactly as Managers do: the Summary, the insight cards, Feedback, complaint themes and Copilot (the AI advisor, a floating button on every CREOMS page), limited to the Modules they hold. Manager-only actions stay Manager-only (Staff see "Request approval"). The Figma notes still mark AI insights as Manager-only and need the same change; until then this section wins.
- **No access** to Management (Approvals and Commerce Settings), Reports or the Portal. Staff never hold the Management Module.
- When they try something that needs a Manager, they see "Request approval" instead of the button.

### CREOMS Manager (also General Manager, CEO, VP and Admin)

**General Manager, CEO, VP and Admin** have exactly the same CREOMS access and permissions as a CREOMS Manager (in code they all map to the `manager` shop Role). Tickets can be assigned only to Staff / Employee, CREOMS Manager and General Manager; never to Admin, CEO or VP, even though they act as Managers. Staff only claim for themselves; a Manager assigns anyone.

Everything Staff can do, plus approvals and reports. Dashboard shows the whole team and the approvals waiting for them.
- **Approves** anything involving money, removing stock, overriding an AI warning, or moving someone else's work: refunds, rejecting or cancelling any order (before or after dispatch), a Customer's To ship cancel request (emailed to them, owner's decision, 2026-12-06), approving refunds on returns, holding a bad batch, extending the 24-hour return window. One Manager-level approval is final at any amount; there is no second CEO step. A request left waiting from the old CEO step is finished by any Manager-level person.
- **Tickets:** reassign tickets, move all of an absent teammate's tickets at once, take escalations.
- **Customers and feedback:** merge duplicate customers, send win-back offers, publish or hide reviews. (Complaint themes are open to Staff too since 2026-11-30.)
- **Reports:** view the fulfilment and ticket reports.
- **Overview:** AI insights, with Feedback inside it, as Staff have since 2026-11-30; replying to customers and publishing or hiding reviews stay Manager actions.
- **Management:** Approvals (every request type) and Commerce Settings: free-delivery threshold, Payment window, Service levels, Working hours and Holidays, and Automatic checks. Payment accounts and the method switches are hidden from Commerce Settings (owner's decision, 2026-12-01): online Orders pay on Xendit's page, so nothing a Customer sees reads them; their code and saved rows are kept. Only Manager-level Roles (General Manager, CREOMS Manager, CEO, VP and Admin) open Management, and only while they hold the Management Module; Staff cannot. The Portal is not for Managers (the CEO's Portal access is decided in the Portal repo).

### Admin

Runs the system, and in CREOMS acts as a Manager (owner's decision, 2026-11-29).
- **Portal:** full control of User management and user account requests (every account and role is created by an Admin); full control of Activity logs, System logs and System health. The Portal has no Settings screen: the Automatic checks and Service levels live in Commerce Settings under Management.
- **CREOMS:** exactly a Manager's access and permissions: daily work, approvals (refunds, write-offs), reassigning Tickets, reports and Management. Like the CEO and VP, never assigned a Ticket. Approvals and audit entries carry the Admin's own name. Managers gain no Portal access in return.

### For everyone

AI never acts on its own. Anything sent to a customer, or that changes an order, ticket or payment, needs a person, and every accepted AI suggestion is logged with that person's name.

**One exception, the Order assistant.** It may answer a signed-in Customer about their own Orders and the shop, read-only, and may show a Handoff summary that the Customer approves before it goes to the team. This is the one place AI words reach a Customer without a person reviewing them. Its limits: read-only (it never changes, cancels or refunds anything), own data only (never another Customer's Order), and no promises about refunds, discounts or replacements; those go to a person as a Ticket.

**Second exception, the Proof reader.** The owner authorized OCR that reads a refund proof (Staff upload) by itself, because Staff need the findings ready when they open it. (It also read Customer payment proofs until those were retired on 2026-11-30, #826.) Its limits: it runs in the background after the proof is saved, and nobody's submit waits for it; it only extracts details, compares them with the Order's facts and writes findings; it never approves or rejects a payment or refund, changes an Order or payment status, or sends anything to a Customer; if it fails or times out the proof is kept and shows Needs Review; findings are visible only to Staff and Managers (Admin included); the model gets only the proof image and the minimum comparison facts, no other personal details; one result is stored per saved proof, so retries never run it twice, and a replacement proof gets its own check; Staff must verify the real transfer with the payment provider before marking Refunded; outcomes and the deciding Staff member's name go to the Audit Logs. Matching details are supporting evidence only, not proof of payment or of the image's authenticity.

**Third exception, Auto-reply in Conversations (owner's decision, 2026-12-04, #881).** The AI assistant answers a Customer's latest Ticket Message by itself in these cases:
- at once outside the Working hours, or on a Holiday (both set by a Manager in Commerce Settings, Philippine time; the Philippines' holidays are fetched from Nager.Date, and a Manager adds proclaimed special days or turns a day off);
- during the Working hours, only when a Customer Message has waited 15 minutes with no Staff reply, or at closing time if that comes first (owner's decision, 2026-12-05: the AI no longer answers at once in working hours because nobody is online);
- when Staff or a Manager switch the Ticket's **Auto** on (the sparkle button in the Conversation header and on the Ticket page, optimistic, logged under their name).

Its limits are the Order assistant's, enforced by the storefront, which writes the reply:
- read-only: only the Ticket's own Customer's Orders and the shop facts;
- our code decides every handoff, and the fact check runs before anything is sent;
- no promises about refunds, discounts, replacements or delivery times. A handoff topic, a failed check or a capped day gets a fixed "passed to our team" reply, and the AI then stays quiet on that Ticket until Staff reply;
- it never claims, holds, resolves or changes a Ticket, Order or payment;
- every AI Message is signed "AI assistant", and its first reply on a Ticket says so;
- AI replies never count as a Staff reply for the Service levels;
- each answered Message is recorded once (`ticket_auto_replies` on the storefront, `crms.auto_reply_requests` here), and an audit event `ticket.ai_auto_replied` names the reason.

The 15-minute and 72-hour numbers are fixed in code; it never answers a Message older than 72 hours, or one on a Completed or On hold Ticket. A sweep runs on the storefront's signal when a Customer writes, when Auto is switched on, and from the `auto-reply` schedule as a backstop. Staff activity is written from Staff's own requests, never on a timer.

**AI features have fixed defaults.** Their numbers, caps and lists are fixed in code. There are no Admin AI settings and no kill switch. Admin uses AI features as a Manager does.

## Checks and PR completion

1. Before every push, run `npx next typegen`, `npx tsc --noEmit`, and `npm test`. Push only after all pass.
2. Open or update the ticket's PR. Until the owner enables auto-merge and the `main` ruleset requiring a PR and `ci-gate`, leave it for owner merge and stop. After both settings are verified, enable squash auto-merge with `gh pr merge <PR> --auto --squash` and stop when GitHub accepts it.
3. If waiting for PR checks is unavoidable, use one blocking `gh pr checks <PR> --watch --fail-fast` command. Never loop on status commands.
4. Never wait for production deployment. GitHub's failed-workflow notification emails the owner; Azure retains the previous revision if deployment fails.
5. Track required live-production checks in a separate verification ticket.

## Hosting: Azure, not Vercel

Production runs on Azure (Container Apps) with the database on Neon. Xendit and Lalamove keys (test/sandbox) live only on the storefront's Container App (`ca-ecommerce`); CREOMS reaches Lalamove through the storefront's internal API and never holds those keys. Do not use Vercel tools, the Vercel CLI or `vercel env pull` in this repo. Environment variables and secrets live in the Azure Container App and GitHub Actions secrets. The owner pre-approves database migrations needed to complete requested work, including production migrations, using the available `.env` variables. Apply and verify those migrations without asking for command-by-command approval. Destructive data operations outside the requested migration still need explicit approval. Reading production secrets outside the authorized `.env` files needs the owner's explicit approval for that exact command.

## No polling

No app polls (ADR-0005 in the Portal repo, `docs/adr/0005-no-polling-anywhere.md`). Never repeat a data request on a timer, window focus or tab visibility; use the WebSocket, refetch on (re)connect, or refetch on a user action. A 30–60 second in-memory heartbeat is a keepalive, not polling, and timers that never touch the network (clocks, countdowns) are fine. Idle-tab check: `tests/no-polling.test.ts`, `tests/live-updates.test.tsx` and `tests/orders-live.test.tsx`.

## Instant UI: optimistic updates and instant navigation (rule)

Every screen must feel instant. This builds on `docs/adr/0002-instant-reads-and-writes.md`; where this section is silent, that decision applies.

- **Instant navigation.** A click on a link, tab, tile or period control reacts at once: show the loading skeleton or the cached page immediately, prefetch the likely next page, and never leave a blank or frozen screen while data loads. Keep the page fixed and let inner containers scroll.
- **Optimistic by default.** For a reversible action, update the screen the moment the user confirms and send the change in the background. If the server refuses, roll the screen back and say why in plain words. A Customer Message shows "sending…" until confirmed.
- **Not optimistic:** anything that moves money or has an outside effect, or that a Manager or the CEO decides. That includes approving a refund, write-off, a Customer's cancel request or a cancellation after dispatch, the Customer's own Cancel, a Delivery fee quote, placing an Order, booking Lalamove, and the Customer's Pay now. These wait for the server and show a spinner within 100 ms.
- **Confirm first still applies.** The confirm dialog on a submit comes first; the optimistic update starts after the user confirms.
- **Targets:** react in under 100 ms, confirm in under 500 ms; a flow that misses gets its own follow-up issue.
- **Tests:** cover the rollback and the refusal message for each optimistic action, and the immediate loading state for each new page.

## Desktop layout everywhere (rule)

On 2026-11-25 the owner decided CREOMS always shows the desktop site, on phones too. The root layout (`app/layout.tsx`) sets a fixed 1280 px viewport, so phones lay the page out at desktop width and zoom out to fit; the body keeps `min-w-[1280px]` for browsers that ignore the viewport tag. Design every screen for desktop width. Never set `width=device-width`, never block pinch-zoom, and never add phone-only layouts. Check: `tests/desktop-viewport.test.ts`.

## Security scanning

To scan the Storefront, CREOMS or the Portal for vulnerabilities, use `scripts/security/zap-scan.sh` (OWASP ZAP in Docker) and follow `docs/security-scanning.md`. Scan only when the user asks; production gets only the passive `baseline`.

## Exports (rule)

Every exported or printed document (PDF, image, anything downloaded) starts from the shared template in `lib/export/pdf-template.ts`: the Bren Raphael's Ube Jam & Halaya logo (`public/images/brand/logo-ube-jam-halaya.jpeg`), brand colours, Philippine-time footer and page numbers. Never hand-draw a header or call `window.print()` on page content. Details in `docs/exports.md`.
