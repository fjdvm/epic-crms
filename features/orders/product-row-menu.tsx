"use client";

import { MoreVertical } from "lucide-react";
import { useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

import { OrderActionDialog } from "./action-dialog";
import { publishProductContent, removeFromStore } from "./product-content-actions";
import { publishedMessage } from "./product-edit-drawer";
import { rowLabel, type StockRow } from "./stock";

/**
 * A product row's actions behind the ⋮ button: Edit (the Edit product dialog), Publish to store and Remove from store.
 * Publishing and removing ask first and wait for the server, as in the Edit product dialog. The wrapper keeps every click
 * inside (menu and dialogs are portalled, but React still bubbles them) from also opening the row.
 */
export function ProductRowMenu({ row, onEdit }: { row: StockRow; onEdit: () => void }) {
  const [confirming, setConfirming] = useState<"publish" | "remove" | null>(null);
  const removed = row.marker?.kind === "removed";
  // The shop needs CREOMS's own image; without one, Edit is where it is added.
  const canPublish = row.hasShopImage;
  const canRemove = row.marker === null;
  const close = (open: boolean) => { if (!open) setConfirming(null); };

  return (
    <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          aria-label={`Actions for ${rowLabel(row)}`}
          className="flex size-8 items-center justify-center rounded-lg text-[#6e6680] hover:bg-[#f5f2f9] hover:text-[#5b2a86] data-[state=open]:bg-[#f5f2f9] data-[state=open]:text-[#5b2a86]"
        >
          <MoreVertical className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          <DropdownMenuItem disabled={!canPublish} onSelect={() => setConfirming("publish")}>
            <span className="flex flex-col">
              {removed ? "Put back on store" : "Publish to store"}
              {!canPublish && <span className="text-xs text-[#6e6680]">Add an image in Edit first</span>}
            </span>
          </DropdownMenuItem>
          {canRemove && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setConfirming("remove")} className="text-[#b42318] focus:text-[#b42318]">
                Remove from store
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <OrderActionDialog
        trigger={null} open={confirming === "publish"} onOpenChange={close}
        title={removed ? "Put it back on the store?" : "Publish to the store?"}
        description={`Customers will see this name, image and description for ${rowLabel(row)}.`}
        confirm="Publish" busy="Publishing…" successMessage={publishedMessage(row.price, removed)}
        run={() => publishProductContent(row.sizeId, row.description, null, row.product === row.imsName ? "" : row.product)}
      />
      <OrderActionDialog
        trigger={null} open={confirming === "remove"} onOpenChange={close} tone="destructive"
        title="Remove from the store?"
        description={`Customers will no longer see or order ${rowLabel(row)}. Open Orders keep their items. Publish it again to put it back.`}
        confirm="Remove" busy="Removing…" successMessage="Removed from the store."
        run={() => removeFromStore(row.sizeId)}
      />
    </div>
  );
}
