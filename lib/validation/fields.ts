// Pure zod building blocks, safe for the browser: forms and the server share them. Every message is plain words.
import { z } from "zod";

import { cleanText, hasRefusedCharacter, isoDay as toIsoDay, normalEmail, pesosToCentavos, phMobile as toPhMobile } from "./normalize";

const MAX_ID = 2_147_483_647;

/**
 * A record number: a whole number from 1, given as a number or as digits (form fields and route params are text).
 * Outputs the number.
 */
export function id(message = "That record could not be found. Refresh the page and try again.") {
  return z.union([z.number(), z.string().trim().regex(/^\d{1,10}$/, message).transform(Number)], { error: message })
    .pipe(z.number({ error: message }).int(message).min(1, message).max(MAX_ID, message));
}

/** A UUID, lower-cased. */
export function uuid(message = "Refresh the page and try again.") {
  return z.string({ error: message }).trim().toLowerCase()
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, message);
}

/** The id a screen sends so a retried request is applied once. */
export function operationId(message = "Refresh the page and try again.") {
  return z.string({ error: message }).trim().min(1, message).max(200, message);
}

export type PlainTextOptions = {
  /** What the field is, for messages: "reason", "note". */
  label: string;
  max: number;
  min?: number;
  /** Newlines and tabs are allowed. */
  multiline?: boolean;
  /** Overrides every message with one sentence, to keep an existing refusal word for word. */
  message?: string;
  /** Overrides only the message for empty text. */
  emptyMessage?: string;
  /** Overrides only the message for text over `max`. */
  tooLongMessage?: string;
};

/**
 * Text a person typed: NFC-normalised and trimmed, then refused when it is too long or holds angle brackets,
 * control or invisible characters. Empty text is allowed unless `min` is set.
 */
export function plainText({ label, max, min = 0, multiline = false, message, emptyMessage, tooLongMessage }: PlainTextOptions) {
  const empty = emptyMessage ?? message ?? `Enter the ${label}.`;
  const tooLong = tooLongMessage ?? message ?? `Keep the ${label} to ${max.toLocaleString("en-PH")} characters or fewer.`;
  const plain = message ?? `Write the ${label} in plain text, without < or > or hidden characters.`;
  return z.string({ error: message ?? `Enter the ${label} as text.` })
    .transform(cleanText)
    .pipe(z.string()
      .min(min, min <= 1 ? empty : (message ?? `Write at least ${min} characters for the ${label}.`))
      .max(max, tooLong)
      .refine((text) => !hasRefusedCharacter(text, multiline), plain));
}

/** A reason a person must give: plain text, required, one line unless said otherwise. */
export function reason(options: Partial<PlainTextOptions> = {}) {
  return plainText({ label: "reason", max: 500, min: 1, ...options });
}

/** A search box: plain text up to `max`, single line; never refused for an odd character, which is dropped instead. */
export function searchQuery(max = 100) {
  return z.string().catch("").transform((text) => cleanText(text).replace(/[<>\p{Cc}]/gu, "").slice(0, max));
}

/** Whole centavos, from 0. */
export function centavos(message = "Enter an amount in pesos.") {
  return z.number({ error: message }).int(message).min(0, message).max(Number.MAX_SAFE_INTEGER, message);
}

/** Pesos typed by a person ("₱1,234.50") as whole centavos. */
export function pesosInput(message = "Enter a peso amount such as 2500 or 2,500.50.") {
  return z.union([z.string(), z.number()], { error: message })
    .transform((value, ctx) => {
      const amount = pesosToCentavos(String(value));
      if (amount === null) { ctx.addIssue({ code: "custom", message }); return z.NEVER; }
      return amount;
    });
}

/** A Philippine mobile number, normalised to 09XXXXXXXXX. */
export function phMobile(message = "Enter a mobile number such as 0917 123 4567.") {
  return z.string({ error: message }).transform((value, ctx) => {
    const local = toPhMobile(value);
    if (!local) { ctx.addIssue({ code: "custom", message }); return z.NEVER; }
    return local;
  });
}

/** An email address, trimmed and lower-cased. */
export function email(message = "Enter an email address such as name@example.com.") {
  return z.string({ error: message }).transform(normalEmail).pipe(z.email(message).max(254, message));
}

/** A calendar day, YYYY-MM-DD, that exists. */
export function isoDay(message = "Choose a valid date.") {
  return z.string({ error: message }).transform((value, ctx) => {
    const day = toIsoDay(value);
    if (!day) { ctx.addIssue({ code: "custom", message }); return z.NEVER; }
    return day;
  });
}

/** One of a fixed list of values. */
export function oneOf<const T extends readonly [string, ...string[]]>(values: T, message = "Choose one of the options.") {
  return z.enum(values, { error: message });
}
