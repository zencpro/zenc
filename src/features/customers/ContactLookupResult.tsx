import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { StepError } from "../../components/domain/StepError";
import { Button } from "../../components/ui/Button";
import { errorMessage } from "../../i18n/errors";
import { useSupabaseSession } from "../../providers/AppProviders";
import { pickZencMatch } from "./staff-api";
import type { ContactLookup } from "./staff-api";

// The lists that may now hold a record that was just made from a Zenc match.
export const CUSTOMER_LISTS = ["my-clients", "owner-appointment-form", "owner-customer", "owner-customers", "owner-customers-for-sale", "owner-manual-customers", "professional-customers", "staff-customers"];

// What a whole phone or e-mail found: the business's own customer (and whose number it is), or an account by its partial name.
// `explain`: on a form that would save the number, say why it cannot be used (in a search, finding the customer is the point).
export function ContactLookupResult({ contact, explain = false, lookup, onPick, shopId }: {
  contact: string | null;
  lookup: ContactLookup | undefined;
  onPick: (customer: { id: string; name: string }) => void;
  shopId: string | null | undefined;
  explain?: boolean;
}) {
  const { t } = useTranslation();
  const { supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const pick = useMutation({
    mutationFn: () => pickZencMatch(supabase, shopId ?? null, contact ?? ""),
    onSuccess: (customer) => {
      for (const key of CUSTOMER_LISTS) void queryClient.invalidateQueries({ queryKey: [key] });
      onPick(customer);
    },
  });

  if (!lookup || lookup.status === "invalid") return null;

  const record = lookup.status === "record" || lookup.status === "limited" ? lookup.record : null;
  const accountName = lookup.status === "record" ? lookup.accountName : null;

  return (
    <View className="gap-2" testID="lookup-result">
      <StepError message={explain && (lookup.status === "account" || lookup.status === "record") ? t("staffField.numberTaken") : null} testID="lookup-taken" />
      {lookup.status === "limited" ? <Text className="text-sm font-sans text-neutral-700">{t("staffField.limit")}</Text> : null}
      {lookup.status === "none" ? <Text className="text-sm font-sans text-neutral-700">{t("staffField.none")}</Text> : null}
      {lookup.status === "account" ? (
        <Button disabled={pick.isPending} label={`${lookup.accountName} · ${t("staffField.hasAccount")}`} onPress={() => pick.mutate()} testID="lookup-account" variant="outline" />
      ) : null}
      {record ? (
        <Button label={accountName ? `${record.name} · ${t("links.accountRecord", { name: accountName })}` : record.name} onPress={() => onPick({ id: record.id, name: record.name })} testID="lookup-record" variant="outline" />
      ) : null}
      {pick.error ? <Text className="text-sm font-sans text-danger-500">{errorMessage(pick.error, t, t("staffField.pickError"))}</Text> : null}
    </View>
  );
}
