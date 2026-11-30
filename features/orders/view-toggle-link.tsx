"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { rememberView } from "./remember-view";
import { viewCookie, type PageView, type ViewPage } from "./view-preference";

/** A List / Card view link that remembers the choice, so the page opens in this view next time. */
export function ViewToggleLink({ page, view, onClick, ...props }: ComponentProps<typeof Link> & { page: ViewPage; view: PageView }) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);
        // Written at once, so the page this link opens already renders in the chosen view.
        document.cookie = viewCookie(page, view);
        rememberView(page, view).catch(() => {
          // Only the browser cache clear is lost; the cookie above still holds the choice.
        });
      }}
    />
  );
}
