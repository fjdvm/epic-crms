"use server";

import { randomUUID } from "node:crypto";

import { recordAudit, staffAuditActor } from "@/lib/audit-trail";
import { gatewayAuditTrail } from "@/lib/gateway";
import { canManage, canWork, READ_ONLY_REASON } from "@/lib/portal/roles";
import { requireModule } from "@/lib/portal/staff";
import { checkFileInfo, filePolicy, isUploadModule, type FileFailure, type FileInfo, type ReadyFile, type UploadContext, type UploadModule } from "./policy";
import { openUpload, sealUpload } from "./reference";
import { directFileStorage, storageUrl } from "./storage";
import { validateStoredFile } from "./validation";
import { confirmMismatch, storageFailure } from "./confirmed";
import { downloadLinkImage, LINK_INVALID_REASON } from "./link-download";

const unavailable = (): FileFailure => storageFailure();
const MANAGE_REASON = "Only a Manager can manage Payment accounts.";
const invalid = (): FileFailure => ({ ok: false, reason: "That upload reference is invalid or expired. Attach the file again." });

type FileAction = "file.upload_started" | "file.uploaded" | "file.viewed" | "delivery_photo.imported";
/** What happened, and what the person tried when it was refused. */
const WHAT: Record<FileAction, [done: string, tried: string]> = {
  "file.upload_started": ["started uploading a file", "start uploading a file"],
  "file.uploaded": ["uploaded a file", "upload a file"],
  "file.viewed": ["opened an uploaded file", "open an uploaded file"],
  "delivery_photo.imported": ["imported a Delivery photo from a courier link", "import a Delivery photo from a courier link"],
};

/**
 * One Audit Event per file step (#841). The file name never travels (it can name a Customer); the File id, its type
 * and size do. A refusal is recorded as a failure with the reason. Every opening is its own event.
 */
async function auditFile(
  staff: { id: string; name: string }, action: FileAction, module: string,
  file: { id: string | null; contentType?: string; size?: number }, refusal?: FileFailure,
) {
  await recordAudit(gatewayAuditTrail, {
    module: action === "delivery_photo.imported" ? module : undefined,
    action, outcome: refusal ? "failure" : "success", actor: staffAuditActor(staff),
    target: { type: "file", id: file.id ?? "none", display_name: file.id ? `File ${file.id}` : "No file" },
    description: refusal ? `${staff.name} could not ${WHAT[action][1]} (${module}): ${refusal.reason}` : `${staff.name} ${WHAT[action][0]} (${module}).`,
    occurred_at: new Date().toISOString(),
    metadata: { module, ...(file.contentType ? { contentType: file.contentType } : {}), ...(file.size !== undefined ? { size: file.size } : {}), ...(refusal ? { reason: refusal.reason } : {}) },
    operationId: action === "file.viewed" || refusal || !file.id ? `${action}:${file.id ?? "none"}:${randomUUID()}` : `${action}:${file.id}`,
  });
}

export async function requestFileUpload(module: UploadModule, file: FileInfo, context: UploadContext = { ticketId: null }): Promise<({ ok: true; reference: string; uploadUrl: string }) | FileFailure> {
  if (!isUploadModule(module)) return invalid();
  const staff = await requireModule(module);
  const reason = checkFileInfo(module, file);
  if (reason) return { ok: false, reason };
  if (!context || (context.ticketId !== null && (!Number.isSafeInteger(context.ticketId) || context.ticketId < 1))) return invalid();
  file = { filename: file.filename, contentType: file.contentType, size: file.size };
  const refused = !canWork(staff) ? READ_ONLY_REASON : module === "Management" && !canManage(staff) ? MANAGE_REASON : null;
  if (refused) {
    const failure: FileFailure = { ok: false, reason: refused };
    await auditFile(staff, "file.upload_started", module, { id: null, ...file }, failure);
    return failure;
  }
  try {
    // Check the signing key before creating a remote File.
    sealUpload({ ...file, module, staffId: staff.username, context, fileId: "", phase: "pending", expires: Date.now() + 30 * 60_000 });
    const pending = await directFileStorage.request({ ...file, ...filePolicy(module) });
    await auditFile(staff, "file.upload_started", module, { id: pending.id, ...file });
    return { ok: true, uploadUrl: storageUrl(pending.uploadUrl), reference: sealUpload({ ...file, module, staffId: staff.username,
      context: { ticketId: context.ticketId }, fileId: pending.id, phase: "pending", expires: Date.now() + 30 * 60_000 }) };
  } catch (error) { return storageFailure(error); }
}

