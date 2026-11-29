import { redirect } from "next/navigation";

import { AI_INSIGHTS_PAGE } from "@/lib/portal/pages";
import { FEEDBACK_MODULE } from "@/lib/portal/config";
import { requireModule } from "@/lib/portal/staff";

/**
 * The Feedback page was folded into AI insights. The path stays because it stands for the Feedback area in the page
 * list (the bell, Needs attention and `/` read it), so old links land on the Feedback cards. Feedback is a Manager-only
 * area of Overview: the access check refuses Staff.
 */
export default async function FeedbackPage() {
  await requireModule(FEEDBACK_MODULE);
  redirect(`${AI_INSIGHTS_PAGE}?category=feedback`);
}
