import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const readDeliveryRoute = vi.hoisted(() => vi.fn());
const readLalamoveDetails = vi.hoisted(() => vi.fn());
const loadDelivery = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/portal/staff", () => ({ requireModule: async () => ({ id: "s1", role: "Staff / Employee" }) }));
vi.mock("@/lib/tickets-db", () => ({ ticketsDatabase: () => ({}) }));
vi.mock("@/lib/gateway", () => ({ gatewayFileStorage: { viewUrl: async () => "https://files.example/photo" } }));
vi.mock("@/lib/storefront", () => ({ readDeliveryRoute, readLalamoveDetails }));
vi.mock("@/features/orders/delivery-detail", () => ({ loadDelivery }));
vi.mock("@/features/orders/delivery-detail-view", () => ({ DeliveryDetailView: () => null }));
vi.mock("@/features/orders/background-refresh", () => ({ BackgroundRefresh: () => null }));

import DeliveryPage from "@/app/(app)/delivery/[id]/page";
import { DeliveryDetailView } from "@/features/orders/delivery-detail-view";

const road = { line: [[14.56, 121.16], [14.57, 121.08]] as [number, number][], distanceMeters: 9000, durationSeconds: 900, approximate: false };

/** Renders the page's server components down to the DeliveryDetailView it shows once loaded, and returns its props. */
async function detailProps(): Promise<Record<string, unknown>> {
  const page: ReactNode = await DeliveryPage({ params: Promise.resolve({ id: "5123" }) } as never);
  const find = async (value: ReactNode): Promise<Record<string, unknown> | null> => {
    if (Array.isArray(value)) {
      for (const child of value) { const found = await find(child); if (found) return found; }
      return null;
    }
    if (!isValidElement(value)) return null;
    const element = value as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
    if (element.type === DeliveryDetailView && (element.props as { live?: unknown }).live !== undefined) return element.props;
    // Only the page's async server components (LiveDelivery) are called; client components are never run here.
    if (typeof element.type === "function" && element.type.constructor.name === "AsyncFunction") {
      return find(await (element.type as (props: unknown) => ReactNode | Promise<ReactNode>)(element.props));
    }
    return find(element.props.children);
  };
  const found = await find(page);
  if (!found) throw new Error("No loaded DeliveryDetailView");
  return found;
}

describe("the Delivery page's road route (#842)", () => {
  beforeEach(() => {
    readDeliveryRoute.mockReset().mockResolvedValue(road);
    readLalamoveDetails.mockReset();
  });

  it("asks the storefront for the shop-to-pin road route of a delivered manual (Grab) booking", async () => {
    loadDelivery.mockResolvedValue({ id: 5123, status: "delivered", booking: null, dropOff: { lat: 14.57, lng: 121.08 }, deliveryPhotoFileId: null });
    const props = await detailProps();
    expect(readDeliveryRoute).toHaveBeenCalledWith(5123);
    expect(props.route).toEqual(road);
  });

  it("asks for it while a manual booking is on its way", async () => {
    loadDelivery.mockResolvedValue({ id: 5123, status: "dispatched", booking: null, dropOff: { lat: 14.57, lng: 121.08 }, deliveryPhotoFileId: null });
    expect((await detailProps()).route).toEqual(road);
  });
});