export async function confirmFileUpload(module: UploadModule, reference: string): Promise<ReadyFile | FileFailure> {
  if (!isUploadModule(module)) return invalid();
  const staff = await requireModule(module);
  const refused = !canWork(staff) ? READ_ONLY_REASON : module === "Management" && !canManage(staff) ? MANAGE_REASON : null;
  if (refused) {
    const failure: FileFailure = { ok: false, reason: refused };
    await auditFile(staff, "file.uploaded", module, { id: null }, failure);
    return failure;
  }
  try {
    const upload = openUpload(reference);
    if (!upload || upload.module !== module || upload.staffId !== staff.username || upload.phase !== "pending") return invalid();
    const confirmed = await directFileStorage.confirm(upload.fileId);
    const policy = filePolicy(module);
    const wrong = confirmMismatch(confirmed, { id: upload.fileId, contentType: upload.contentType, size: upload.size, ...policy });
    if (wrong.length) console.error(`File storage confirmed a file for ${module} that does not match the upload: ${wrong.join(", ")}`);
    // A picture's stored size is its cleaned copy's (file-storage strips metadata), and later checks of this reference compare with it.
    const stored = { ...upload, size: confirmed.size };
    const reason = wrong.length ? "The uploaded file does not match its declared size or type." : await validateStoredFile((await directFileStorage.view(upload.fileId)).url, stored, module);
    if (reason) {
      await auditFile(staff, "file.uploaded", module, { id: upload.fileId, contentType: upload.contentType, size: upload.size }, { ok: false, reason });
      try { await directFileStorage.remove(upload.fileId); }
      catch { return { ok: false, reason: `${reason} It could not be removed; try confirmation again.`, cleanupFailed: true }; }
      return { ok: false, reason };
    }
    await auditFile(staff, "file.uploaded", module, { id: upload.fileId, contentType: upload.contentType, size: stored.size });
    return { ok: true, filename: upload.filename, contentType: upload.contentType, size: stored.size,
      reference: sealUpload({ ...stored, phase: "ready", expires: Date.now() + 60 * 60_000 }) };
  } catch (error) {
    console.error(`File storage could not confirm a file for ${module}`, error);
    return storageFailure(error);
  }
}

/**
 * A Delivery photo from the image link Staff copied from Lalamove or Grab. The server downloads it (public https hosts
 * only, JPG/PNG up to 5 MB) and stores it through the same request → upload → confirm steps as a browser upload, so the
 * result is an ordinary ready Fulfilment reference for `deliverOrder`.
 */
export async function importDeliveryPhotoLink(link: string): Promise<ReadyFile | FileFailure> {
  const staff = await requireModule("Fulfilment");
  const result = await importLink(staff, link);
  // The link itself is not recorded: it can carry a courier's private token.
  await auditFile(staff, "delivery_photo.imported", "Fulfilment", { id: null }, result.ok ? undefined : result);
  return result;
}

async function importLink(staff: Awaited<ReturnType<typeof requireModule>>, link: string): Promise<ReadyFile | FileFailure> {
  if (!canWork(staff)) return { ok: false, reason: READ_ONLY_REASON };
  if (typeof link !== "string") return { ok: false, reason: LINK_INVALID_REASON };
  const image = await downloadLinkImage(link);
  if (!image.ok) return image;
  const pending = await requestFileUpload("Fulfilment", { filename: image.filename, contentType: image.contentType, size: image.bytes.length });
  if (!pending.ok) return pending;
  try {
    const response = await fetch(pending.uploadUrl, {
      method: "PUT", headers: { "Content-Type": image.contentType }, body: image.bytes as BodyInit, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return unavailable();
  } catch { return unavailable(); }
  return confirmFileUpload("Fulfilment", pending.reference);
}

export async function getFileView(module: UploadModule, reference: string): Promise<({ ok: true; url: string } & FileInfo) | FileFailure> {
  if (!isUploadModule(module)) return invalid();
  const staff = await requireModule(module);
  if (module === "Management" && !canManage(staff)) {
    const failure: FileFailure = { ok: false, reason: MANAGE_REASON };
    await auditFile(staff, "file.viewed", module, { id: null }, failure);
    return failure;
  }
  try {
    const upload = openUpload(reference);
    if (!upload || upload.module !== module || upload.phase !== "ready") return invalid();
    const file = await directFileStorage.view(upload.fileId);
    if (file.id !== upload.fileId || file.status !== "active") return invalid();
    await auditFile(staff, "file.viewed", module, { id: file.id, contentType: file.contentType, size: file.size });
    return { ok: true, url: storageUrl(file.url), filename: file.filename, contentType: file.contentType, size: file.size };
  } catch (error) { return storageFailure(error); }
}
