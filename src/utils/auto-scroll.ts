export const AUTO_SCROLL_MIN_INTERVAL_MS = 500;
export const AUTO_SCROLL_MAX_INTERVAL_MS = 5000;
/** Interval for the default speed level (5). */
export const AUTO_SCROLL_DEFAULT_INTERVAL_MS = 3000;
export const AUTO_SCROLL_STEP_PX = 4;

const clampInterval = (ms: number) =>
  Math.min(AUTO_SCROLL_MAX_INTERVAL_MS, Math.max(AUTO_SCROLL_MIN_INTERVAL_MS, Math.round(ms)));

/**
 * Converts a user-facing speed level (1 = slowest) into a scroll interval in
 * milliseconds. Higher levels scroll more often.
 */
export function autoScrollIntervalForLevel(level: number): number {
  if (!Number.isFinite(level)) return AUTO_SCROLL_DEFAULT_INTERVAL_MS;
  const stepped = Math.min(10, Math.max(1, Math.round(level)));
  return clampInterval(AUTO_SCROLL_MAX_INTERVAL_MS - (stepped - 1) * 500);
}
