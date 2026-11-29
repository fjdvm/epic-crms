"use client";

import { useParams } from "next/navigation";
import { BackButton } from "@/components/shared/back-button";

/** The Failed delivery skeleton's Back button: the same Order link the page shows, read from the URL. */
export function FailedDeliveryBack() {
  const { id } = useParams<{ id: string }>();
  return <BackButton href={`/orders/${id}`} label={`Order #${id}`} />;
}
