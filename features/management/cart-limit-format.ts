// Pure helpers, safe for the browser: the form and the server share them.
export const MAX_CART_LIMIT = 99; // the most the storefront accepts (and the column's check)
export type CartLimitResult = { ok: true; limit: number } | { ok: false; reason: string };

export const unitsText = (n: number) => `${n} of each item`;

/** A whole number typed by a person ("10", " 12 ") from 1 to 99; refuses anything else, in plain words. */
export function parseCartLimit(input: unknown): CartLimitResult {
  const text = typeof input === "string" ? input.trim() : typeof input === "number" ? String(input) : "";
  if (!text) return { ok: false, reason: "Enter the cart limit as a whole number." };
  if (!/^\d{1,3}$/.test(text)) return { ok: false, reason: `Enter a whole number from 1 to ${MAX_CART_LIMIT}, such as 10.` };
  const limit = Number(text);
  if (limit < 1 || limit > MAX_CART_LIMIT) return { ok: false, reason: `The cart limit must be from 1 to ${MAX_CART_LIMIT}.` };
  return { ok: true, limit };
}
