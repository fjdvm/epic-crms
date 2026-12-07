import { z } from "zod";

/**
 * Why a request was refused, in plain words. `reason` is what the screen shows (or rolls back with); `fieldErrors`
 * names the message for each field a form should show beside it. Every action already returns `{ ok: false, reason }`,
 * so this only adds the optional field messages.
 */
export type Refusal = { ok: false; reason: string; fieldErrors?: Record<string, string> };

/** An action's outcome: its success payload, or a refusal. */
export type Result<T extends object = object> = ({ ok: true } & T) | Refusal;

export type Parsed<T> = { ok: true; data: T } | Refusal;

/** The first message for each top-level field, or undefined when the issues name no field. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string> | undefined {
  const entries = Object.entries(z.flattenError(error).fieldErrors as Record<string, string[] | undefined>)
    .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]) && entry[1].length > 0)
    .map(([field, messages]) => [field, messages[0]] as const);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * Checks and normalises what a person or another system sent. On success the data is the schema's output (trimmed,
 * converted, normalised); on failure the refusal carries the first problem as `reason` and one message per field.
 */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): Parsed<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors = fieldErrorsOf(parsed.error);
  const reason = parsed.error.issues[0]?.message ?? "Check what you entered and try again.";
  return fieldErrors ? { ok: false, reason, fieldErrors } : { ok: false, reason };
}

/** The values of a submitted form as a plain object, for a schema: repeated names become arrays, files are kept. */
export function formObject(form: FormData): Record<string, FormDataEntryValue | FormDataEntryValue[]> {
  const out: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const [key, value] of form.entries()) {
    const seen = out[key];
    out[key] = seen === undefined ? value : Array.isArray(seen) ? [...seen, value] : [seen, value];
  }
  return out;
}
