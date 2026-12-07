import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// app/globals.css defines --spacing-xs … --spacing-3xl (4px to 64px). Tailwind v4 resolves max-w-xs, max-w-md and the like
// from those first, so a "max-w-3xl" box is 64px wide and its text wraps one word per line. Use explicit sizes instead.
// Breakpoint-prefixed names (sm:, md:) are variants, not widths, and are fine.
const NAMED_MAX_WIDTH = /(?<![\w:-])max-w-(xs|sm|md|lg|xl|2xl|3xl)\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("layout widths", () => {
  it("never uses a named max-width, which the spacing scale shrinks to a few pixels", () => {
    const offenders = ["app", "features", "components"].flatMap(sourceFiles).flatMap((file) =>
      readFileSync(file, "utf8").split("\n").flatMap((line, i) => (NAMED_MAX_WIDTH.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(offenders).toEqual([]);
  });
});
