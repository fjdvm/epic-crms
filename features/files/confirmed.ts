import { MAX_FILE_BYTES, type FileFailure } from "./policy";
import type { StoredFile } from "./storage";

/**
 * file-storage re-encodes JPEG, PNG and WebP pictures without their metadata when it confirms them (file-storage#39), and
 * the File's size follows the cleaned copy. So a picture's stored size may differ from what was sent; every other file is
 * stored exactly as sent.
 */
const CLEANED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const baseType = (type: unknown) => typeof type === "string" ? type.split(";")[0]?.trim().toLowerCase() : "";

export interface ExpectedFile {
  id: string; contentType: string; size: number; visibility: string; retentionType: string;
}

/** The fields of file-storage's confirm answer that are not what CREOMS expects, with expected and got (never the file name). */
export function confirmMismatch(confirmed: Partial<StoredFile> | null | undefined, expected: ExpectedFile): string[] {
  if (!confirmed) return ["answer (none)"];
  const wrong: string[] = [];
  const check = (field: string, ok: boolean, got: unknown, want: unknown) => { if (!ok) wrong.push(`${field} (expected ${String(want)}, got ${String(got)})`); };
  check("id", confirmed.id === expected.id, confirmed.id, expected.id);
  check("status", confirmed.status === "active", confirmed.status, "active");
  check("contentType", baseType(confirmed.contentType) === baseType(expected.contentType), confirmed.contentType, expected.contentType);
  check("visibility", confirmed.visibility === expected.visibility, confirmed.visibility, expected.visibility);
  check("retentionType", confirmed.retentionType === expected.retentionType, confirmed.retentionType, expected.retentionType);
  const size = confirmed.size;
  const sizeOk = CLEANED_TYPES.has(baseType(expected.contentType))
    ? Number.isSafeInteger(size) && (size as number) > 0 && (size as number) <= MAX_FILE_BYTES
    : size === expected.size;
  check("size", sizeOk, size, expected.size);
  return wrong;
}

/** The storage service said it is busy (the gateway's per-system budget ran out, or its malware scanner is busy): wait, don't choose another file. */
export const STORAGE_BUSY_REASON = "File storage is busy right now. Wait a minute and try again.";
export const STORAGE_UNAVAILABLE_REASON = "File storage is temporarily unavailable. Please try again.";

/** file-storage's checks at confirm (its 422 `reason`), in words for Staff. */
const REFUSED: Record<string, string> = {
  "type-mismatch": "The file's contents do not match its type. Choose the correct file.",
  "unreadable-image": "This picture could not be read. Save it again as JPG or PNG and try again.",
  "image-too-large": "This picture has too many pixels. Choose a smaller picture.",
  malware: "This file failed the safety check. Choose another file.",
};
const REFUSED_OTHER = "This file failed the safety check. Choose another file.";

/** What Staff are told when a storage call fails: busy, refused with file-storage's reason, or unavailable. */
export function storageFailure(error?: unknown): FileFailure {
  const { status, reason } = (error ?? {}) as { status?: unknown; reason?: unknown };
  if (status === 429 || (status === 503 && reason === "scanner-unavailable")) return { ok: false, reason: STORAGE_BUSY_REASON };
  if (status === 422) {
    // Without a reason, file-storage found the object's size or type differs from what was declared.
    if (typeof reason !== "string") return { ok: false, reason: "The uploaded file does not match its declared size or type. Upload it again." };
    return { ok: false, reason: REFUSED[reason] ?? REFUSED_OTHER };
  }
  return { ok: false, reason: STORAGE_UNAVAILABLE_REASON };
}
