# Security scanning with OWASP ZAP

How to scan the **Storefront**, **CREOMS** and the **Portal** for web vulnerabilities from the terminal.
The tool is `scripts/security/zap-scan.sh` in the CREOMS repo. It runs ZAP's headless scan in Docker and writes a report that an agent can read.

## Rules for agents

1. **Run a scan only when the user asks for one.** Each scan sends real traffic to the target. Don't start one on your own, for example "to check" a fix. Ask first.
2. **Production gets only `baseline`.** It's passive: it crawls pages and reads the responses, and sends no attacks.
3. **`full` and `api` run only against a local dev server** (`localhost`). They submit forms with attack payloads. Against production they would create junk Orders, Tickets, customers and audit-log entries, and they could reach the Xendit and Lalamove sandboxes through the storefront. The script refuses non-local targets unless `ALLOW_ACTIVE=1` is set. Never set it without the user's explicit permission for that exact target.
4. **Scan only these three apps.** Never point ZAP at Xendit, Lalamove, Neon, Azure or any other third-party host.
5. **Don't commit reports.** `.zap-reports/` is gitignored. Reports can hold URLs, cookies and form data.

## Prerequisites

- Docker running (`docker info`).
- Image: `docker pull ghcr.io/zaproxy/zaproxy:stable`. It's about 1.5 GB and is already pulled on the owner's machine.
- Run the script from the CREOMS repo root. For the Portal or the Storefront, run it from the CREOMS repo too: only the URL changes.

## The three apps

| App | Repo (sibling of `creoms/`) | Production URL | Local dev |
|---|---|---|---|
| Storefront | `brenraphaels-ecommerce` | `https://shop.buildwrite.me` | `npm run dev` → `http://localhost:3000` |
| CREOMS | `creoms` | `https://creoms.buildwrite.me` | `npm run dev` → `http://localhost:3000` |
| Portal | `brenraphaels-authentication` (check: it should be the app behind `portal.buildwrite.me`) | `https://portal.buildwrite.me` | `npm run dev` → `http://localhost:3000` |

All three default to port 3000. To run more than one at a time, start the others with `npm run dev -- -p 3001` (and so on) and scan that port.

## Commands

```bash
# Passive scan of a live site (the only kind allowed on production)
scripts/security/zap-scan.sh baseline https://shop.buildwrite.me
scripts/security/zap-scan.sh baseline https://creoms.buildwrite.me
scripts/security/zap-scan.sh baseline https://portal.buildwrite.me

# Active attack scan of a local dev server (start the app first)
scripts/security/zap-scan.sh full http://localhost:3000

# Active scan of an OpenAPI spec, local only
scripts/security/zap-scan.sh api http://localhost:3000/openapi.json
```

Options (environment variables):

| Variable | Effect |
|---|---|
| `ZAP_MINUTES=1` | Spider time in minutes (default 2). A baseline takes about 1–3 minutes in total. |
| `ZAP_COOKIE="name=value; other=value"` | Scan as a signed-in user. The value is sent as a `Cookie` header on every request. |
| `ALLOW_ACTIVE=1` | Allow `full` or `api` against a non-local host. Only with the user's explicit permission (rule 3). |

### Scanning signed-in pages

CREOMS and the Portal are almost entirely behind a login. Without a cookie, ZAP sees only the sign-in page and its headers. That is still a useful check, but most of the app goes unscanned.

To scan signed-in pages:
1. Ask the user to sign in on the target in a browser, ideally with a test account on local dev.
2. Have them copy the session cookie (DevTools → Application → Cookies).
3. Pass it with `ZAP_COOKIE="..."`. Never write the cookie to a file, a commit or a doc.

Use a Staff test account to check what Staff can reach, and a Manager account for the Management pages.
An active scan signed in as a Manager can approve or decline things, so run it only against local dev with a disposable database (for example a throwaway Neon branch).

## Output

Each run writes `.zap-reports/<YYYYMMDD-HHMMSS>-<mode>/` containing:

- `report.md`: the full findings. **Read this one.**
- `report.json`: machine-readable; the script prints its summary from this file.
- `report.html`: for a person to open in a browser.
- `zap.log`: ZAP's own output; check it if the run failed.

The terminal shows a summary sorted High → Medium → Low → Informational. Each line names the finding, its ZAP plugin id, how many URLs it affected, and one example URL.

Exit codes: `0` means the scan finished, whatever it found. `1` means ZAP failed, and the script prints the end of `zap.log`. `64` means wrong usage. `65` means the script refused an active scan of a non-local target.

## Triaging findings

- **Fix each finding in the repo of the app that has it.** Storefront findings go to `brenraphaels-ecommerce`, Portal findings to the Portal repo, and CREOMS findings here. Follow that repo's own AGENTS.md, ticket and PR rules.
- **Missing security headers** (CSP, X-Frame-Options or `frame-ancestors`, Strict-Transport-Security, X-Content-Type-Options, Permissions-Policy, Cross-Origin-*): fix them in a `headers()` block in the app's `next.config`. Add `poweredByHeader: false` to remove `X-Powered-By`. Test the CSP on local dev before shipping: a strict CSP can break Next.js inline scripts, maps (Leaflet tiles), Xendit redirects and image hosts (R2).
- **"Absence of Anti-CSRF Tokens":** often a false positive for Next.js Server Actions, which check the `Origin` header. Confirm the form posts through a Server Action or an API route that checks the origin before dismissing it.
- **"Sensitive Information in URL"** with a password in the query string: the form probably has no `method="post"`. If it's submitted before JavaScript loads, it falls back to GET and the password ends up in logs and browser history. Fix it.
- **"User Controllable HTML Element Attribute (Potential XSS)":** check that the reflected value (such as `?next=`) is escaped, and that redirects only go to same-site paths.
- Usually ignore: "Modern Web Application", the cache-control notes, "Storable / Non-Storable Content", "Dangerous JS Functions" in `_next/static` chunks, and "Content-Type Header Missing" on empty `/api` responses.

When reporting to the user, list the High and Medium findings first, mark the ones that are likely false positives, and say which repo each fix belongs in.

## Last known results

- **Storefront, 2026-12-02, baseline (1 min, signed out):** 0 High, 4 Medium, 8 Low, 9 Informational.
  - Medium: no anti-CSRF token on `/forgot-password`, no CSP, no anti-clickjacking header, a missing Sub Resource Integrity attribute.
  - Low: missing security headers, `X-Powered-By: Next.js`.
  - Informational, worth fixing: the `/careers/signup` password was sent in the URL query string.
  - None of these had been fixed when this doc was written.
- **CREOMS and the Portal:** not scanned yet.
