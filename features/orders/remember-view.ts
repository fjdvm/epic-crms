"use server";

import { cookies } from "next/headers";

import { isPageView, VIEW_COOKIE_MAX_AGE, VIEW_COOKIES, type PageView, type ViewPage } from "./view-preference";

/**
 * Saves the chosen view on the server too. The toggle has already written the cookie in the browser, so the
 * page it opens renders the right view; setting it here also clears the browser's cache of pages already seen,
 * so an earlier visit to `/orders` in the other view is not shown again from that cache.
 */
export async function rememberView(page: ViewPage, view: PageView): Promise<void> {
  if (!(page in VIEW_COOKIES) || !isPageView(view)) return;
  (await cookies()).set(VIEW_COOKIES[page], view, { path: "/", maxAge: VIEW_COOKIE_MAX_AGE, sameSite: "lax" });
}
