import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useSupabaseSession } from "../../providers/AppProviders";

type Row = { account_name: string | null; appointment_id: string | null; customer_id: string; refused_by: "email" | "phone" | null };

// What the business is told about links: who booked, in part, while nothing confirmed the join, and what the customer did not recognise.
// One query for the whole screen; a failure only leaves the marks out.
export function useLinkMarks() {
  const { t } = useTranslation();
  const { profile, supabase } = useSupabaseSession();
  const query = useQuery({
    queryFn: async () => {
      const { data, error } = await supabase.rpc("staff_link_marks");

      if (error) throw error;

      return (data ?? []) as Row[];
    },
    queryKey: ["staff-link-marks", profile?.userId],
  });
  const words = (rows: Row[], account: "links.accountBooked" | "links.accountRecord") => {
    const parts = rows.flatMap((row) => [
      ...(row.account_name ? [t(account, { name: row.account_name })] : []),
      ...(row.refused_by ? [t(row.refused_by === "email" ? "links.refusedContact" : "links.refusedPhone")] : []),
    ]);

    return parts.length ? [...new Set(parts)].join(" · ") : null;
  };
  const rows = Array.isArray(query.data) ? query.data : [];

  return {
    appointment: (id: string | null | undefined) => words(rows.filter((row) => row.appointment_id === id && id), "links.accountBooked"),
    record: (id: string | null | undefined) => words(rows.filter((row) => !row.appointment_id && row.customer_id === id), "links.accountRecord"),
  };
}
