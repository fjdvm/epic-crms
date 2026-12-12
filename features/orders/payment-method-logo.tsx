import { Banknote, CircleHelp, CreditCard, Landmark, type LucideIcon, QrCode } from "lucide-react";

import { cn } from "@/lib/utils";

import type { LedgerMethod } from "./transactions-ledger";

/** For a method with no logo of its own: cash, an unlisted bank or card, or something unknown. */
const ICONS: Partial<Record<LedgerMethod, LucideIcon>> = { qrph: QrCode, cod: Banknote, bank: Landmark, card: CreditCard };

/**
 * A payment method as a row shows it: the brand's own mark (from `public/assets/payment-methods/`) and its name.
 * The image is decorative; the name beside it is what screen readers read.
 */
export function PaymentMethodLogo({ method, logo, label, className }: {
  method: LedgerMethod; logo: string | null; label: string; className?: string;
}) {
  const Icon = ICONS[method] ?? CircleHelp;
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)}>
      {logo ? (
        // A 64 px PNG shown at 20 px, so it stays sharp on high-density screens; next/image adds nothing at this size.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/assets/payment-methods/${logo}.png`} alt="" width={20} height={20} data-logo={logo}
          className="size-5 shrink-0 rounded-[5px] object-contain" />
      ) : (
        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-[#f3f0f7] text-[#6e6680]">
          <Icon className="size-3.5" />
        </span>
      )}
      <span className="truncate">{label}</span>
    </span>
  );
}
