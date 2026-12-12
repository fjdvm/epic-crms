import { NextResponse } from "next/server";

import { crmsDatabase } from "@/lib/crms-db";
import { database } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Readiness: answers 200 once both databases CREOMS needs (the shared storefront database and its own `crms` schema)
 * are configured, so a deploy with a missing database URL never takes traffic. It never queries them: Azure probes
 * this every 10 seconds, and a query each time kept the free Neon database from ever sleeping, which used up its
 * monthly compute (2026-12-12). A database outage now leaves the app serving, with each page saying what it could
 * not read, instead of the whole site going dark. Liveness stays in /api/health. The failure reason is never sent.
 */
export async function GET() {
  try {
    // Creating a client checks its URL without connecting; postgres.js connects on the first query.
    database();
    crmsDatabase();

    return NextResponse.json({ status: "ready" });
  } catch (error) {
    console.error("CREOMS is not ready: a database is not configured", error);

    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
}
