import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Dropdowns and filters are shadcn (Select, Combobox, Toggle, ToggleGroup), and a required field's red
// asterisk comes from `<Label required>` or `requiredMark`, so every screen looks the same.
const root = path.resolve(import.meta.dirname, "..");
const roots = ["app", "components", "features"];

function sources(dir: string): string[] {
  let names: string[];
  try { names = readdirSync(dir); } catch { return []; }
  return names.flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === "node_modules" ? [] : sources(file);
    return /\.tsx$/.test(name) ? [file] : [];
  });
}

const files = roots
  .flatMap((r) => sources(path.join(root, r)))
  .map((file) => path.relative(root, file).split(path.sep).join("/"))
  .filter((file) => !file.startsWith("components/ui/"));
const hits = (pattern: RegExp) => files.filter((file) => pattern.test(readFileSync(path.join(root, file), "utf8")));

describe("shadcn dropdowns and filters", () => {
  it("has no native <select>: use Select, or Combobox for a long or searchable list", () => {
    expect(hits(/<select\b/)).toEqual([]);
  });

  it("has no hand-built listbox popup: use Combobox", () => {
    expect(hits(/role="listbox"/)).toEqual([]);
  });
});

describe("required fields", () => {
  it("draws the red asterisk with <Label required> or requiredMark, never a typed-in star", () => {
    expect(hits(/>\s*\*\s*<\/span>/)).toEqual([]);
  });
});
