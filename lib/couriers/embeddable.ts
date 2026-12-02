const EMBEDDABLE_HOSTS = ["lalamove.com", "grab.com"];

/**
 * A courier's own https tracking page that may be shown inside CREOMS (owner's decision, 2026-12-02, #842): Lalamove's
 * live page is the only real-time rider position, since Lalamove pushes none and CREOMS never polls. Any other link
 * (another host, plain http, a link with credentials) returns null and only opens in a new tab.
 */
export function embeddableTrackingUrl(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    return EMBEDDABLE_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)) ? url.toString() : null;
  } catch {
    return null;
  }
}
