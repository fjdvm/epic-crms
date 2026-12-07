import { z } from "zod";

import { fieldErrorsOf } from "./result";
import { cleanText } from "./normalize";

type Read<T> = { ok: true; data: T } | { ok: false; response: Response };

function refused(error: z.ZodError, fallback: string): Response {
  const fieldErrors = fieldErrorsOf(error);
  return Response.json({ error: error.issues[0]?.message ?? fallback, ...(fieldErrors ? { fieldErrors } : {}) }, { status: 400 });
}

/** A route's JSON body checked by a schema; malformed JSON or an empty body is a 400 too, never a 500. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<Read<z.output<S>>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, response: Response.json({ error: "The request was not valid JSON." }, { status: 400 }) };
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: refused(parsed.error, "The request was not valid.") };
}

/** A route's query parameters checked by a schema. Each name gives its first value. */
export function readQuery<S extends z.ZodType>(params: URLSearchParams, schema: S): Read<z.output<S>> {
  const parsed = schema.safeParse(Object.fromEntries(params.entries()));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, response: refused(parsed.error, "The request was not valid.") };
}

/**
 * Another system's error message made safe to show Staff: plain text on one line, at most 300 characters,
 * or `fallback` when it sent none.
 */
export function upstream(message: unknown, fallback: string): string {
  if (typeof message !== "string") return fallback;
  const text = cleanText(message).replace(/[<>]/g, "").replace(/[\p{C}]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!text) return fallback;
  return text.length > 300 ? `${text.slice(0, 299).trimEnd()}…` : text;
}
