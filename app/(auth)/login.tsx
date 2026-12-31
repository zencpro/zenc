import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { BandScreen } from "../../src/components/domain/BandScreen";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { signInWithPassword } from "../../src/features/auth/api";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { HubLogo } from "../../src/features/shops/HubLogo";
import { SelfBookingOffBusiness } from "../../src/features/shops/SelfBookingOff";
import { useOpenHub } from "../../src/features/shops/use-open-hub";
import { errorMessage } from "../../src/i18n/errors";
import { useStepBack } from "../../src/lib/navigation/use-step-back";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function LoginScreen() {
  const router = useRouter();
  const { notice } = useLocalSearchParams<{ notice?: string }>();
  const { t } = useTranslation();
  const { isLoading, sessionEnded, supabase } = useSupabaseSession();
  const { shop, status: shopStatus } = useCurrentShop();
  const hasShop = shopStatus !== "no-slug";
  const openHub = useOpenHub();
  const showBack = !(sessionEnded && Platform.OS !== "web");
  const goBack = () => {
    if (sessionEnded) openHub();
    else if (router.canGoBack()) router.back();
    else router.replace(hasShop ? "/home" : "/");
  };
  useStepBack(showBack && Platform.OS === "android", goBack);
  // No account can be created at a business that is not open yet; on the bare domain accounts are Zenc-wide.
  const closedShop = shop?.ready === false;
  const field = useFieldChain(2);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const inFlightRef = useRef(false);

  const handleSignIn = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      await signInWithPassword(supabase, email.trim(), password);
    } catch (caught) {
      setError(errorMessage(caught, t, t("auth.login.error")));
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const canSubmit = Boolean(email.trim() && password && !isLoading && !isSubmitting);
  const submitFromKeyboard = () => {
    if (canSubmit) void handleSignIn();
  };

  return (
    <BandScreen bell={false} bottomInset left={showBack ? "back" : "none"} logo={false} onBack={goBack} signIn={false}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }} keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <HubLogo className="self-center" />
            {shop?.ready && shop.selfBooking === false ? <SelfBookingOffBusiness /> : null}
            <Text accessibilityRole="header" className="text-3xl leading-[44px] font-display-bold text-ink">{t("auth.login.title")}</Text>
            <Text className="text-base font-sans text-neutral-600">{closedShop ? `${t("shopGate.bareTitle")}. ${t("shopGate.staffLoginHint")}` : t("auth.login.subtitle")}</Text>
            {sessionEnded ? <Text accessibilityLiveRegion="polite" className="text-base font-sans-medium text-ink" testID="login-session-ended">{t("auth.login.sessionEnded")}</Text> : null}
            <Input {...field(0)} autoCapitalize="none" autoComplete="email" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" label={t("common.email")} onChangeText={setEmail} placeholder={t("examples.email")} testID="login-email" value={email} />
            <Input {...field(1)} autoComplete="current-password" label={t("common.password")} onChangeText={setPassword} onSubmitEditing={submitFromKeyboard} returnKeyType="go" textContentType="password" secureTextEntry testID="login-password" value={password} />
            <Toast message={t("auth.login.passwordReset")} onDismiss={() => setNoticeDismissed(true)} variant="success" visible={notice === "password-reset" && !noticeDismissed} />
            <Toast message={error ?? ""} onDismiss={() => setError(null)} variant="error" visible={error !== null} />
            <Button
              disabled={!canSubmit}
              label={t("auth.login.submit")}
              onPress={handleSignIn}
              size="lg"
            />
            <Button label={t("auth.login.forgot")} onPress={() => router.push("/forgot-password")} variant="ghost" />
            {closedShop ? null : <Button label={t("auth.login.createAccount")} onPress={() => router.push("/signup")} variant="outline" />}
            <Button label={t("hub.backToHub")} onPress={openHub} testID="login-back-to-hub" variant="ghost" />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
