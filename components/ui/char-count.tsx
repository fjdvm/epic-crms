import { cn } from "@/lib/utils";

/**
 * "0/200": how many characters a text field holds out of its limit. Put it under (or beside) a field
 * that carries the same `maxLength`, and point the field's `aria-describedby` at its id. It turns red at the limit.
 */
export function CharCount({ value, max, id, className, unicode = false }: {
  value: string;
  max: number;
  id?: string;
  className?: string;
  /** Count each character (an emoji is one) instead of UTF-16 units, for a field whose server counts that way. */
  unicode?: boolean;
}) {
  const used = unicode ? Array.from(value).length : value.length;

  return (
    <span
      id={id}
      className={cn("block shrink-0 text-right text-xs tabular-nums text-[#a1a1aa]", used >= max && "text-destructive", className)}
    >
      {used.toLocaleString("en-US")}/{max.toLocaleString("en-US")}
    </span>
  );
}
