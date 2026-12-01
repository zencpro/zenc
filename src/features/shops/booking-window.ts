// How far ahead a business's agenda is open: presets, the free number ("Outro") and when lowering needs a warning.
export const WINDOW_PRESETS = [7, 15, 30, 60, 90, 180] as const;
export const MAX_WINDOW_DAYS = 365;

export const isPreset = (days: number) => (WINDOW_PRESETS as readonly number[]).includes(days);

// A whole number from 1 to 365, or null.
export function parseCustomWindow(text: string): number | null {
  const trimmed = text.trim();

  if (!/^\d{1,3}$/.test(trimmed)) return null;

  const days = Number(trimmed);

  return days >= 1 && days <= MAX_WINDOW_DAYS ? days : null;
}

// Lowering the window asks first how many appointments lie beyond it.
export const shouldWarn = (saved: number, next: number) => next < saved;
