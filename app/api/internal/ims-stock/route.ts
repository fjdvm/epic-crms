import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { applyImsFigures, deleteMirrorOne } from "@/features/orders/stock-count";
import { recordAudit, type AuditEvent } from "@/lib/audit-trail";
import { crmsDatabase } from "@/lib/crms-db";
import { gatewayAuditTrail } from "@/lib/gateway";
import { verifyImsStockCredential } from "@/lib/ims-credential";
import { PRODUCTS_STOCKS_MODULE } from "@/lib/portal/config";

export const dynamic = "force-dynamic";

const IMS = { type: "process", id: "ims", display_name: "Inventory system" } as const satisfies AuditEvent["actor"];

/** The inventory system changed the shop's figures (#841). One event per accepted push; the version makes a replay one. */
function stockEvent(action: "product_stock.synced" | "product.removed", productId: number, description: string, operationId: string, metadata?: Record<string, unknown>): AuditEvent {
  return {
    module: PRODUCTS_STOCKS_MODULE, action, outcome: "success", actor: IMS,
    target: { type: "product", id: String(productId), display_name: `Product ${productId}` },
    description, occurred_at: new Date().toISOString(), operationId, ...(metadata ? { metadata } : {}),
  };
}

const count = z.number().int().min(0).max(2_147_483_647).nullable();
const push = z.object({
  productId: z.number().int().min(1).max(2_147_483_647),
  name: z.string().trim().max(500),
  variant: z.string().trim().max(200).nullable(),
  image: z.string().max(2_000).nullable(),
  price: z.number().finite().nullable(),
  active: z.boolean(),
  quantity: count,
  reserved: count,
  available: count,
  version: z.string().regex(/^\d{1,19}$/),
});

/**
 * The IMS pushes one Size's shop figures here on every change. This is the only way CREOMS's stock count changes:
 * no CREOMS user can edit it. An older push than CREOMS holds is accepted and ignored.
 */
export async function POST(request: NextRequest) {
  if (!verifyImsStockCredential(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });
  const parsed = push.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) return NextResponse.json({ error: "invalid stock figures" }, { status: 400 });
  const { version, price, variant, ...figures } = parsed.data;
  try {
    const applied = await applyImsFigures(crmsDatabase(), {
      ...figures, variant: variant || null, price: price !== null && price > 0 ? price : null, version: BigInt(version),
    });
    // An older push changes nothing, so it records nothing.
    if (applied) await recordAudit(gatewayAuditTrail, stockEvent("product_stock.synced", figures.productId,
      `The inventory system updated ${figures.name}${variant ? ` (${variant})` : ""}: ${figures.available ?? "unknown"} available.`,
      `ims:${figures.productId}:${version}`,
      { quantity: figures.quantity, reserved: figures.reserved, available: figures.available, active: figures.active, price: price !== null && price > 0 ? price : null }));
    return NextResponse.json({ applied });
  } catch (error) {
    console.error("The IMS stock figures could not be saved", error);
    return NextResponse.json({ error: "stock count unavailable" }, { status: 503 });
  }
}

const deleteId = z.coerce.number().int().min(1).max(2_147_483_647);

/** Removes a Size from CREOMS's stock count when the IMS deletes it. */
export async function DELETE(request: NextRequest) {
  if (!verifyImsStockCredential(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });
  const rawId = request.nextUrl.searchParams.get("productId")
    ?? (await request.json().catch(() => undefined))?.productId;
  const parsed = deleteId.safeParse(rawId);
  if (!parsed.success) return NextResponse.json({ error: "invalid product id" }, { status: 400 });
  try {
    await deleteMirrorOne(crmsDatabase(), parsed.data);
    await recordAudit(gatewayAuditTrail, stockEvent("product.removed", parsed.data,
      `The inventory system removed Product ${parsed.data} from the shop's stock count.`, `ims:${parsed.data}:removed:${Date.now()}`));
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("The IMS stock row could not be deleted", error);
    return NextResponse.json({ error: "stock count unavailable" }, { status: 503 });
  }
}
