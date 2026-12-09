import { CLICKABLE_ROW } from "@/components/shared/row-link";
import { SentimentBadge } from "@/features/feedback/sentiment-badge";

import { formatDate } from "./format";
import { StarRating } from "./star-rating";
import { TabCard } from "./tab-card";
import { orderAnchor, type CustomerOrder } from "./orders";
import { EmptyState } from "@/components/shared/empty-state";

export function FeedbackTab({
  orders,
  onOpenOrder,
}: {
  orders: CustomerOrder[];
  onOpenOrder: (orderId: number) => void;
}) {
  const entries = orders.flatMap((o) => (o.feedback ? [{ order: o, feedback: o.feedback }] : []));

  if (entries.length === 0) {
    return (
      <TabCard title="Feedback">
        <EmptyState bare title="This customer has given no feedback yet." />
      </TabCard>
    );
  }

  return (
    <TabCard title="Feedback">
      <ul className="divide-y divide-border-subtle">
        {entries.map(({ order: o, feedback }) => (
          <li key={o.id} className={`${CLICKABLE_ROW} space-y-1 py-3 first:pt-0 last:pb-0`}>
            <div className="flex items-center justify-between gap-2">
              <a
                href={`#${orderAnchor(o.id)}`}
                onClick={(e) => {
                  e.preventDefault();
                  onOpenOrder(o.id);
                }}
                className="text-sm font-medium text-primary hover:underline after:absolute after:inset-0 after:content-['']"
              >
                Order #{o.id}
              </a>
              <span className="flex items-center gap-2">
                <SentimentBadge sentiment={feedback.sentiment} />
                <span className="text-xs text-muted-foreground">{formatDate(o.createdAt)}</span>
              </span>
            </div>
            {o.lines.length > 0 && (
              <p className="text-xs text-muted-foreground">{[...new Set(o.lines.map((l) => l.product))].join(", ")}</p>
            )}
            <StarRating rating={feedback.rating} />
            {/* The Customer's words in a box of their own, as a comment. */}
            {feedback.comment && <p data-testid="feedback-comment" tabIndex={0} className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[#e6e1ee] bg-[#faf9fc] px-3 py-2.5 text-sm text-foreground">{feedback.comment}</p>}
          </li>
        ))}
      </ul>
    </TabCard>
  );
}
