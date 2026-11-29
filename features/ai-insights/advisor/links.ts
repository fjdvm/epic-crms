/**
 * A link the AI wrote, kept only when it goes to a CREOMS page this person may open: a path on this site under one of
 * their permitted pages. Anything else (another site, `//host`, `javascript:`, a page they can't open) becomes null and
 * is shown as plain text.
 */
export function safeHref(href: string, permittedPages: readonly string[]): string | null {
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\s\\]/.test(trimmed)) return null;
  const path = trimmed.split(/[?#]/)[0];
  // A dot segment, plain or encoded, could resolve outside the page it starts with.
  if (/(^|\/)(\.|%2e){1,2}(\/|$)/i.test(path)) return null;
  return permittedPages.some((page) => path === page || path.startsWith(`${page}/`)) ? trimmed : null;
}
