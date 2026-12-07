/**
 * SQL, true when the Order's latest Lalamove booking (made in the app) is still out and not failed: Lalamove marks it
 * delivered itself (owner's decision, 2026-12-06), and Staff may also mark it by hand, its share link offered as the
 * proof (owner's decision, 2026-12-08). `o` is the orders alias.
 * Kept apart from the Order modules, which also reach the browser, so the board and the Order queries share it.
 */
export function lalamoveLiveSql(o: string): string {
  if (!/^[a-z]$/.test(o)) throw new Error("Invalid alias");
  return `(${o}.courier = 'Lalamove' and exists (select 1 from (select lb.id, lb.status from public.order_lalamove_bookings lb where lb.order_id = ${o}.id order by lb.created_at desc limit 1) lb
    where lb.status not in ('CANCELED', 'REJECTED', 'EXPIRED')
      and not exists (select 1 from public.failed_deliveries lf where lf.order_id = ${o}.id and to_jsonb(lf)->>'lalamove_booking_id' = lb.id)))`;
}
