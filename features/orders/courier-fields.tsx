"use client";

import { CharCount } from "@/components/ui/char-count";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { COURIERS, LINK_MAX, RIDER_NAME_MAX, RIDER_PLATE_MAX, bookingLinkProblem, riderNameInput, riderPhoneInput, riderProblem, type CourierInput } from "./dispatch-record";

type Field = "link" | "name" | "plate" | "phone";

/** The form state of one courier booking, with what must be fixed before it can be sent. */
export function useCourierForm(initial: Partial<CourierInput> = {}) {
  const [courier, setCourier] = useState(initial.courier ?? "");
  const [trackingUrl, setTrackingUrl] = useState(initial.trackingUrl ?? "");
  const [riderName, setRiderName] = useState(initial.riderName ?? "");
  const [riderPhone, setRiderPhone] = useState(initial.riderPhone ?? "");
  const [riderPlate, setRiderPlate] = useState(initial.riderPlate ?? "");
  // A required box says it is empty only after Staff leave it, so the dialog does not open full of red text.
  const [touched, setTouched] = useState<ReadonlySet<Field>>(new Set());
  const touch = (field: Field) => setTouched(seen => seen.has(field) ? seen : new Set(seen).add(field));
  const input: CourierInput = { courier, trackingUrl, riderName, riderPlate, riderPhone };
  const problems = {
    link: bookingLinkProblem(trackingUrl), name: riderProblem("name", riderName),
    plate: riderProblem("plate", riderPlate), phone: riderProblem("phone", riderPhone),
  };
  const values: Record<Field, string> = { link: trackingUrl, name: riderName, plate: riderPlate, phone: riderPhone };
  const shown = (field: Field) => touched.has(field) || values[field].trim() ? problems[field] : null;
  const linkError = shown("link");
  const riderErrors = { name: shown("name"), plate: shown("plate"), phone: shown("phone") };
  const valid = COURIERS.some(name => name === courier) && !problems.link && !problems.name && !problems.plate && !problems.phone;
  return { input, linkError, riderErrors, valid, touch,
    set: { courier: setCourier, trackingUrl: setTrackingUrl, riderName: setRiderName, riderPhone: setRiderPhone, riderPlate: setRiderPlate } };
}

/** Courier, booking share link and rider details, all required, as in the Figma dispatch dialog. */
export function CourierFields({ form, idPrefix = "" }: { form: ReturnType<typeof useCourierForm>; idPrefix?: string }) {
  const { input, linkError, riderErrors, set, touch } = form;
  return (
    <>
      <div className="space-y-1.5">
        <Label required htmlFor={`${idPrefix}courier`} className="text-[13px] font-medium text-foreground">Courier</Label>
        <ToggleGroup id={`${idPrefix}courier`} type="single" variant="chip" aria-label="Courier" aria-required value={input.courier}
          onValueChange={v => v && set.courier(v)} className="gap-2">
          {COURIERS.map(name => (
            <ToggleGroupItem key={name} value={name} className="flex-1 text-[13px]">{name}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="space-y-1.5">
        <Label required htmlFor={`${idPrefix}tracking-link`} className="text-[13px] font-medium text-foreground">Booking share link</Label>
        <Input id={`${idPrefix}tracking-link`} type="url" autoComplete="off" placeholder="https://…" maxLength={LINK_MAX + 1} value={input.trackingUrl} onChange={e => set.trackingUrl(e.target.value)} onBlur={() => touch("link")} aria-required aria-invalid={linkError ? true : undefined} />
        {linkError ? <p role="alert" className="text-xs text-[#dc2626]">{linkError}</p> : null}
      </div>
      <div className="space-y-1.5">
        <Label required htmlFor={`${idPrefix}rider-name`} className="text-[13px] font-medium text-foreground">Rider name</Label>
        <Input id={`${idPrefix}rider-name`} autoComplete="off" maxLength={RIDER_NAME_MAX} value={input.riderName} onChange={e => set.riderName(riderNameInput(e.target.value))} onBlur={() => touch("name")} aria-required aria-invalid={riderErrors.name ? true : undefined} />
        <CharCount value={input.riderName ?? ""} max={RIDER_NAME_MAX} />
        {riderErrors.name ? <p role="alert" className="text-xs text-[#dc2626]">{riderErrors.name}</p> : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label required htmlFor={`${idPrefix}rider-contact`} className="text-[13px] font-medium text-foreground">Rider contact</Label>
          <Input id={`${idPrefix}rider-contact`} type="tel" inputMode="numeric" autoComplete="off" placeholder="09XXXXXXXXX" value={input.riderPhone} onChange={e => set.riderPhone(riderPhoneInput(e.target.value))} onBlur={() => touch("phone")} aria-required aria-invalid={riderErrors.phone ? true : undefined} />
          {riderErrors.phone ? <p role="alert" className="text-xs text-[#dc2626]">{riderErrors.phone}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label required htmlFor={`${idPrefix}rider-plate`} className="text-[13px] font-medium text-foreground">Plate no.</Label>
          <Input id={`${idPrefix}rider-plate`} autoComplete="off" maxLength={RIDER_PLATE_MAX} value={input.riderPlate} onChange={e => set.riderPlate(e.target.value)} onBlur={() => touch("plate")} aria-required aria-invalid={riderErrors.plate ? true : undefined} />
          <CharCount value={input.riderPlate ?? ""} max={RIDER_PLATE_MAX} />
          {riderErrors.plate ? <p role="alert" className="text-xs text-[#dc2626]">{riderErrors.plate}</p> : null}
        </div>
      </div>
    </>
  );
}
