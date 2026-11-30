"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** A small copy button beside an id, like Xendit's. Copying never touches the network. */
export function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }, () => undefined);
      }}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[#5b2a86] hover:bg-[#efe6f8]"
    >
      {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
    </button>
  );
}
