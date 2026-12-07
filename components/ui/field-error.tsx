/**
 * Why a field was refused, shown under it. Give the field `aria-invalid` and `aria-describedby={id}` so a screen reader
 * reads the message with the field. Renders nothing without a message.
 */
export function FieldError({ id, message }: { id: string; message?: string | null }) {
  return message ? <p id={id} role="alert" className="text-xs leading-[normal] text-[#dc2626]">{message}</p> : null;
}

/** The props that tie a field to its FieldError. */
export function invalidProps(id: string, message?: string | null) {
  return message ? { "aria-invalid": true as const, "aria-describedby": id } : {};
}
