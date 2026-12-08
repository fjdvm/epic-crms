"use client";

import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackedFetch } from "@/lib/loading-bar/store";

import type { ReportKind } from "./catalog";

const CARD = "rounded-xl border border-[#e4e4e7] bg-white";

/** Starts the browser's download of a fetched PDF. */
function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Settings › Reports: pick From and To (Philippine dates, both included), then click one or more reports; each downloads
 * its own printable PDF for those dates. A download waits for the server (a spinner at once), and a refusal says why.
 */
export function ReportsPanel({ reports, today, defaultFrom }: { reports: ReportKind[]; today: string; defaultFrom: string }) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const problem = !from || !to ? "Pick a From and a To date." : from > to ? "From must be on or before To." : to > today ? "To cannot be after today." : null;

  async function download(report: ReportKind) {
    setBusy((current) => new Set(current).add(report.id));
    setErrors(({ [report.id]: _gone, ...rest }) => rest);
    try {
      const response = await trackedFetch(`/api/reports/${report.id}?${new URLSearchParams({ from, to })}`);
      if (!response.ok || !response.headers.get("content-type")?.startsWith("application/pdf")) {
        const reason = (await response.text().catch(() => "")).trim();
        throw new Error(reason && reason.length < 200 ? reason : `The ${report.label} report could not be made. Please try again.`);
      }
      save(await response.blob(), response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `${report.id}-${from}-to-${to}.pdf`);
    } catch (error) {
      setErrors((current) => ({ ...current, [report.id]: error instanceof Error && error.message ? error.message : `The ${report.label} report could not be made. Please try again.` }));
    } finally {
      setBusy((current) => { const next = new Set(current); next.delete(report.id); return next; });
    }
  }

  return (
    <div className="space-y-4">
      <div className={`${CARD} flex flex-wrap items-end gap-4 p-5`}>
        <div className="space-y-1.5">
          <Label htmlFor="report-from" className="text-[13px] font-medium text-foreground">From</Label>
          <Input id="report-from" type="date" value={from} max={today} onChange={(event) => setFrom(event.target.value)} className="w-44" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="report-to" className="text-[13px] font-medium text-foreground">To</Label>
          <Input id="report-to" type="date" value={to} max={today} onChange={(event) => setTo(event.target.value)} className="w-44" />
        </div>
        <p className={`pb-2 text-sm ${problem ? "text-destructive" : "text-[#6e6680]"}`} role={problem ? "alert" : undefined}>
          {problem ?? "Both dates are included, in Philippine time. Click a report to download it; click several to get each."}
        </p>
      </div>
      <ul className="grid grid-cols-3 gap-4">
        {reports.map((report) => {
          const working = busy.has(report.id);
          return (
            <li key={report.id} className={`${CARD} flex flex-col gap-3 p-5`}>
              <div className="flex-1 space-y-1">
                <h3 className="text-[15px] font-semibold text-[#1f1a2e]">{report.label}</h3>
                <p className="text-sm text-[#6e6680]">{report.description}</p>
              </div>
              <button
                type="button"
                onClick={() => download(report)}
                disabled={working || problem !== null}
                aria-busy={working}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#e4e4e7] bg-white px-3.5 py-2 text-sm font-medium text-[#18181b] hover:bg-[#f4f1f8] disabled:opacity-60"
              >
                {working ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : <Download aria-hidden className="size-4" />}
                {working ? "Preparing…" : `Download ${report.label}`}
              </button>
              {errors[report.id] && <p role="alert" className="text-sm text-destructive">{errors[report.id]}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
