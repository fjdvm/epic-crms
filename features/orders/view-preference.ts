/**
 * Orders and Delivery each remember whether the user last chose the list or the card view, in a cookie, so
 * coming back to the page (from the sidebar, a back link or a reload) opens the same view. A `view` in the URL
 * always wins; the cookie only fills in when the URL leaves it out.
 */
export type PageView = "list" | "cards";
export type ViewPage = "orders" | "delivery";

export const VIEW_COOKIES: Record<ViewPage, string> = {
  orders: "creoms-orders-view",
  delivery: "creoms-delivery-view",
};

/** A year: the choice lasts until the user picks the other view. */
export const VIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isPageView(value: unknown): value is PageView {
  return value === "list" || value === "cards";
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The URL's `view` when it names one, else the remembered one, else the list. */
export function resolveView(url: string | string[] | undefined, remembered: string | undefined): PageView {
  const asked = first(url);
  if (isPageView(asked)) return asked;
  return isPageView(remembered) ? remembered : "list";
}

/** The cookie as `document.cookie` takes it. */
export function viewCookie(page: ViewPage, view: PageView): string {
  return `${VIEW_COOKIES[page]}=${view}; path=/; max-age=${VIEW_COOKIE_MAX_AGE}; samesite=lax`;
}
