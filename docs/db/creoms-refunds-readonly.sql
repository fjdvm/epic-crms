-- Refunds sent through Xendit (storefront `order_refunds`, 2026-11-30). CREOMS reads them to stop a Return being refunded
-- twice (once through Xendit, once by hand). Run once on production, as the table owner, after the storefront migration 0073:
GRANT SELECT ON public.order_refunds TO creoms_readonly;
-- Without it the hand-refund guard cannot see a Xendit refund; Transactions still lists refunds through the storefront API.
