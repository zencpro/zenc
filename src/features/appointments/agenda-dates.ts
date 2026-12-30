import type { SupabaseClient } from "@supabase/supabase-js";

import { addLocalDays } from "../../lib/dates/calendar-strip-days";
import { toDomainError } from "../../lib/errors/domain-errors";

export const agendaDatesQueryKey = (scope: string, year: number) => ["agenda-dates", scope, year] as const;

export async function listAgendaDates(
  supabase: Pick<SupabaseClient, "rpc">,
  input: { targetShop: string | null; year: number },
): Promise<string[]> {
  const { data, error } = await supabase.rpc("list_agenda_dates", {
    range_end: `${input.year}-12-31`,
    range_start: `${input.year}-01-01`,
    target_shop: input.targetShop,
  });
  if (error) throw toDomainError(error);
  return (data ?? []) as string[];
}

// Years the picker may show: its strip reaches 45 days each way (the professional always loads this year and the next).
export function agendaDateYears(selectedDate: string, today: string, alwaysNextYear = false): number[] {
  const thisYear = Number(today.slice(0, 4));
  const years = [addLocalDays(selectedDate, -45), addLocalDays(selectedDate, 45)].map((date) => Number(date.slice(0, 4)));
  return [...new Set(alwaysNextYear ? [...years, thisYear, thisYear + 1] : years)].sort((a, b) => a - b);
}
