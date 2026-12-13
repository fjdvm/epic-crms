"use client";

import { EllipsisVertical } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useClaim } from "./claim";
import { useComposerMode } from "./composer-mode";
import { EscalateDialog } from "./escalate-ui";
import { ReassignTicketDialog } from "./reassign-dialog";
import { useHold } from "./hold";

/**
 * The chat's vertical ⋯ menu: Internal note (any Staff member, inside a `ComposerModeProvider`), the Claimer's
 * Release, Reassign (down to Staff) for a Manager-level person on any held chat, and Escalate (up to the Managers) for
 * the Claimer or a Manager-level person on a chat someone holds. Needs the Claim and Hold
 * providers.
 */
export function TicketMoreMenu({ ticketId, canEscalate, manager = false }: { ticketId: number; canEscalate: boolean; manager?: boolean }) {
  const { claimer, isClaimer, escalation, pending, release } = useClaim();
  const { status } = useHold();
  const [escalating, setEscalating] = useState(false);
  const [reassigning, setReassigning] = useState(false);
  const active = status !== "completed" && !escalation;
  const mayRelease = active && isClaimer;
  const mayEscalate = active && canEscalate && (isClaimer || (manager && claimer !== null));
  // A Manager-level person hands any held chat, their own included, down to a Staff member.
  const mayReassign = status !== "completed" && manager && claimer !== null;
  const composer = useComposerMode();

  return (
    <>
      {(mayRelease || mayEscalate || mayReassign || composer) && (
        // Not modal, so choosing Escalate hands focus to its dialog without leaving the page unclickable.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="More actions"
            className="flex size-[37px] shrink-0 items-center justify-center rounded-lg border border-[#e6e1ee] bg-white text-[#1f1a2e]"
          >
            <EllipsisVertical aria-hidden className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {composer && (
              <DropdownMenuItem onSelect={() => composer.setNoting(true)}>Internal note</DropdownMenuItem>
            )}
            {mayRelease && (
              <DropdownMenuItem disabled={pending} onSelect={release}>
                Release
              </DropdownMenuItem>
            )}
            {mayReassign && <DropdownMenuItem disabled={pending} onSelect={() => setReassigning(true)}>Reassign</DropdownMenuItem>}
            {mayEscalate && <DropdownMenuItem onSelect={() => setEscalating(true)}>Escalate</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <EscalateDialog ticketId={ticketId} controlled={{ open: escalating, onOpenChange: setEscalating }} />
      {manager && <ReassignTicketDialog ticketId={ticketId} controlled={{ open: reassigning, onOpenChange: setReassigning }} />}
    </>
  );
}
