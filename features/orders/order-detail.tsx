import { BackButton } from "@/components/shared/back-button";
import { CLICKABLE_ROW, RowLink } from "@/components/shared/row-link";
import { cn } from "@/lib/utils";
import { ProofAccountView, ProofBadge, proofOutcome } from "./proof-account";
import { PaymentProofChecksView } from "./payment-proof-checks-view";
import { ProofReadFindings } from "./proof-read-view";
import type { ProofReadView } from "./proof-read";
import Link from "next/link";
import { FULFILMENT_MODULE, ORDERS_MODULE, RETURNS_MODULE } from "@/lib/portal/config";

import { formatDate, formatPesos } from "@/features/customer-profiles/format";
import type { ShopRole } from "@/lib/portal/roles";
import { orderLabel } from "@/features/customer-profiles/rules";
import type { ReturnRow } from "@/features/returns/returns";
import { ReturnsTable } from "@/features/returns/returns-table";
import type { OrderReturnSummary } from "@/features/returns/outcome";
import { CARD, CARD_TITLE } from "@/features/tickets/ticket-detail";

import { SENIOR_PWD_WEEKLY_CAP, type OrderDetail } from "./orders";
import type { LineReservation } from "./stock";
import { LiveActions, LiveProgress, LiveStatus, LiveWhen, OrderLiveProvider } from "./order-live";
import { isPrepaid, MANAGER_AFTER_REJECTIONS } from "./payment-methods";
import { PaymentReviewPanel } from "./payment-review-panel";
import type { PaymentReview } from "./payment-review";
import { isViewableScreenshot } from "./payment-screenshot";
import { PaymentPill } from "./status-pill";
import { EmailNotSent } from "./email-not-sent";
import { CancelDispatched, CancellationNote } from "./cancel-dispatched";
import type { CancellationState } from "./cancellation-state";
import { CancelRequestAction, CancelRequestNote } from "./cancel-request";
import type { CancelRequestState } from "./cancel-request-state";
import { DispatchRecordCard } from "./dispatch-record-card";
import type { DispatchRecord } from "./dispatch-record";
import { ZoomableImage } from "@/components/zoomable-image";
import { EmptyState } from "@/components/shared/empty-state";

/** A Delivery Order whose entered Delivery fee is ₱0 ships free, whatever the subtotal. */
export function hasFreeDelivery(order: OrderDetail): boolean {
  return order.fulfillmentMethod === "delivery" && order.deliveryFee === 0;
}

const SENIOR_PWD_STATUS: Record<string, string> = {
  pending: "Waiting for review", approved: "Verified", declined: "Declined", revoked: "Revoked", expired: "Expired",
};

/** "Senior Citizen · Verified", or "Not verified" when the Order carries no verification. */
export function seniorPwdLabel(order: OrderDetail): string {
  if (!order.seniorPwd) return "Not verified";
  const kind = order.seniorPwd.idType === "senior" ? "Senior Citizen" : "PWD";
  return `${kind} · ${SENIOR_PWD_STATUS[order.seniorPwd.status]}`;
}

/** The approved Senior/PWD discount, how much of the ID's weekly allowance is used and why it was reduced. Never shows an ID number. */
function SeniorPwdDiscount({ order }: { order: OrderDetail }) {
  const used = order.discountDetail?.allowanceUsed ?? null;
  const reason = order.discountDetail?.reductionReason ?? null;
  return (
    <section data-testid="senior-pwd-discount" className={CARD}>
      <h2 className={CARD_TITLE}>Senior/PWD discount</h2>
      <dl className="space-y-1 text-sm text-[#1f1a2e]">
        <div className="flex justify-between"><dt className="text-[#6e6680]">Approved discount</dt><dd>{formatPesos(order.discount)}</dd></div>
        <div className="flex justify-between">
          <dt className="text-[#6e6680]">Weekly allowance used</dt>
          <dd data-testid="allowance-used">{used === null ? "Not reported yet" : `${formatPesos(used)} of ${formatPesos(SENIOR_PWD_WEEKLY_CAP)}`}</dd>
        </div>
      </dl>
      {reason && <p role="note" aria-label="Discount reduced" className="mt-2 text-xs text-[#6e6680]">Discount reduced: {reason}</p>}
    </section>
  );
}

