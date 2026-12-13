/** A short rounded bar under a ranked row: its figure against the top of the ranking. */
export function RowBar({ share }: { share: number }) {
  return (
    <span className="block h-2 w-full overflow-hidden rounded-[4px] bg-[#f1f1f3]" aria-hidden>
      {share > 0 && <span className="block h-full rounded-[4px] bg-[#257de0]" style={{ width: `${Math.max(Math.round(share * 100), 3)}%` }} />}
    </span>
  );
}
