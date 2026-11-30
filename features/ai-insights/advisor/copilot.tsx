import { Suspense } from "react";
import { Sparkles } from "lucide-react";

import { crmsDatabase } from "@/lib/crms-db";
import type { Staff } from "@/lib/portal/client";
import { AI_INSIGHTS_PAGE } from "@/lib/portal/pages";

import { CopilotDrawer } from "./drawer";
import { ADVISOR_DAILY_CAP, questionsLeftToday } from "./log";

async function LoadedCopilot({ staff, permittedPages }: { staff: Staff; permittedPages: readonly string[] }) {
  const left = await questionsLeftToday(crmsDatabase(), staff.id).catch(() => ADVISOR_DAILY_CAP);
  return <CopilotDrawer permittedPages={permittedPages} initialLeft={left} />;
}

/** The dimmed circle that holds the corner while today's questions left load. */
export function CopilotPlaceholder() {
  return (
    <span aria-hidden className="fixed bottom-6 right-6 z-40 flex size-12 items-center justify-center rounded-full bg-[#5b2a86] text-white opacity-60 shadow-lg">
      <Sparkles className="size-5" />
    </span>
  );
}

/**
 * Copilot, the floating advisor on every CREOMS page, for whoever may open AI insights (Staff and Manager-level Roles
 * alike since 2026-11-30). The circle shows at once; the advisor route checks access again on every question.
 */
export function Copilot({ staff, permittedPages }: { staff: Staff; permittedPages: readonly string[] }) {
  if (!permittedPages.includes(AI_INSIGHTS_PAGE)) return null;
  return (
    <Suspense fallback={<CopilotPlaceholder />}>
      <LoadedCopilot staff={staff} permittedPages={permittedPages} />
    </Suspense>
  );
}
