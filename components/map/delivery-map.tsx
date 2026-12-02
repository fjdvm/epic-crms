"use client";

import "leaflet/dist/leaflet.css";

import type { Map as LeafletMap } from "leaflet";
import { useEffect, useRef } from "react";

import { PIN_COLORS } from "./pin-colors";

export type MapPoint = { lat: number; lng: number };
export type DeliveryMapPins = {
  pickup: MapPoint | null; dropOff: MapPoint | null; rider: MapPoint | null;
  /** The road route from the storefront (#842); a straight dashed line is drawn when there is none or it is approximate. */
  route?: { line: [number, number][]; approximate: boolean } | null;
};

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const dot = (color: string, size = 18) =>
  `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></span>`;

/**
 * The delivery on a map: the shop (pickup), the Customer's checkout pin (drop-off), for a Lalamove booking the rider's
 * last reported position, and the route along the roads (#842). Read-only; the map is built once per set of pins and never
 * fetches anything on its own.
 */
export function DeliveryMap({ pins, label }: { pins: DeliveryMapPins; label: string }) {
  const container = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(pins);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | undefined;
    const current: DeliveryMapPins = JSON.parse(key);
    void import("leaflet").then((L) => {
      if (cancelled || !container.current) return;
      map = L.map(container.current, { scrollWheelZoom: false });
      L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
      const points: [number, number][] = [];
      const add = (point: MapPoint | null, color: string, title: string, size?: number) => {
        if (!point) return;
        points.push([point.lat, point.lng]);
        L.marker([point.lat, point.lng], {
          title, keyboard: true,
          icon: L.divIcon({ html: dot(color, size), className: "", iconSize: [size ?? 18, size ?? 18], iconAnchor: [(size ?? 18) / 2, (size ?? 18) / 2] }),
        }).bindTooltip(title).addTo(map!);
      };
      add(current.pickup, PIN_COLORS.pickup, "Shop (pickup)");
      add(current.dropOff, PIN_COLORS.dropOff, "Customer (drop-off)");
      add(current.rider, PIN_COLORS.rider, "Rider", 22);
      if (current.route && current.route.line.length > 1) {
        L.polyline(current.route.line, current.route.approximate
          ? { color: "#5b2a86", weight: 2, dashArray: "6 6", opacity: 0.6 }
          : { color: "#5b2a86", weight: 4, opacity: 0.8 }).addTo(map);
        points.push(...current.route.line);
      } else if (current.pickup && current.dropOff) {
        L.polyline([[current.pickup.lat, current.pickup.lng], [current.dropOff.lat, current.dropOff.lng]], { color: "#5b2a86", weight: 2, dashArray: "6 6", opacity: 0.6 }).addTo(map);
      }
      if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
      else if (points.length === 1) map.setView(points[0], 15);
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [key]);

  return <div ref={container} role="img" aria-label={label} className="relative z-0 h-full min-h-[320px] w-full rounded-xl border border-[#e6e1ee] bg-[#efebf4]" />;
}
