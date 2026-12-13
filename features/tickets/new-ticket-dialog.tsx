"use client";

import { TEXTAREA } from "@/components/ui/textarea";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useTrackedTransition } from "@/hooks/use-loading-bar";
import { toast } from "sonner";

import { CharCount } from "@/components/ui/char-count";
import { Combobox } from "@/components/ui/combobox";
import { FieldError, invalidProps } from "@/components/ui/field-error";
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { requiredMark } from "@/lib/required";
import { cn } from "@/lib/utils";

import { uploadFile } from "@/features/files/client";
import type { FileFailure, ReadyFile } from "@/features/files/policy";
import { openNewTicket, type OpenTicketOutcome } from "./actions";
import { findCustomerOrders, findCustomers } from "./ticket-choices-client";
import { IMAGE_REFUSALS, MAX_IMAGE_BYTES } from "./attachments";
import type { CustomerChoice, OrderChoice } from "./new-ticket";
import { PRIORITY_LABELS } from "./pill";
import { MESSAGE_MAX, SUBJECT_MAX, TICKET_CATEGORIES, TICKET_PRIORITIES, type TicketCategory, type TicketPriority } from "./tickets";

type Field = "subject" | "customer" | "category" | "priority" | "description";
/** Refusals that belong to one field are shown under it; the rest are a toast. */
const FIELD_OF: Partial<Record<Exclude<OpenTicketOutcome, { ok: true }>["reason"], Field>> = {
  "empty-subject": "subject",
  "subject-too-long": "subject",
  "unknown-customer": "customer",
  "invalid-category": "category",
  "invalid-priority": "priority",
  "empty-message": "description",
  "message-too-long": "description",
};

const REASONS: Record<Exclude<OpenTicketOutcome, { ok: true }>["reason"], string> = {
  "empty-subject": "Give the Ticket a subject.",
  "subject-too-long": "Keep the subject to 200 characters or fewer.",
  "message-too-long": "Keep the description to 5,000 characters or fewer.",
  "invalid-priority": "Choose a Priority.",
  "invalid-category": "Choose a Category.",
  "empty-message": "Write a description, so the Customer has something to read.",
  "unknown-customer": "Choose a Customer from the search results.",
  "order-not-theirs": "That Order does not belong to this Customer.",
  ...IMAGE_REFUSALS,
  "invalid-attachment": "That attachment is invalid or expired. Attach the file again.",
  "storage-unavailable": "CREOMS could not store that image. Try again in a moment.",
  "read-only": "Your Role can only view shop work.",
  unavailable: "CREOMS could not open that Ticket. Try again in a moment.",
};

export interface NewTicketActions {
  findCustomers: (term: string, signal?: AbortSignal) => Promise<CustomerChoice[]>;
  findCustomerOrders: (customerId: string, signal?: AbortSignal) => Promise<OrderChoice[]>;
  openNewTicket: (form: FormData) => Promise<OpenTicketOutcome>;
  /** Stores the image first, as a Ticket reply does; the Ticket then takes only its reference. */
  uploadImage: (file: File) => Promise<ReadyFile | FileFailure>;
}

const REAL_ACTIONS: NewTicketActions = {
  findCustomers, findCustomerOrders, openNewTicket,
  uploadImage: (file) => uploadFile("Tickets", file, { ticketId: null }),
};

const CACHE_TTL = 30_000;
type ChoiceCache<T> = Map<string, { at: number; value: T[] }>;
function cached<T>(cache: ChoiceCache<T>, key: string): T[] | undefined {
  const entry = cache.get(key);
  return entry && Date.now() - entry.at < CACHE_TTL ? entry.value : undefined;
}
function remember<T>(cache: ChoiceCache<T>, key: string, value: T[]) {
  if (cache.size >= 40) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
}

const CONTROL =
  "w-full rounded-lg border border-[#e4e4e7] bg-white px-3 py-2.5 text-sm leading-[normal] text-[#18181b] placeholder:text-[#a1a1aa] focus-visible:border-[#5b2a86] focus-visible:outline-none";
