import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { useColors } from "../../lib/design/theme/ThemeProvider";
import { formatPhone } from "../account/phone";
import type { CustomerNameMatch } from "./api";

// "Já existe {name}": shown before creating a customer without an e-mail when the shop already has that name. The project's floating window: a
// centred card, X at the top right, a tap outside closes it (nothing is created). Closed while there are no matches.
export function DuplicateCustomerDialog({ matches, onClose, onCreate, onUse }: { matches: CustomerNameMatch[]; onClose: () => void; onCreate: () => void; onUse: (match: CustomerNameMatch) => void }) {
  const colors = useColors();
  const { t } = useTranslation();

  if (matches.length === 0) return null;
  const single = matches.length === 1;

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <Pressable className="flex-1 items-center justify-center bg-black/40 p-5" onPress={onClose} testID="duplicate-customer-backdrop">
        <Pressable className="max-h-full w-full max-w-[420px] gap-3 rounded-2xl bg-surface p-5" onPress={() => undefined} testID="duplicate-customer">
          <View className="flex-row items-start justify-between gap-2">
            <Text accessibilityRole="header" className="flex-1 text-xl font-display-semibold text-ink">{t("duplicateCustomer.title", { name: matches[0].fullName })}</Text>
            <Pressable accessibilityLabel={t("agendaCard.close")} accessibilityRole="button" className="h-11 w-11 items-center justify-center" hitSlop={8} onPress={onClose} testID="duplicate-customer-close">
              <X color={colors.ink} size={22} />
            </Pressable>
          </View>
          <ScrollView className="shrink" contentContainerClassName="gap-3">
            {matches.map((match) => (
              <View className="gap-2" key={match.id}>
                {single ? null : <Text className="text-base font-sans-semibold text-ink">{match.fullName}</Text>}
                {/* A professional gets only the end of a stranger's phone ("•••• 0001"): that is shown as it came. */}
                {match.phone ? <Text className="text-sm font-sans text-neutral-600">{/^\d+$/.test(match.phone) ? formatPhone(match.phone) : match.phone}</Text> : null}
                {match.bookOnly ? <Text className="text-sm font-sans text-neutral-600">{t("customers.notMineBody")}</Text> : null}
                <Button label={t(match.bookOnly ? "professional.clients.book" : single ? "duplicateCustomer.use" : "duplicateCustomer.useThis")} onPress={() => onUse(match)} testID={`duplicate-use-${match.id}`} />
              </View>
            ))}
          </ScrollView>
          <Button label={t("duplicateCustomer.createAnyway")} onPress={onCreate} testID="duplicate-create" variant="outline" />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
