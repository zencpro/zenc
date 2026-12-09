import { useQuery } from "@tanstack/react-query";

import { useSupabaseSession } from "../../providers/AppProviders";
import { EmailRemindersSwitch } from "./EmailRemindersSwitch";

// For staff: someone who was a customer before joining a team still gets reminder e-mails, and those say to turn them off here.
export function CustomerEmailReminders() {
  const { session, supabase } = useSupabaseSession();
  const userId = session?.user.id;
  const record = useQuery({
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("id").eq("user_id", userId ?? "").limit(1);
      if (error) throw error;

      return (data ?? []).length > 0;
    },
    queryKey: ["has-customer-record", userId],
  });

  return record.data ? <EmailRemindersSwitch /> : null;
}
