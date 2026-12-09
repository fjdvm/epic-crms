-- Additive migration (2026-12-09). Run as creoms_writer (owner of crms); no storefront writes. Safe to re-run.
-- Cart limit: the most of one item (one product Size) a Customer can put in their Cart. Default 10, the storefront's old fixed cap.
-- The storefront reads this column fresh (lib/orders/cart-limit.ts) and uses 10 when it is missing. A Cart line already above a
-- lowered limit is not cut down: the Customer is asked to lower it before checking out.
BEGIN;
ALTER TABLE crms.delivery_settings
  ADD COLUMN IF NOT EXISTS cart_line_quantity_limit integer NOT NULL DEFAULT 10
    CHECK (cart_line_quantity_limit >= 1 AND cart_line_quantity_limit <= 99);
COMMIT;
