/**
 * The Summary's chart colours: neutral chrome with a blue lead and a fixed categorical order, so the dashboard is
 * not all brand violet. Slots are taken in order and never cycled; a method or series keeps its slot whatever else
 * is shown. Values and labels stay in the text inks; a colour only marks identity.
 */
export const CHART = {
  primary: "#257de0",
  secondary: "#00b894",
  track: "#f1f1f3",
  grid: "#ececef",
} as const;

/** Categorical slots in fixed order (blue, orange, aqua, yellow, magenta). */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"] as const;

/** The Summary's card: white on a neutral border. */
export const DASHBOARD_CARD =
  "flex min-w-0 flex-col rounded-2xl border border-[#e4e4e7] bg-white px-5 py-4 leading-[normal] shadow-[0_1px_2px_rgba(24,24,27,0.04)]";
