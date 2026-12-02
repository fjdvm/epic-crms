#!/usr/bin/env bash
# Headless OWASP ZAP scan via Docker, readable in the terminal (and by Claude).
#
# Usage:
#   scripts/security/zap-scan.sh baseline <url>   # passive: crawl + read responses, no attacks (safe on prod)
#   scripts/security/zap-scan.sh full <url>       # active attacks: localhost only unless ALLOW_ACTIVE=1
#   scripts/security/zap-scan.sh api <openapi-url-or-file>  # active scan of an OpenAPI spec
#
# Env:
#   ZAP_COOKIE="name=value; other=value"  scan as a signed-in user (sent as a Cookie header)
#   ZAP_MINUTES=2                          spider time in minutes (default 2)
#   ALLOW_ACTIVE=1                         allow full/api scans against non-local hosts
#
# Output: .zap-reports/<timestamp>-<mode>/report.{md,json,html}, plus a summary printed here.
# Docs and rules (read before scanning): docs/security-scanning.md
set -euo pipefail

IMAGE="ghcr.io/zaproxy/zaproxy:stable"
mode="${1:-}"; target="${2:-}"
if [[ -z "$mode" || -z "$target" ]]; then
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 64
fi

case "$mode" in
  baseline) script="zap-baseline.py" ;;
  full)     script="zap-full-scan.py" ;;
  api)      script="zap-api-scan.py" ;;
  *) echo "Unknown mode '$mode' (baseline | full | api)" >&2; exit 64 ;;
esac

is_local=0
[[ "$target" =~ ^https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|/|$) ]] && is_local=1
if [[ "$mode" != baseline && $is_local -eq 0 && "${ALLOW_ACTIVE:-}" != 1 ]]; then
  echo "Refusing an active '$mode' scan of a non-local target: it submits forms and can create real data." >&2
  echo "Use 'baseline' for live sites, or set ALLOW_ACTIVE=1 if you own the target and accept that." >&2
  exit 65
fi

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/.zap-reports/$(date +%Y%m%d-%H%M%S)-$mode"
mkdir -p "$out"; chmod 777 "$out"   # the container runs as user 'zap'

args=(-t "$target" -r report.html -J report.json -w report.md -m "${ZAP_MINUTES:-2}" -I)
[[ "$mode" == api ]] && args=(-t "$target" -f openapi -r report.html -J report.json -w report.md -I)

docker_args=(--rm -v "$out":/zap/wrk:rw)
[[ $is_local -eq 1 ]] && docker_args+=(--network host)   # reach `next dev` on the host
if [[ -n "${ZAP_COOKIE:-}" ]]; then
  docker_args+=(-e ZAP_AUTH_HEADER=Cookie -e "ZAP_AUTH_HEADER_VALUE=$ZAP_COOKIE")
fi

echo "ZAP $mode scan of $target -> $out"
set +e
docker run "${docker_args[@]}" "$IMAGE" "$script" "${args[@]}" > "$out/zap.log" 2>&1
code=$?
set -e
# zap-*.py exit codes: 0 clean, 1 FAIL rules hit, 2 WARN only, 3 other error.
if [[ $code -eq 3 || ! -f "$out/report.json" ]]; then
  echo "ZAP failed (exit $code). Last log lines:" >&2; tail -20 "$out/zap.log" >&2; exit 1
fi

node -e '
const r = require(process.argv[1]);
const order = { "High": 0, "Medium": 1, "Low": 2, "Informational": 3 };
const alerts = r.site.flatMap(s => s.alerts.map(a => ({ ...a, site: s["@name"] })));
const risk = a => a.riskdesc.split(" ")[0];
alerts.sort((a, b) => order[risk(a)] - order[risk(b)]);
const counts = {};
for (const a of alerts) counts[risk(a)] = (counts[risk(a)] || 0) + 1;
console.log("\nFindings:", Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ") || "none");
for (const a of alerts) {
  const urls = [...new Set(a.instances.map(i => i.uri))];
  console.log(`- [${risk(a)}] ${a.name} (plugin ${a.pluginid}, ${urls.length} URL${urls.length === 1 ? "" : "s"}) e.g. ${urls[0] ?? "-"}`);
}
' "$out/report.json"
echo -e "\nFull report: $out/report.md (HTML: $out/report.html)"
