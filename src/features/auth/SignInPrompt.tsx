import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { TabScreen } from "../../components/domain/TabScreen";
import { Button } from "../../components/ui/Button";
import { clearPendingBooking } from "../booking/pending-booking";

export function SignInPrompt({ body, testID, title }: { body: string; testID: string; title: string }) {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <TabScreen>
      <View className="flex-1 items-center justify-center gap-4 p-5">
        <Text accessibilityRole="header" className="max-w-[420px] text-center text-2xl font-display-bold text-ink">{title}</Text>
        <Text className="max-w-[420px] text-center text-base font-sans text-neutral-600">{body}</Text>
        <Button label={t("visitor.signIn")} onPress={() => { clearPendingBooking(); router.push("/login"); }} testID={testID} />
      </View>
    </TabScreen>
  );
}
