"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { onStaffTabChange } from "@/lib/live/tab-sync";
import { offerRefreshIfStale } from "@/lib/stale-build";

import { staffOrdersLiveUrl } from "./live-actions";

export type StaffTopic = "orders" | "tickets" | "customers";

/**
 * A page catches up on connect and refreshes only when the Staff socket signals a change to one of its lists:
 * Orders and Returns by default, or the Tickets or Customers list. Signals carry no data; the page rereads its own.
 * Mounted once in the app layout for every list, so every module (approvals and the dashboard included) stays current,
 * and another tab of the same browser that changed something refreshes this one at once.
 */
export const ALL_STAFF_TOPICS: StaffTopic[] = ["orders", "tickets", "customers"];

export function BackgroundRefresh({ topics = ["orders"] }: { topics?: StaffTopic[] }) {
  const wanted = topics.map((topic) => `${topic}.changed`).sort().join(" ");
  const router = useRouter();
  const refresh = useRef(router.refresh);
  useEffect(() => { refresh.current = router.refresh; });
  useEffect(() => onStaffTabChange(() => refresh.current()), []);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const reconnect = () => {
      if (stopped) return;
      const ceiling = Math.min(30_000, 1_000 * 2 ** Math.min(attempts++, 5));
      retry = setTimeout(connect, ceiling * (0.5 + Math.random() * 0.5));
    };
    const connect = async () => {
      retry = undefined;
      let url: string | null = null;
      try { url = await staffOrdersLiveUrl(); }
      catch (error) {
        // A tab from before a deploy can never get an address from the new server: offer the refresh and stop retrying.
        if (offerRefreshIfStale(error)) return;
        console.error("Staff Orders connection could not be issued", error);
      }
      if (stopped) return;
      if (!url) return reconnect();
      let ws: WebSocket;
      try { ws = new WebSocket(url); }
      catch { return reconnect(); }
      socket = ws;
      let openedAt = Infinity;
      ws.onopen = () => {
        openedAt = Date.now();
        refresh.current();
      };
      ws.onmessage = ({ data }) => {
        try {
          const { type } = JSON.parse(data);
          if (typeof type === "string" && wanted.split(" ").includes(type)) refresh.current();
        } catch { /* Ignore frames outside the Staff signal contract. */ }
      };
      ws.onclose = () => {
        if (socket !== ws) return;
        socket = undefined;
        if (Date.now() - openedAt >= 10_000) attempts = 0;
        reconnect();
      };
    };
    void connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = null;
        socket.close();
      }
    };
  }, [wanted]);
  return null;
}
