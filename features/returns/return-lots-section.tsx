import { Suspense } from "react";

import type { ShopRole } from "@/lib/portal/roles";
import { readReturnLotCheck } from "@/lib/storefront";

import { ReturnLots } from "./return-lots";
import type { ReturnItem, ReturnStatus } from "./returns";

type Props = { id: number; status: ReturnStatus; items: ReturnItem[]; role?: ShopRole | null };

async function CheckedLots(props: Props) {
  // Asked on open, never cached or repeated; a failure only shows "IMS not reachable".
  const read = await readReturnLotCheck(props.id);
  return <ReturnLots {...props} checks={read.ok ? read.value : null} />;
}

/** The lot codes show at once; whether each exists in IMS streams in behind them, so the page never waits for IMS. */
export function ReturnLotsSection(props: Props) {
  return (
    <Suspense fallback={<ReturnLots {...props} checks={undefined} />}>
      <CheckedLots {...props} />
    </Suspense>
  );
}
