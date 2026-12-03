import { AiMark } from "@/components/ui/ai-mark";

/** The purple "From order assistant" tag used on handed-off Tickets. */
export function SourceTag() {
  return (
    <span className="inline-flex items-center gap-[5px] rounded-full bg-[#f3e8ff] py-[3px] pl-[7px] pr-[10px] text-xs font-medium whitespace-nowrap text-[#7c3aed]">
      <AiMark size="xs" className="text-current" />
      From order assistant
    </span>
  );
}