const LABEL = "flex gap-[3px] text-[13px] font-medium leading-[normal] text-[#27272a]";
/** The Customer and Linked order pickers, sized like the dialog's text fields. */
const TRIGGER = "h-auto rounded-lg border-[#e4e4e7] bg-white px-3 py-2.5 leading-[normal] shadow-none";
/** Radix Select cannot hold an empty value, so "no linked order" has its own. */
const NO_ORDER = "none";

const orderDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Manila" });

const orderLabel = (o: OrderChoice) =>
  `#${o.id} · ${o.status.charAt(0).toUpperCase()}${o.status.slice(1)} ${orderDate.format(new Date(o.createdAt))}`;

export function NewTicketDialog({ actions = REAL_ACTIONS }: { actions?: NewTicketActions }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTrackedTransition();
  const ids = useId();

  const [subject, setSubject] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const clearError = (field: Field) => setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<CustomerChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [customer, setCustomer] = useState<CustomerChoice | null>(null);
  const [orders, setOrders] = useState<OrderChoice[]>([]);
  const [orderId, setOrderId] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("normal");
  // Until Staff pick one, a linked Order suggests "Order Issue" and no Order "Other".
  const [pickedCategory, setCategory] = useState<TicketCategory | null>(null);
  const category: TicketCategory = pickedCategory ?? (orderId ? "Order Issue" : "Other");
  const [description, setDescription] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const uploaded = useRef<{ file: File; reference: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const customerCache = useRef<ChoiceCache<CustomerChoice>>(new Map());
  const orderCache = useRef<ChoiceCache<OrderChoice>>(new Map());

  const reset = () => {
    setErrors({});
    setSubject("");
    setTerm("");
    setFound([]);
    setSearching(false);
    setCustomer(null);
    setOrders([]);
    setOrderId("");
    setPriority("normal");
    setCategory(null);
    setDescription("");
    setImage(null);
  };

  // Lookups use independent GET requests, so an obsolete search cannot queue ahead of saving.
  // One request per keystroke, never on a timer; a newer keystroke aborts the older request.
  useEffect(() => {
    const key = term.trim().toLowerCase();
    if (!open || !key || cached(customerCache.current, key)) return;
    const controller = new AbortController();
    void actions.findCustomers(term.trim(), controller.signal).then((results) => {
      if (controller.signal.aborted) return;
      remember(customerCache.current, key, results);
      setFound(results);
      setSearching(false);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setSearching(false);
      toast.error("Customers could not be searched. Try again.");
    });
    return () => controller.abort();
  }, [open, term, actions]);

  useEffect(() => {
    if (!open || !customer || cached(orderCache.current, customer.id)) return;
    const controller = new AbortController();
    void actions.findCustomerOrders(customer.id, controller.signal).then((results) => {
      if (controller.signal.aborted) return;
      remember(orderCache.current, customer.id, results);
      setOrders(results);
    }).catch(() => {
      if (!controller.signal.aborted) toast.error("Orders could not be read. Choose the Customer again to retry.");
    });
    return () => controller.abort();
  }, [open, customer, actions]);

  /** A search already seen shows at once; any other waits for its request. */
  const search = (text: string) => {
    const key = text.trim().toLowerCase();
    const hit = key ? cached(customerCache.current, key) : undefined;
    setTerm(text);
    setFound(hit ?? []);
    setSearching(Boolean(key) && !hit);
  };

  const choose = (id: string) => {
    const picked = found.find((c) => c.id === id);
    if (!picked || picked.id === customer?.id) return;
    setCustomer(picked);
    clearError("customer");
    setOrderId("");
    setOrders(cached(orderCache.current, picked.id) ?? []);
  };

  const pickImage = (file: File | undefined) => {
    if (!file) return;

    // Said here as well as on the server, so a big file never travels just to be refused.
    if (!/^image\/(jpeg|png)$/.test(file.type)) toast.error(IMAGE_REFUSALS["invalid-image-type"]);
    else if (file.size === 0) toast.error(IMAGE_REFUSALS["empty-image"]);
    else if (file.size > MAX_IMAGE_BYTES) toast.error(IMAGE_REFUSALS["image-too-large"]);
    else setImage(file);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (sending.current || pending) return;

    // Said here as well as on the server, so the Staff member sees every field to fix at once.
    const found: Partial<Record<Field, string>> = {};
    if (!subject.trim()) found.subject = REASONS["empty-subject"];
    else if (subject.trim().length > SUBJECT_MAX) found.subject = REASONS["subject-too-long"];
    if (!customer) found.customer = REASONS["unknown-customer"];
    if (!category) found.category = REASONS["invalid-category"];
    if (!description.trim()) found.description = REASONS["empty-message"];
    else if (description.trim().length > MESSAGE_MAX) found.description = REASONS["message-too-long"];
    setErrors(found);
    if (Object.keys(found).length > 0 || !customer) return;

    const form = new FormData();
    form.set("subject", subject);
    form.set("customerId", customer.id);
    form.set("orderId", orderId);
    form.set("priority", priority);
    form.set("category", category);
    form.set("description", description);

    sending.current = true;
    startTransition(async () => {
      try {
        if (image) {
          // One upload per chosen image: a retry after a refused Ticket reuses it.
          if (uploaded.current?.file !== image) {
            const stored = await actions.uploadImage(image);
            if (!stored.ok) return void toast.error(stored.reason);
            uploaded.current = { file: image, reference: stored.reference };
          }
          form.set("attachment", uploaded.current.reference);
        }
        const result = await actions.openNewTicket(form);

        if (!result.ok) {
          const field = FIELD_OF[result.reason];
          if (field) return void setErrors({ [field]: REASONS[result.reason] });
          return void toast.error(REASONS[result.reason]);
        }

        if (result.emailed === null) toast.success(`TKT-${result.id} opened.`);
        else if (result.emailed) toast.success(`TKT-${result.id} opened and ${customer.name} emailed.`);
        else toast.warning(`TKT-${result.id} opened, but ${customer.name} could not be emailed.`);
        setOpen(false);
        reset();
        router.push(`/tickets/${result.id}`);
      } catch {
        toast.error(REASONS.unavailable);
      } finally {
        sending.current = false;
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!sending.current) setOpen(next); }}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="shrink-0 rounded-lg bg-[#5b2a86] px-[14px] py-[9px] text-sm font-medium leading-[normal] whitespace-nowrap text-white"
        >
          New ticket
        </button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay className="bg-[#120d1a]/45" />
        <DialogPrimitive.Content
          className="fixed top-1/2 left-1/2 z-[99999] flex max-h-[90vh] w-[calc(100vw-32px)] max-w-[600px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-[0_20px_48px_rgba(0,0,0,0.2)] focus:outline-none"
        >
          <form onSubmit={submit} className="flex min-h-0 flex-col" noValidate>
            <div className="flex items-start gap-3 shrink-0 border-b border-[#f0f0f2] pt-5 pr-6 pb-4 pl-6">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <DialogPrimitive.Title className="text-lg leading-[normal] font-semibold text-[#18181b]">
                  New ticket
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-[13px] leading-[normal] text-[#71717a]">
                  For problems that need follow-up. Link the order so everyone sees the full story.
                </DialogPrimitive.Description>
              </div>
            </div>

            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-subject`} className={cn(LABEL, requiredMark)}>
                  Subject
                </label>
                <input
                  id={`${ids}-subject`}
                  className={CONTROL}
                  value={subject}
                  maxLength={SUBJECT_MAX}
                  onChange={(e) => { setSubject(e.target.value); clearError("subject"); }}
                  placeholder="Halaya tub lid cracked on arrival"
                  {...invalidProps(`${ids}-subject-error`, errors.subject)}
                />
                <div className="flex items-start justify-between gap-2">
                  <FieldError id={`${ids}-subject-error`} message={errors.subject} />
                  <CharCount value={subject} max={SUBJECT_MAX} className="ml-auto" />
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <label htmlFor={`${ids}-customer`} className={cn(LABEL, requiredMark)}>
                    Customer
                  </label>
                  <Combobox
                    id={`${ids}-customer`}
                    aria-required
                    className={TRIGGER}
                    value={customer?.id ?? ""}
                    selectedLabel={customer?.name}
                    onValueChange={choose}
                    options={found.map((c) => ({ value: c.id, label: c.name, description: c.email }))}
                    onSearch={search}
                    loading={searching}
                    placeholder="Search by name or email"
                    searchPlaceholder="Name or email"
                    emptyText={term.trim() ? "No Customer matches." : "Type a name or email."}
                    {...invalidProps(`${ids}-customer-error`, errors.customer)}
                  />
                  <FieldError id={`${ids}-customer-error`} message={errors.customer} />
                </div>

                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <label htmlFor={`${ids}-order`} className={LABEL}>
                    Linked order
                  </label>
                  <Select value={orderId || NO_ORDER} onValueChange={(v) => setOrderId(v === NO_ORDER ? "" : v)} disabled={!customer}>
                    <SelectTrigger id={`${ids}-order`} className={TRIGGER}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ORDER}>{customer && orders.length === 0 ? "None yet" : "No linked order"}</SelectItem>
                      {orders.map((o) => (
                        <SelectItem key={o.id} value={String(o.id)}>
                          {orderLabel(o)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs leading-[normal] text-[#71717a]">Only this customer&apos;s orders are listed.</p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-category`} className={cn(LABEL, requiredMark)}>
                  Category
                </label>
                <Select value={category} onValueChange={(v) => { setCategory(v as TicketCategory); clearError("category"); }}>
                  <SelectTrigger id={`${ids}-category`} aria-required className={TRIGGER} {...invalidProps(`${ids}-category-error`, errors.category)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TICKET_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError id={`${ids}-category-error`} message={errors.category} />
              </div>

              <div className="flex flex-col gap-1.5">
                <span id={`${ids}-priority`} className={cn(LABEL, requiredMark)}>
                  Priority
                </span>
                <ToggleGroup
                  type="single"
                  variant="chip"
                  aria-labelledby={`${ids}-priority`}
                  aria-required
                  value={priority}
                  onValueChange={(v) => { if (v) { setPriority(v as TicketPriority); clearError("priority"); } }}
                  className="gap-2"
                >
                  {TICKET_PRIORITIES.map((p) => (
                    <ToggleGroupItem key={p} value={p} className="flex-1 text-[13px]">
                      {PRIORITY_LABELS[p]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <FieldError id={`${ids}-priority-error`} message={errors.priority} />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-description`} className={cn(LABEL, requiredMark)}>
                  Description
                </label>
                <textarea
                  id={`${ids}-description`}
                  aria-required
                  className={TEXTAREA}
                  value={description}
                  maxLength={MESSAGE_MAX}
                  onChange={(e) => { setDescription(e.target.value); clearError("description"); }}
                  {...invalidProps(`${ids}-description-error`, errors.description)}
                />
                <div className="flex items-start justify-between gap-2">
                  <FieldError id={`${ids}-description-error`} message={errors.description} />
                  <CharCount value={description} max={MESSAGE_MAX} className="ml-auto" />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className={LABEL}>
                  Attachments <span className="font-normal text-[#a1a1aa]">(optional)</span>
                </span>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  aria-label="Attach an image"
                  onChange={(e) => {
                    pickImage(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInput.current?.click()}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    pickImage(e.dataTransfer.files[0]);
                  }}
                  className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed border-[#d4d4d8] bg-[#fafafa] py-[14px]"
                >
                  <Upload className="size-[18px] text-[#71717a]" aria-hidden />
                  <p className="text-[13px] leading-[normal] font-medium text-[#3f3f46]">
                    {image ? image.name : "Drag files here or click to upload"}
                  </p>
                  <p className="text-xs leading-[normal] text-[#a1a1aa]">JPG or PNG, up to 5 MB each</p>
                </div>
                {image && (
                  <button
                    type="button"
                    onClick={() => setImage(null)}
                    className="self-start text-xs text-[#5b2a86]"
                  >
                    Remove {image.name}
                  </button>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[#f0f0f2] bg-[#fafafa] px-6 py-[14px]">
              <DialogClose
                type="button"
                className="rounded-lg border border-[#e4e4e7] bg-white px-4 py-[9px] text-sm leading-[normal] font-medium text-[#18181b]"
              >
                Cancel
              </DialogClose>
              <button
                type="submit"
                disabled={pending}
                aria-busy={pending}
                className="rounded-lg bg-[#5b2a86] px-4 py-[9px] text-sm leading-[normal] font-medium text-white disabled:opacity-50"
              >
                {pending ? "Creating ticket…" : "Create ticket"}
              </button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