/** "Reserved 4 · 18 left": what this line set aside, and what is still available online. */
function LineStock({ reservation }: { reservation: LineReservation | undefined }) {
  if (!reservation) return <span className="text-[#6e6680]">–</span>;
  return (
    <span className="inline-flex rounded-full bg-[#e1f5ee] px-2.5 py-[3px] text-xs font-medium text-[#0f6e56]">
      Reserved {reservation.reserved}
      {reservation.left !== null && ` · ${reservation.left} left`}
    </span>
  );
}

function DeliveryFee({ order }: { order: OrderDetail }) {
  const text = hasFreeDelivery(order)
    ? "Free · ₱0"
    : order.deliveryFee !== null
      ? formatPesos(order.deliveryFee)
      : order.status === "cancelled"
        ? "Not quoted"
        : "Pending";

  return (
    <div className="flex justify-between">
      <dt className="text-[#6e6680]">Delivery fee</dt>
      <dd className={hasFreeDelivery(order) ? "font-medium text-[#16a34a]" : undefined}>{text}</dd>
    </div>
  );
}

function Screenshot({ source, alt }: { source: string | null; alt: string }) {
  if (!source) return null;
  return isViewableScreenshot(source) ? <ZoomableImage src={source} alt={alt} className="max-h-64 rounded-md border border-[#e6e1ee]" /> : <p className="text-xs text-[#6e6680]">Screenshot: {source}</p>;
}

/** Every proof the Customer sent, oldest first, with who rejected each and why. */
function PaymentProof({ order, reads, role }: { order: OrderDetail; reads: Record<number, ProofReadView>; role: ShopRole | null }) {
  const method = orderLabel(order.paymentMethod);
  if (!isPrepaid(order.paymentMethod)) return <p className="text-sm text-[#6e6680]">Cash on delivery: no proof needed.</p>;
  const history = order.paymentProofs;
  if (history.length === 0) return <EmptyState bare compact title="No Payment proof submitted yet." />;

  return (
    <ol className="space-y-3 text-sm text-[#1f1a2e]">
      {history.map((proof, index) => (
        <li key={proof.id} className="space-y-2 rounded-lg border border-[#efebf4] p-3">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Proof {index + 1}</span>
            <span>{method} reference: {proof.reference ?? "—"} · submitted {formatDate(proof.submittedAt)}</span>
            <ProofBadge outcome={proofOutcome({ rejected: proof.rejection !== null }, order.status)} />
          </p>
          {proof.account && <ProofAccountView account={proof.account} method={order.paymentMethod} />}
          {proof.confirmed && proof.expected && proof.checks && <PaymentProofChecksView confirmed={proof.confirmed} expected={proof.expected} checks={proof.checks} />}
          <Screenshot source={proof.screenshot} alt={`Payment proof ${index + 1} for order ${order.id}`} />
          <ProofReadFindings read={reads[proof.id]} role={role} proofId={proof.id} />
          {proof.rejection && (
            <p className="text-xs text-[#6e6680]">
              Rejected by {proof.rejection.by.name || "Staff"} on {formatDate(proof.rejection.at)}: {proof.rejection.reason}
            </p>
          )}
        </li>
      ))}
      {order.proofRejections >= MANAGER_AFTER_REJECTIONS && order.status === "awaiting payment" && (
        <li className="rounded-lg bg-[#fdf1d8] p-3 text-xs text-[#8a5a00]">{order.proofRejections} receipts rejected: only a Manager can approve this Order now.</li>
      )}
    </ol>
  );
}

