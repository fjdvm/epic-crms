"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useOptimistic, useState } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";

import { StatusTabs } from "@/components/shared/status-tabs";
import { Skeleton } from "@/components/ui/skeleton";

import type { Stage } from "./rules";

export interface StageTab {
  /** Undefined is All. */
  stage?: Stage;
  label: string;
  count: number;
  href: string;
}

/** A cached Stage settles within this; only a load that takes longer is worth a skeleton. */
const SKELETON_DELAY_MS = 150;

const PendingContext = createContext(false);

/** Lets a tab click highlight at once and the list show a skeleton until the new data arrives. */
export function StageNavigation({
  tabs,
  activeStage,
  children,
}: {
  tabs: StageTab[];
  activeStage?: Stage;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTrackedTransition();
  const [optimisticStage, setOptimisticStage] = useOptimistic(activeStage);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!pending) return;

    const timer = setTimeout(() => setSlow(true), SKELETON_DELAY_MS);

    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);

  const select = (stage: Stage | undefined, href: string) => {
    startTransition(() => {
      setOptimisticStage(stage);
      router.push(href);
    });
  };

  return (
    <PendingContext.Provider value={pending && slow}>
      <StageTabs tabs={tabs} active={optimisticStage} select={select} />
      {children}
    </PendingContext.Provider>
  );
}

function StageTabs({
  tabs,
  active,
  select,
}: {
  tabs: StageTab[];
  active?: Stage;
  select: (stage: Stage | undefined, href: string) => void;
}) {
  return (
    <StatusTabs
      label="Stage"
      active={active ?? "all"}
      tabs={tabs.map((tab) => ({ key: tab.stage ?? "all", label: tab.label, count: tab.count, href: tab.href }))}
      onLinkClick={(item, event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        select(item.key === "all" ? undefined : (item.key as Stage), item.href!);
      }}
    />
  );
}

/** Shows the skeleton in place of the list while a tab's data is loading. */
export function PendingList({ children }: { children: React.ReactNode }) {
  const pending = useContext(PendingContext);

  if (!pending) return children;

  return (
    <div role="status" aria-label="Loading customers" className="space-y-2">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}
