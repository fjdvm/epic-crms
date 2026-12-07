"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Sparkles, RotateCcw, SendHorizontal, X } from "lucide-react";

import { AiMark } from "@/components/ui/ai-mark";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { safeHref } from "./links";

const ENDPOINT = "/api/dashboard/ai-insights/advisor";
const DRAFT_KEY = "creoms:advisor-draft";
const UNAVAILABLE = "The AI couldn't answer just now. Try again.";
const OFFLINE = "Couldn't reach CREOMS. Check your connection and try again.";
export const STARTERS = ["Best product right now", "What should I do next?", "Customers who stopped buying", "Stock running low", "Late orders"];

interface Turn { role: "user" | "assistant"; text: string }
type Status = { kind: "idle" } | { kind: "thinking" } | { kind: "streaming" } | { kind: "failed"; reason: string; retry: boolean };

function readDraft(): string {
  try { return sessionStorage.getItem(DRAFT_KEY) ?? ""; } catch { return ""; }
}
function saveDraft(text: string) {
  try { if (text) sessionStorage.setItem(DRAFT_KEY, text); else sessionStorage.removeItem(DRAFT_KEY); } catch { /* the draft is a convenience */ }
}

/** A Markdown column marked `---:` lines up on the right, as money and counts do elsewhere. */
const alignOf = (style: CSSProperties | undefined) => (style?.textAlign === "right" ? "right" : "left");

/** Markdown pieces drawn in the drawer's style; links outside the person's pages show as plain text, and images never load. */
function answerComponents(permittedPages: readonly string[]): Components {
  return {
    a: ({ href, children }) => {
      const safe = href ? safeHref(href, permittedPages) : null;
      return safe
        ? <Link href={safe} prefetch className="font-medium text-[#5b2a86] underline-offset-2 hover:underline">{children}</Link>
        : <span>{children}</span>;
    },
    p: ({ children }) => <p>{children}</p>,
    h1: ({ children }) => <p className="font-semibold">{children}</p>,
    h2: ({ children }) => <p className="font-semibold">{children}</p>,
    h3: ({ children }) => <p className="font-semibold">{children}</p>,
    h4: ({ children }) => <p className="font-semibold">{children}</p>,
    ul: ({ children }) => <ul className="ml-4 list-disc space-y-1">{children}</ul>,
    ol: ({ children }) => <ol className="ml-4 list-decimal space-y-1">{children}</ol>,
    strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
    // The shared Table, made compact for the drawer: no sticky header, smaller rows, long names wrap, numbers don't.
    table: ({ children }) => (
      <div className="overflow-x-auto rounded-lg border border-[#ece8f1] px-2">
        <Table className="whitespace-normal">{children}</Table>
      </div>
    ),
    thead: ({ children }) => <TableHeader>{children}</TableHeader>,
    tbody: ({ children }) => <TableBody>{children}</TableBody>,
    tr: ({ children }) => <TableRow>{children}</TableRow>,
    th: ({ children, style }) => <TableHead align={alignOf(style)} className="static whitespace-nowrap py-1.5 text-[11px]">{children}</TableHead>,
    td: ({ children, style }) => {
      const align = alignOf(style);
      return <TableCell align={align} className={cn("py-1.5 text-xs align-top", align === "right" && "whitespace-nowrap")}>{children}</TableCell>;
    },
  };
}

