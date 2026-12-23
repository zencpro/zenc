import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";

export function SignInPrompt({ body, testID, title }: { body: string; testID: string; title: string }) {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <Screen className="flex-1 bg-canvas" edges={["top", "left", "right"]}>
      <View className="flex-1 items-center justify-center gap-4 p-5">
        <Text accessibilityRole="header" className="max-w-[420px] text-center text-2xl font-display-bold text-ink">{title}</Text>
        <Text className="max-w-[420px] text-center text-base font-sans text-neutral-600">{body}</Text>
        <Button label={t("visitor.signIn")} onPress={() => router.push("/login")} testID={testID} />
      </View>
    </Screen>
  );
}
