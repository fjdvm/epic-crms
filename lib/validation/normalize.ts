// Pure helpers, safe for the browser: forms and the server share them.

/**
 * Characters a plain-text field never takes: angle brackets, control characters and every invisible or formatting
 * character (`\p{C}`, plus the blank fillers Unicode does not class as such), so a reason cannot hide text or flip its
 * direction. The zero-width joiner stays allowed, because emoji sequences use it.
 */
const REFUSED = /[<>\p{C}\u034f\u17b4\u17b5\u3164\uffa0]/u;
const ZWJ = /\u200d/g;

/** Text as a person meant it: one Unicode form (NFC), no stray spaces at either end, Windows line breaks made plain. */
export function cleanText(raw: string): string {
  return raw.normalize("NFC").replace(/\r\n?/g, "\n").trim();
}

/** True when the text has a character a plain-text field refuses. Newlines and tabs are allowed only when `multiline`. */
export function hasRefusedCharacter(text: string, multiline = false): boolean {
  const visible = text.replace(ZWJ, "");
  return REFUSED.test(multiline ? visible.replace(/[\n\t]/g, "") : visible);
}

/** A Philippine mobile number as 09XXXXXXXXX ("+63 917 123 4567", "0917-123-4567"), or null when it is not one. */
export function phMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("63") ? `0${digits.slice(2)}` : digits;
  return /^09\d{9}$/.test(local) ? local : null;
}

/** An email address as CREOMS stores and compares it: trimmed and lower-cased. */
export function normalEmail(raw: string): string {
  return raw.normalize("NFC").trim().toLowerCase();
}

/**
 * A peso amount typed by a person ("₱1,234.50", "1234.5", "150") as whole centavos, or null when it is not a
 * nonnegative amount with at most two decimals. Commas must group thousands properly when used.
 */
export function pesosToCentavos(raw: string): number | null {
  const text = raw.trim().replace(/^₱\s*/, "");
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace(/,/g, "").split(".");
  const centavos = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(centavos) ? centavos : null;
}

/** A calendar day written YYYY-MM-DD that really exists (no 30 February), or null. */
export function isoDay(raw: string): string | null {
  const text = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
}

/**
 * A free-form message (a reply, a note) made safe to keep and send without refusing it: cleaned like `cleanText`,
 * with control characters other than newlines and tabs, and direction overrides that could disguise the text, removed.
 * Angle brackets stay, because people write "<3" and "->"; nothing renders messages as HTML.
 */
export function cleanMessage(raw: string): string {
  return cleanText(raw).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "").trim();
}