/** The AI's answer as Markdown (GitHub tables included), with safe links and no raw HTML or images. */
function Answer({ text, permittedPages }: { text: string; permittedPages: readonly string[] }) {
  const components = useMemo(() => answerComponents(permittedPages), [permittedPages]);
  // The model sometimes writes "•" bullets, which Markdown doesn't know.
  const markdown = text.replace(/^(\s*)•\s+/gm, "$1- ");
  return (
    <div className="space-y-2">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} disallowedElements={["img"]} unwrapDisallowed>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

/**
 * Copilot: a floating button on every CREOMS page that opens a chat drawer advising from the shop's own data. Advice only: it can't change anything or reach a customer.
 * The conversation lives for this visit; only an unsent draft is kept in the tab. No timers, no polling.
 */
export function CopilotDrawer({ permittedPages, initialLeft }: { permittedPages: readonly string[]; initialLeft: number }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [draft, setDraft] = useState("");
  const [left, setLeft] = useState(initialLeft);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement | null>(null);

  useEffect(() => { setDraft(readDraft()); }, []);
  useEffect(() => { bottom.current?.scrollIntoView?.({ block: "end" }); }, [turns, status]);
  useEffect(() => () => abort.current?.abort(), []);

  const busy = status.kind === "thinking" || status.kind === "streaming";
  const capped = left <= 0;

  async function refreshLeft() {
    try {
      const res = await fetch(ENDPOINT, { method: "GET", cache: "no-store" });
      const body = (await res.json().catch(() => null)) as { left?: unknown } | null;
      if (res.ok && typeof body?.left === "number") setLeft(body.left);
    } catch { /* the count from the answer's header stays */ }
  }

  async function send(conversation: Turn[]) {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setTurns(conversation);
    setStatus({ kind: "thinking" });
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST", signal: controller.signal,
        headers: { "content-type": "application/json", "x-creoms-ai-insight": "1" },
        body: JSON.stringify({ messages: conversation }),
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { reason?: string; scope?: string } | null;
        // A per-minute or burst limit passes; only the day's cap leaves no questions. The banner shows either way.
        const waitAMinute = res.status === 429 && (body?.scope === "ai_minute" || body?.scope === "burst");
        if (res.status === 429 && !waitAMinute) setLeft(0);
        setStatus({ kind: "failed", reason: body?.reason ?? UNAVAILABLE, retry: waitAMinute || (res.status !== 429 && res.status !== 403) });
        return;
      }
      const remaining = Number(res.headers.get("x-advisor-left"));
      if (Number.isFinite(remaining) && res.headers.get("x-advisor-left") !== null) setLeft(remaining);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setTurns([...conversation, { role: "assistant", text }]);
        setStatus({ kind: "streaming" });
      }
      text += decoder.decode();
      setTurns([...conversation, { role: "assistant", text }]);
      setStatus({ kind: "idle" });
      // The server gives a cut-off answer's question back; ask once for the real count (on this action, never on a timer).
      void refreshLeft();
    } catch {
      if (controller.signal.aborted) return;
      setStatus({ kind: "failed", reason: OFFLINE, retry: true });
    }
  }

  function ask(text: string) {
    const question = text.trim();
    if (!question || busy || capped) return;
    setDraft("");
    saveDraft("");
    void send([...turns.filter((t) => t.text), { role: "user", text: question }]);
  }

  function retry() {
    const lastUser = turns.findLastIndex((t) => t.role === "user");
    if (lastUser >= 0) void send(turns.slice(0, lastUser + 1));
  }

  function newChat() {
    abort.current?.abort();
    setTurns([]);
    setStatus({ kind: "idle" });
  }

  return (
    <>
      {!open && (
        <button type="button" aria-label="Copilot" title="Copilot" onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-40 flex size-12 items-center justify-center rounded-full bg-[#5b2a86] text-white shadow-lg shadow-[#5b2a86]/30 transition hover:bg-[#4a2270] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b794d6] focus-visible:ring-offset-2">
          <Sparkles className="size-5" aria-hidden />
        </button>
      )}
      <Sheet open={open} onOpenChange={(next) => { setOpen(next); if (!next) abort.current?.abort(); }}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[28rem]">
          <div className="flex flex-col gap-1 border-b border-[#f0edf4] px-5 pb-4 pt-5">
            <div className="flex items-center gap-2">
              <SheetClose asChild>
                <button type="button" aria-label="Close copilot" title="Close"
                  className="-ml-1 rounded-lg p-1 text-[#71717a] transition hover:bg-[#f5f0fa] hover:text-[#18181b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b794d6]">
                  <X className="size-4" aria-hidden />
                </button>
              </SheetClose>
              <SheetTitle className="flex items-center gap-1.5 text-base font-semibold text-[#18181b]"><AiMark size="md" />Copilot</SheetTitle>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f0fa] px-2 py-0.5 text-[11px] font-medium text-[#5b2a86]"><AiMark size="xs" />Advice only</span>
            </div>
            <SheetDescription className="text-xs text-[#71717a]">Advice from your shop&apos;s data. It can&apos;t change anything or message a customer.</SheetDescription>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 text-sm">
            {turns.length === 0 && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-[#71717a]">Ask about sales, products, customers, orders or tickets. Try one of these:</p>
                <div className="flex flex-wrap gap-2">
                  {STARTERS.map((s) => (
                    <button key={s} type="button" disabled={capped} onClick={() => ask(s)}
                      className="rounded-full border border-[#e6dcf0] bg-[#faf8fc] px-3 py-1 text-xs font-medium text-[#5b2a86] hover:bg-[#f5f0fa] disabled:opacity-50">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <Fragment key={i}>
                {t.role === "user"
                  ? <div data-turn="user" className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#5b2a86] px-3 py-2 text-white">{t.text}</div>
                  : <div data-turn="assistant" className="max-w-[95%] rounded-2xl rounded-bl-sm border border-[#ece8f1] bg-white px-3 py-2 text-[#18181b]"><p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[#5b2a86]"><AiMark size="xs" />Copilot</p><Answer text={t.text} permittedPages={permittedPages} /></div>}
              </Fragment>
            ))}
            {status.kind === "thinking" && (
              <div role="status" className="flex items-center gap-2 text-xs text-[#71717a]">
                <AiMark size="xs" className="animate-pulse" /> Thinking…
              </div>
            )}
            {status.kind === "failed" && (
              <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#fde2e2] bg-[#fff7f7] px-3 py-2 text-xs text-[#b91c1c]">
                <span>{status.reason}</span>
                {status.retry && (
                  <Button type="button" variant="outline" size="sm" onClick={retry} className="gap-1"><RotateCcw className="size-3" aria-hidden /> Retry</Button>
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>

          <div className="flex flex-col gap-2 border-t border-[#f0edf4] px-5 py-3">
            <div className="flex items-end gap-2">
              <textarea
                aria-label="Ask a question" rows={2} maxLength={2000} value={draft} disabled={capped}
                placeholder={capped ? "No questions left today" : "Ask about your shop…"}
                onChange={(e) => { setDraft(e.target.value); saveDraft(e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(draft); } }}
                className={cn("min-h-[2.5rem] flex-1 resize-none rounded-lg border border-[#e4e4e7] px-3 py-2 text-sm outline-none focus:border-[#b794d6]", capped && "bg-[#f4f4f5]")}
              />
              <Button type="button" size="icon" aria-label="Send" disabled={busy || capped || !draft.trim()} onClick={() => ask(draft)}>
                <SendHorizontal className="size-4" aria-hidden />
              </Button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]">
              <span>{left} {left === 1 ? "question" : "questions"} left today</span>
              <button type="button" onClick={newChat} disabled={turns.length === 0} className="font-medium text-[#5b2a86] hover:underline disabled:opacity-40">New chat</button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
