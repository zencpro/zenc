import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { useMyProfile } from "./use-my-profile";

// The phone given at signup belongs to another account, so this one was created without it: say so, with the way to give another.
export function PhoneTakenNotice() {
  const { t } = useTranslation();
  const router = useRouter();

  if (!useMyProfile().data?.phoneTaken) return null;

  return (
    <Card testID="phone-taken-notice" variant="outlined">
      <View className="gap-3">
        <Text className="text-sm font-sans text-neutral-700">{t("zencAccount.phoneTaken")}</Text>
        <Button label={t("zencAccount.phoneTakenAction")} onPress={() => router.push("/me/account" as never)} size="sm" testID="phone-taken-account" variant="outline" />
      </View>
    </Card>
  );
}