/** Delivered Orders show the photo; legacy ones never had one. */
function DeliveryPhoto({ order, url }: { order: OrderDetail; url: string | null | undefined }) {
  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>Delivery photo</h2>
      {url ? (
        <ZoomableImage src={url} alt={`Delivery photo for Order #${order.id}`} className="max-h-64 rounded-md border border-[#e6e1ee]" />
      ) : order.deliveryPhotoFileId ? (
        <p className="text-sm text-[#6e6680]">The Delivery photo could not be loaded. Reload to try again.</p>
      ) : order.deliveryPhotoRemovedAt ? (
        <p className="text-sm text-[#6e6680]">The Delivery photo was removed.</p>
      ) : (
        <p className="text-sm text-[#6e6680]">No photo</p>
      )}
    </section>
  );
}

const COLUMN = "min-h-0 space-y-5 overflow-y-auto";

/** An Order with everything Staff need to read it, and the actions the viewer's Modules allow. */
export function OrderDetailView({
  order,
  modules = [],
  deliveryPhotoUrl,
  returns = [],
  reservations = new Map(),
  role,
  approvalId,
  waitingApproval,
  cancellation = null,
  cancelRequest = null,
  codFlags = [],
  paymentReview = null,
  proofReads = {},
  dispatch = null,
  returnSummary = null,
}: {
  /** How this Order's Returns ended and what it replaces, for anyone who can open the Order; null when unread. */
  returnSummary?: OrderReturnSummary | null;
  /** The viewer's role; omitted means Staff, so the buttons that need a Manager read "Request approval". */
  role?: ShopRole | null;
  /** An approved "approve anyway" request Staff can now carry out. */
  approvalId?: string;
  /** Staff asked and a Manager has not decided yet. */
  waitingApproval?: boolean;
  /** The cancel-after-dispatch request on this Order, if any. */
  cancellation?: CancellationState | null;
  /** A Customer's cancellation request on this Order; while it waits, every other action is paused. */
  cancelRequest?: CancelRequestState | null;
  /** Which Cash on Delivery rules fired, for Staff to double-check; empty for everyone else. Never shown to the Customer. */
  codFlags?: readonly { rule: string; label: string; reason: string }[];
  order: OrderDetail;
  /** What this Order set aside per line, by Order line id. Empty for Orders placed before Reservations. */
  reservations?: ReadonlyMap<number, LineReservation>;
  modules?: readonly string[];
  /** A short-lived address for the Delivery photo; null when it exists but could not be reached. */
  deliveryPhotoUrl?: string | null;
  /** This Order's Returns, shown read-only to Staff with the Returns Module; null when CREOMS could not read them. */
  returns?: ReturnRow[] | null;
  /** The Manager payment review when the Order has one (3 rejected proofs, still awaiting payment). */
  paymentReview?: PaymentReview | null;
  /** The Proof reader's stored findings by proof id (#596); read-only. */
  proofReads?: Record<number, ProofReadView>;
  /** The courier booking of a Delivery Order; its rider details are present only for Staff and Managers. */
  dispatch?: DispatchRecord | null;
}) {
  const address = order.address;
  const backToReturns = modules.includes(RETURNS_MODULE) && !modules.includes(ORDERS_MODULE);

  return (
    <OrderLiveProvider status={order.status}>
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-2">
        <BackButton href={backToReturns ? "/returns" : "/orders"} label={backToReturns ? "Returns" : "Orders"} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">
                Order #{order.id}
              </h1>
              <LiveStatus />
              {hasFreeDelivery(order) && (
                <span className="rounded-full bg-[#e3f4e8] px-2.5 py-0.5 text-xs font-medium text-[#1e6b3a]">Free delivery</span>
              )}
            </div>
            {returnSummary?.replacementFor && (
              <p className="text-sm font-medium text-[#5b2a86]" data-testid="replacement-for">
                Replacement for{" "}
                <Link href={`/orders/${returnSummary.replacementFor.orderId}`} className="underline">Order #{returnSummary.replacementFor.orderId}</Link>
                {" "}·{" "}
                {modules.includes(RETURNS_MODULE)
                  ? <Link href={`/returns/${returnSummary.replacementFor.returnId}`} className="underline">RMA-{returnSummary.replacementFor.returnId}</Link>
                  : `RMA-${returnSummary.replacementFor.returnId}`}
                {" "}· ₱0
              </p>
            )}
            <p className="text-sm leading-[normal] text-[#6e6680]">
              Placed {formatDate(order.createdAt)} ·{" "}
              {orderLabel(order.fulfillmentMethod)} ·{" "}
              {orderLabel(order.paymentMethod)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Follows the live status, so Mark as delivered hides both at once and a refusal brings them back. */}
            {order.status === "dispatched" && modules.includes(FULFILMENT_MODULE) && (
              <LiveWhen status="dispatched">
                {order.fulfillmentMethod === "delivery" && (
                  <Link href={`/orders/${order.id}/failed-delivery`} className="rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-[9px] text-sm font-medium text-[#18181b]">
                    Failed delivery
                  </Link>
                )}
                <CancelDispatched id={order.id} total={order.total} paymentMethod={order.paymentMethod} role={role} state={cancellation} />
              </LiveWhen>
            )}
            {cancelRequest?.status === "waiting" ? (
              <CancelRequestAction id={order.id} state={cancelRequest} role={role} canDecide={modules.includes(ORDERS_MODULE)} />
            ) : (
              <LiveActions order={order} modules={modules} role={role} approvalId={approvalId} waiting={waitingApproval} codFlags={codFlags} />
            )}
          </div>
        </div>
        <CancellationNote state={cancellation} />
        <CancelRequestNote state={cancelRequest} />
        {order.emailFailures && order.emailFailures.length > 0 && <EmailNotSent orderId={order.id} failures={order.emailFailures} modules={modules} role={role} />}
      </div>

      <section className={cn(CARD, "shrink-0")}>
        <h2 className={CARD_TITLE}>Order status</h2>
        <div className="overflow-x-auto">
          <LiveProgress order={order} />
        </div>
      </section>

      {/* The page never grows: each column scrolls on its own. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.1fr)_minmax(0,1.25fr)_minmax(0,0.85fr)] grid-rows-[minmax(0,1fr)] gap-5">
        <section aria-label="Order items" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Items</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-[#1f1a2e]">
                <thead>
                  <tr className="text-left text-xs text-[#6e6680]">
                    <th className="py-1 font-medium">Product</th>
                    <th className="py-1 font-medium">Size</th>
                    <th className="py-1 text-right font-medium">Qty</th>
                    <th className="py-1 pl-4 font-medium">Stock</th>
                    <th className="py-1 text-right font-medium">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((l, i) => (
                    // A line opens Stock searched to its product, for those who hold the Stock page (Orders).
                    <tr key={i} className={cn("border-t border-[#efebf4]", modules.includes(ORDERS_MODULE) && CLICKABLE_ROW)}>
                      <td className="py-2">
                        {modules.includes(ORDERS_MODULE)
                          ? <RowLink href={`/orders/stock?q=${encodeURIComponent(l.product)}`} aria-label={`${l.product} in Stock`}>{l.product}</RowLink>
                          : l.product}
                      </td>
                      <td className="py-2">{l.size}</td>
                      <td className="py-2 text-right">{l.quantity}</td>
                      <td className="py-2 pl-4">
                        <LineStock reservation={l.id === undefined ? undefined : reservations.get(l.id)} />
                      </td>
                      <td className="py-2 text-right">
                        {formatPesos(l.price)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto w-full max-w-[20rem] space-y-1 text-sm text-[#1f1a2e]">
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Subtotal</dt>
                <dd>{formatPesos(order.subtotal)}</dd>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-[#6e6680]">− Approved discount</dt>
                  <dd data-testid="approved-discount">{formatPesos(order.discount)}</dd>
                </div>
              )}
              <DeliveryFee order={order} />
              <div className="flex justify-between font-medium">
                <dt>Total</dt>
                <dd>{formatPesos(order.total)}</dd>
              </div>
            </dl>
          </section>

          {order.discount > 0 && <SeniorPwdDiscount order={order} />}

          {/* Staff without the Returns Module still see how this Order's Returns ended, but not the Returns themselves. */}
          {!modules.includes(RETURNS_MODULE) && returnSummary && returnSummary.returns.length > 0 && (
            <section className={CARD} aria-label="Return outcome">
              <h2 className={CARD_TITLE}>Return outcome</h2>
              <ul className="space-y-1.5 text-sm text-[#1f1a2e]">
                {returnSummary.returns.map((r) => (
                  <li key={r.id}>
                    <span className="font-medium">{r.number}</span> · {r.label}{r.detail ? ` · ${r.detail}` : ""}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {modules.includes(RETURNS_MODULE) && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Returns</h2>
              <ReturnsTable returns={returns} empty="No Returns on this Order." />
            </section>
          )}
        </section>

        <section aria-label="Payment" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <div className="flex items-center justify-between">
              <h2 className={CARD_TITLE}>Payment</h2>
              <PaymentPill label={order.paymentLabel} />
            </div>
            <dl className="space-y-1 text-sm text-[#1f1a2e]">
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Method</dt>
                <dd>{orderLabel(order.paymentMethod)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6e6680]">Amount</dt>
                <dd>{formatPesos(order.total)}</dd>
              </div>
              {order.codCollection && (
                <div data-testid="payment-collected" className="flex justify-between">
                  <dt className="text-[#6e6680]">Payment collected</dt>
                  <dd>
                    {formatPesos(order.codCollection.amountInCentavos)} · {formatDate(order.codCollection.at)}
                  </dd>
                </div>
              )}
              {order.onlinePayment && (
                <div data-testid="online-payment" className="flex justify-between">
                  <dt className="text-[#6e6680]">Online payment</dt>
                  <dd>
                    Xendit · {xenditStatusLabel(order.onlinePayment.status)}{order.onlinePayment.channel ? ` · ${order.onlinePayment.channel}` : ""}
                  </dd>
                </div>
              )}
              {order.onlinePayment?.needsManagerReview && (
                <p data-testid="online-payment-review" className="rounded-lg bg-[#fdf1d8] p-3 text-xs font-medium text-[#8a5a00]">
                  Xendit received {formatPesos(order.onlinePayment.amount)} but could not mark this Order paid (it was cancelled, or the amount differs). A Manager must refund or settle it in the Xendit dashboard.
                </p>
              )}
              {order.paidBy && (
                <div className="flex justify-between">
                  <dt className="text-[#6e6680]">Verified by</dt>
                  <dd>
                    {order.paidBy.name} · {formatDate(order.paidBy.at)}
                  </dd>
                </div>
              )}
            </dl>
            {paymentReview && <PaymentReviewPanel id={order.id} review={paymentReview} role={role ?? null} />}
            <PaymentProof order={order} reads={proofReads} role={role ?? "staff"} />
            {codFlags.length > 0 && (
              <div data-testid="cod-flags" className="space-y-1 rounded-lg bg-[#fdf1d8] p-3 text-xs text-[#8a5a00]">
                <p className="font-medium">Double-check before confirming</p>
                <ul className="list-disc pl-4">{codFlags.map(f => <li key={f.rule}>{f.label}</li>)}</ul>
              </div>
            )}
          </section>
        </section>

        <section aria-label="Customer and delivery" tabIndex={0} className={COLUMN}>
          <section className={CARD}>
            <h2 className={CARD_TITLE}>Customer</h2>
            {order.customer.deleted ? (
              <p data-testid="deleted-customer-tag" className="text-sm font-medium text-[#6e6680]">{order.customer.name}</p>
            ) : (
              <Link
                href={`/customer-profiles/${order.customer.id}`}
                className="text-sm font-medium text-[#5b2a86]"
              >
                {order.customer.name}
              </Link>
            )}
            <p className="mt-2 text-xs text-[#6e6680]">Senior/PWD</p>
            <p data-testid="senior-pwd-status" className="text-sm text-[#1f1a2e]">{seniorPwdLabel(order)}</p>
            {order.seniorPwd?.status === "pending" && (role === "manager"
              ? <Link href="/approvals?type=id-check" className="text-xs font-medium text-[#5b2a86]">Review this ID</Link>
              : <p className="text-xs text-[#6e6680]">Waiting for a Manager to review the ID.</p>)}
          </section>

          <section className={CARD}>
            <h2 className={CARD_TITLE}>Delivery address</h2>
            {address?.region ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-[#1f1a2e]" aria-label="Structured delivery address">
                {(
                  [
                    ["Country", address.country],
                    ["Region", address.region],
                    ["Province", address.province],
                    ["City", address.city],
                    ["Barangay", address.barangay],
                    ["Street", address.street],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-[#6b6580]">{label}</dt>
                    <dd>{value || "—"}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-[#1f1a2e]">
                {address
                  ? `${address.street}, ${address.barangay}, ${address.city}, ${address.province} ${address.postalCode}, ${address.country}`
                  : "No delivery address is saved on this Order."}
              </p>
            )}
          </section>

          {dispatch && order.fulfillmentMethod === "delivery" && (
            <DispatchRecordCard
              orderId={order.id}
              record={dispatch}
              editable={order.status === "dispatched" && modules.includes(FULFILMENT_MODULE) && (role === undefined || role === "staff" || role === "manager")}
            />
          )}

          {order.lalamoveBooking && (
            <section className={CARD} data-testid="lalamove-booking">
              <h2 className={CARD_TITLE}>Lalamove booking</h2>
              <dl className="space-y-1 text-sm text-[#1f1a2e]">
                <div className="flex justify-between"><dt className="text-[#6e6680]">Status</dt><dd>{lalamoveStatusLabel(order.lalamoveBooking.status)}</dd></div>
                <div className="flex justify-between"><dt className="text-[#6e6680]">Lalamove fee</dt><dd>{formatPesos(order.lalamoveBooking.price)}</dd></div>
                {typeof order.lalamoveQuote === "number" && order.lalamoveQuote !== order.lalamoveBooking.price && (
                  <div className="flex justify-between"><dt className="text-[#6e6680]">Quoted at checkout</dt><dd>{formatPesos(order.lalamoveQuote)}</dd></div>
                )}
                {order.lalamoveBooking.driver && (
                  <div className="flex justify-between"><dt className="text-[#6e6680]">Rider</dt><dd>{[order.lalamoveBooking.driver.name, order.lalamoveBooking.driver.plate, order.lalamoveBooking.driver.phone].filter(Boolean).join(" · ")}</dd></div>
                )}
                <div className="flex justify-between"><dt className="text-[#6e6680]">Booked by</dt><dd>{order.lalamoveBooking.bookedBy}</dd></div>
              </dl>
              {order.lalamoveBooking.shareLink && (
                <a href={order.lalamoveBooking.shareLink} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-medium text-[#5b2a86]">Open Lalamove tracking</a>
              )}
            </section>
          )}

          {order.packedBy && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>Packing</h2>
              <p className="text-sm text-[#1f1a2e]">
                Packed by {order.packedBy.name} · {formatDate(order.packedBy.at)}
              </p>
            </section>
          )}

          {(order.status === "delivered" || order.status === "received") && (
            <DeliveryPhoto order={order} url={deliveryPhotoUrl} />
          )}
        </section>
      </div>
    </div>
    </OrderLiveProvider>
  );
}

const XENDIT_STATUS: Record<string, string> = { PENDING: "Waiting for the Customer", PAID: "Paid", SETTLED: "Paid", EXPIRED: "Expired" };
/** Xendit's invoice status in plain words. */
function xenditStatusLabel(status: string) {
  return XENDIT_STATUS[status] ?? status;
}

const LALAMOVE_STATUS: Record<string, string> = {
  ASSIGNING_DRIVER: "Finding a rider", ON_GOING: "Rider on the way to the shop", PICKED_UP: "Picked up", COMPLETED: "Delivered by the rider",
  CANCELED: "Cancelled", REJECTED: "Rejected by the rider", EXPIRED: "No rider found",
};
/** Lalamove's booking status in plain words. */
function lalamoveStatusLabel(status: string) {
  return LALAMOVE_STATUS[status] ?? status;
}
