import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { useSupabaseSession } from "../../providers/AppProviders";
import { useMyWorkPlace } from "../shops/my-shop";

export type WorkConflict = { endsAt: string | null; hasConflict: boolean; startsAt: string | null };

// Asks the caller's own work agenda for an overlapping booking; other businesses never learn about it (0.10).
export async function getMyWorkConflict(
  supabase: Pick<SupabaseClient, "rpc">,
  startsAt: string,
  endsAt: string,
): Promise<WorkConflict> {
  const { data, error } = await supabase.rpc("my_work_conflict", {
    p_ends_at: endsAt,
    p_starts_at: startsAt,
  });

  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as
    | { ends_at: string | null; has_conflict: boolean; starts_at: string | null }
    | null
    | undefined;

  return {
    endsAt: row?.ends_at ?? null,
    hasConflict: Boolean(row?.has_conflict),
    startsAt: row?.starts_at ?? null,
  };
}

export function useWorkConflict(startsAt: string | null, durationMinutes: number | null) {
  const { profile, supabase } = useSupabaseSession();
  const workPlace = useMyWorkPlace();
  const endsAt =
    startsAt && durationMinutes && durationMinutes > 0
      ? new Date(Date.parse(startsAt) + durationMinutes * 60_000).toISOString()
      : null;

  return useQuery({
    enabled: Boolean(workPlace.data?.professionalId && startsAt && endsAt),
    queryFn: () => getMyWorkConflict(supabase, startsAt as string, endsAt as string),
    queryKey: ["work-conflict", profile?.userId, startsAt, endsAt],
    retry: false,
  });
}
