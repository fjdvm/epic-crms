import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * React hooks only run in client components. A server component that calls one (directly or through a helper it
 * renders on the server) crashes the page in production, and jsdom tests never notice because they render everything
 * as client code. This walks the imports from every server route file, stops at each `"use client"` boundary, and
 * fails on any hook call reached before one.
 */
const ROOT = resolve(__dirname, "..");
const HOOK_CALL = /\buse(State|Effect|Context|Ref|Memo|Callback|Reducer|LayoutEffect|Transition|Optimistic|ActionState|Claim|Hold|Notes|ComposerMode|Router|SearchParams|Pathname)\(/;
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+["']([^"']+)["']/gm;

const isClient = (source: string) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(source);

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return candidate;
  }

  return null;
}

function serverEntries(): string[] {
  return execSync("git ls-files 'app/**/page.tsx' 'app/**/layout.tsx' 'app/**/template.tsx' 'app/page.tsx' 'app/layout.tsx'", { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((f) => join(ROOT, f));
}

/** Every hook call a server render reaches, as "file:line (imported from …)". */
function serverHookCalls(): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  const queue = serverEntries().map((file) => ({ file, via: "route" }));

  while (queue.length) {
    const { file, via } = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    if (isClient(source)) continue;

    source.split("\n").forEach((line, i) => {
      if (HOOK_CALL.test(line) && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"))
        found.push(`${file.slice(ROOT.length + 1)}:${i + 1} (from ${via})`);
    });
    for (const match of source.matchAll(IMPORT)) {
      const next = resolveImport(file, match[1]);
      if (next && /\.tsx$/.test(next)) queue.push({ file: next, via: file.slice(ROOT.length + 1) });
    }
  }

  return found;
}

describe("server components", () => {
  it("never call a React hook on the server (it crashes the page in production)", () => {
    expect(serverHookCalls()).toEqual([]);
  });
});
