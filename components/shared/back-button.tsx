"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { hasInAppHistory } from "@/lib/navigation/in-app-history";
import { cn } from "@/lib/utils";

interface BackButtonProps {
  /** The parent page, opened when there is no CREOMS page to go back to. Prefetched. */
  href: string;
  /** The parent page's name, e.g. "Orders" or "Order #123". */
  label: string;
}

/**
 * The one Back control for detail pages and sub-pages, placed first in the page column above the title.
 * It goes back to the previous CREOMS page when there is one, keeping that page's filters; otherwise it opens `href`.
 */
export function BackButton({ href, label }: BackButtonProps) {
  const router = useRouter();
  return (
    <Link
      href={href}
      prefetch
      aria-label={`Back to ${label}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        if (!hasInAppHistory()) return;
        e.preventDefault();
        router.back();
      }}
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-2 w-fit shrink-0 self-start gap-1")}
    >
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </Link>
  );
}
