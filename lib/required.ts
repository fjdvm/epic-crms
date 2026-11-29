/**
 * The red asterisk on a required field's label. It is drawn by CSS (`::after`), so
 * the label's text, and so its accessible name, stays the same. Pair it with
 * `aria-required` (or `required`) on the control itself.
 *
 * Use `<Label required>` for labels; put `requiredMark` on a `<legend>`, a wrapping
 * `<label>` or a caption that is not a `Label`.
 */
export const requiredMark = "after:ml-0.5 after:text-destructive after:content-['*']";
