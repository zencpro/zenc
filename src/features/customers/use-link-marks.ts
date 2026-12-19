import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useSupabaseSession } from "../../providers/AppProviders";

type Row = { account_name: string | null; appointment_id: string | null; customer_id: string; refused_by: "email" | "phone" | null };

// What the customer did not recognise: a problem to act on, with what to do about it.
export type LinkWarning = { by: "email" | "phone"; hint: string; text: string };

// What the business is told about links: who booked, in part, while nothing confirmed the join (information), and what the customer did not
// recognise (a warning). One query for the whole screen; a failure only leaves the marks out.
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
  const rows = Array.isArray(query.data) ? query.data : [];
  const ofAppointment = (id: string | null | undefined) => (id ? rows.filter((row) => row.appointment_id === id) : []);
  const ofRecord = (id: string | null | undefined) => rows.filter((row) => !row.appointment_id && row.customer_id === id);
  const account = (matching: Row[], key: "links.accountBooked" | "links.accountRecord") => {
    const name = matching.find((row) => row.account_name)?.account_name;

    return name ? t(key, { name }) : null;
  };
  const warning = (matching: Row[]): LinkWarning | null => {
    const by = matching.find((row) => row.refused_by)?.refused_by;

    if (!by) return null;

    return { by, hint: t(by === "email" ? "links.checkContact" : "links.checkPhone"), text: t(by === "email" ? "links.refusedContact" : "links.refusedPhone") };
  };

  return {
    appointment: (id: string | null | undefined) => account(ofAppointment(id), "links.accountBooked"),
    appointmentWarning: (id: string | null | undefined) => warning(ofAppointment(id)),
    record: (id: string | null | undefined) => account(ofRecord(id), "links.accountRecord"),
    recordWarning: (id: string | null | undefined) => warning(ofRecord(id)),
  };
}
