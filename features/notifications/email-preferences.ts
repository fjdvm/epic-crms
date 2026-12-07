import type postgres from "postgres";

import { pages } from "@/lib/portal/pages";
import { shopRole } from "@/lib/portal/roles";

import { EMAIL_CATEGORIES, type EmailCategory, type EmailHolder } from "./email-categories";

/** The categories this person has muted; every other category is on. */
export async function loadMutedCategories(sql: postgres.Sql, userId: string): Promise<EmailCategory[]> {
  const rows = await sql<{ category: EmailCategory }[]>`select category from crms.email_preferences where user_id = ${userId} and muted`;
  return rows.map((row) => row.category);
}

export async function saveEmailPreference(sql: postgres.Sql, userId: string, category: EmailCategory, muted: boolean): Promise<void> {
  await sql`insert into crms.email_preferences (user_id, category, muted) values (${userId}, ${category}, ${muted})
    on conflict (user_id, category) do update set muted = excluded.muted, updated_at = now()`;
}

/** The person as the categories see them, from the pages the Portal lets them open. */
export function emailHolder(role: string, permittedPages: readonly string[]): EmailHolder {
  const modules = [...new Set(pages.filter((page) => permittedPages.includes(page.href)).map((page) => page.module))];
  return { modules, manager: shopRole(role) === "manager" };
}

/** The categories the page shows this person: only those whose Module they hold. */
export function shownCategories(holder: EmailHolder): EmailCategory[] {
  return EMAIL_CATEGORIES.filter((category) => category.shownTo(holder)).map((category) => category.id);
}
