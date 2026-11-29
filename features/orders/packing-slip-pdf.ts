import { createBrandedPdf, BRAND, manilaDate } from "@/lib/export/pdf-template";
import { orderLabel } from "@/features/customer-profiles/rules";

import type { loadPackingSlip } from "./actions";

type Slip = Extract<Awaited<ReturnType<typeof loadPackingSlip>>, { ok: true }>["slip"];

/** The packing slip carries no payment evidence: only what Fulfilment needs to pack and hand over. */
export async function packingSlipPdf(slip: Slip, now: Date = new Date()): Promise<Buffer> {
  const pdf = await createBrandedPdf({ title: "Packing slip", subtitle: `Order #${slip.id}`, now });
  const { doc, line, section, table } = pdf;
  const { address } = slip;

  pdf.meta([
    { label: "Order", value: `#${slip.id}` },
    { label: "Placed", value: manilaDate.format(slip.createdAt) },
    { label: "Customer", value: slip.customer.name },
    { label: "Fulfilment", value: orderLabel(slip.fulfillmentMethod) },
  ]);

  if (address) {
    section(orderLabel(slip.fulfillmentMethod), "Where the Order goes");
    line(`${address.street}, ${address.barangay}, ${address.city}, ${address.province} ${address.postalCode}, ${address.country}`);
  }

  section("Items", "Tick each item as it goes in the box");
  table(
    ["Item", "Size", "Qty", "Packed"],
    [...slip.lines.map((item) => [item.product, item.size, String(item.quantity), "☐"]),
      { cells: ["Total items", "", String(slip.lines.reduce((sum, item) => sum + item.quantity, 0)), ""], style: "total" }],
    { widths: [0.55, 0.2, 0.12, 0.13], right: [2] },
  );

  doc.moveDown(0.8);
  doc.fillColor(BRAND.ink).fontSize(10);
  line(slip.packedBy ? `Packed by ${slip.packedBy.name} · ${manilaDate.format(slip.packedBy.at)}` : "Packed by: ____________________   Date: ____________");
  return pdf.finish();
}
