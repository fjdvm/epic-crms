/**
 * A copy of the CRMS part of the audit-logs catalog (`src/audit-events/catalog.ts` in fjdvm/brenraphaels-audit-logs).
 * The service refuses an Action or Module it does not list with 400, so every Action CREOMS sends must be here and in
 * the service first; `tests/audit-catalog.test.ts` keeps the code and this copy in step. Change the service, deploy it,
 * then change this copy.
 */
export const crmsActionsByModule = {
  Overview: [
    "ai_insight.run", "ai_insight.dismissed", "ai_advisor.asked",
    "dashboard.pdf_exported", "dashboard.ai_insights_pdf_exported", "feedback.analysis_run",
  ],
  "Customer Profiles": [
    "walk_in_customer.created", "walk_in_customer.updated", "customer_profile.viewed",
    "customer_note.created", "customer_note.viewed",
    "customer_task.created", "customer_task.done", "customer_task.reopened",
    "customer_task.due_date_changed", "customer_task.reassigned",
  ],
  Orders: [
    "order.placed", "order.expired", "order.email_sent", "order.email_failed", "order.email_resent",
    "order.delivery_fee_quoted", "order.confirmed", "order.rejected", "order.cancelled", "order.items_cancelled",
    "order.cancellation_requested", "order.cancel_request_approved", "order.cancel_request_declined",
    "order.packing_slip_downloaded", "cod_flag.raised", "cod_flag.ask_gcash", "cod_amount.changed",
    "storefront.sync_requested",
  ],
  "Products & Stocks": [
    "product_content.published", "product_content.removed", "product_price.changed", "product_image.saved",
    "product_stock.synced", "product.removed",
  ],
  Payments: [
    "order.marked_paid", "refund.checked", "refund.retried", "refund.restarted", "refund.sent_by_hand",
  ],
  Fulfilment: [
    "order.preparing", "order.dispatched", "order.dispatch_updated", "order.delivered", "order.delivered_by_courier",
    "order.delivery_photo_attached", "order.delivery_photo_reconciled", "order.cod_collected",
    "order.cancelled_after_dispatch", "order.cancellation_proof_reconciled",
    "failed_delivery.recorded", "failed_delivery.rebooked", "failed_delivery.restocked", "failed_delivery.written_off",
    "delivery_photo.imported",
  ],
  Returns: [
    "return.approved", "return.declined", "return.goods_received", "return.refunded", "return.replaced",
    "return.decided", "return.inspected", "return.refund_approved", "return.refund_started",
    "return.refund_destination_viewed", "return.refund_destination_changed", "return.refund_proof_saved", "return.reopened",
    "return.refund_proof_reconciled", "return.replacement_order_created", "return.window_extended", "return.lot_code_changed",
    "refund_proof.read", "refund_proof.corrected", "refund_proof.flag_overridden",
    "writeoff.requested", "writeoff.approved",
  ],
  "Customer Support": [
    "ticket.opened", "ticket.claimed", "ticket.released", "ticket.status_changed", "ticket.priority_changed",
    "ticket.category_changed", "ticket.ai_priority_accepted", "ticket.ai_category_accepted",
    "ticket.ai_priority_changed", "ticket.ai_category_changed",
    "ticket.replied", "ticket.note_added", "ticket.put_on_hold", "ticket.taken_off_hold", "ticket.escalated",
    "ticket.reassigned", "ticket.drafted_reply_requested", "ticket.drafted_reply_sent",
    "order_assistant.answer_marked_wrong", "ticket.auto_reply_on", "ticket.auto_reply_off", "ticket.ai_auto_replied",
  ],
  Management: [
    "approval.requested", "approval.claimed", "approval.granted", "approval.declined", "approval_limit.changed",
    "ai_suggestion.accepted", "free_delivery_threshold.changed", "payment_window.changed", "cart_limit.changed",
    "payment_account.added", "payment_account.edited", "payment_account.deleted", "payment_account.activated",
    "payment_account.deactivated", "payment_account.qr_set", "payment_account.qr_removed",
    "payment_method.enabled", "payment_method.disabled", "service_levels.changed", "automatic_checks.changed",
    "working_hours.changed", "holidays.changed", "holidays.refreshed",
    "senior_pwd_discount.changed", "pwd.id_read", "pwd.photo_viewed", "pwd.approved", "pwd.declined", "pwd.revoked",
  ],
  System: ["system.error"],
} as const;

/** CRMS Actions sent with no Module: signing in and out, refused access, uploaded files shared by every screen, and Staff emails. */
export const crmsActionsWithoutModule = [
  "crms.signed_in", "crms.signed_out", "crms.access_denied", "file.upload_started", "file.uploaded", "file.viewed",
  // An email copy of an in-app alert to a Staff member (#924), sent or failed, with no email address.
  "staff_email.sent", "staff_email.failed",
] as const;

/** Earlier Module names the service still accepts. */
const legacyModules = ["Dashboard", "Campaigns", "Conversations", "Tickets", "Marketing", "Feedback"] as const;

export const CRMS_ACTIONS: ReadonlySet<string> = new Set([
  "record.created", "record.updated", "record.deleted", "record.viewed",
  ...Object.values(crmsActionsByModule).flat(), ...crmsActionsWithoutModule,
]);

export const CRMS_MODULES: ReadonlySet<string> = new Set([...Object.keys(crmsActionsByModule), ...legacyModules]);

/** Module names CREOMS uses for access checks that the audit service knows under another name. */
const MODULE_ALIASES: Record<string, string> = {
  "Portal Settings": "Management",
  "Senior/PWD": "Management",
  Reports: "Customer Support",
  returns: "Returns",
};

/**
 * The Module an event is sent with: an alias is translated, and a name the service would refuse is left out (the
 * event still reaches the log, under no Module) rather than losing the whole event to a 400.
 */
export function auditModule(module: string | undefined): string | undefined {
  if (!module) return undefined;
  const name = MODULE_ALIASES[module] ?? module;
  return CRMS_MODULES.has(name) ? name : undefined;
}
