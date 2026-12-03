/** A Philippine mobile number as 09XXXXXXXXX, or null when it is not one. */
export function normaliseMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const local = digits.startsWith("63") ? `0${digits.slice(2)}` : digits;

  return /^09\d{9}$/.test(local) ? local : null;
}

/** A contact number for display: a PH mobile always reads 0917 123 4567; anything else shows as saved. */
export function formatMobile(raw: string | null | undefined): string {
  if (!raw) return "";
  const local = normaliseMobile(raw);
  return local ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : raw;
}
