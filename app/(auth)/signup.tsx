import * as Linking from "expo-linking";
import { Redirect, useRouter } from "expo-router";
import { Check } from "lucide-react-native";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Platform, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { EmptyState } from "../../src/components/domain/EmptyState";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Input, useFieldChain } from "../../src/components/ui/Input";
import { PhoneInput } from "../../src/components/ui/MaskedInputs";
import { Screen } from "../../src/components/ui/Screen";
import { signUpCustomer, signupPhoneAvailable } from "../../src/features/auth/api";
import { parseSignupInput } from "../../src/features/auth/validation";
import { buildSignupRedirectUrl } from "../../src/features/booking/pending-booking";
import { useCurrentShop } from "../../src/features/shops/CurrentShopProvider";
import { currentShopSlug, shopBaseDomain } from "../../src/features/shops/host";
import { errorMessage } from "../../src/i18n/errors";
import { useColors } from "../../src/lib/design/theme/ThemeProvider";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function SignupScreen() {
  const colors = useColors();
  const router = useRouter();
  const { t } = useTranslation();
  const field = useFieldChain(6);
  const { supabase } = useSupabaseSession();
  const { status: shopStatus } = useCurrentShop();
  const [form, setForm] = useState({ confirmPassword: "", email: "", fullName: "", nickname: "", password: "", phone: "" });
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmationSent, setConfirmationSent] = useState(false);
  const inFlightRef = useRef(false);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  // Validation returns translation keys; translate them at render time so a language change applies at once.
  const fieldError = (key: string) => (errors[key] ? t(errors[key] as never) : undefined);

  const submit = async () => {
    if (inFlightRef.current) return;
    const parsed = parseSignupInput({ ...form, acceptedTerms });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    inFlightRef.current = true;
    setErrors({});
    setServerError(null);
    setIsSubmitting(true);
    try {
      if (parsed.value.phone && !(await signupPhoneAvailable(supabase, parsed.value.phone))) {
        setErrors({ phone: "auth.validation.phoneTaken" });
        return;
      }
      const isWeb = Platform.OS === "web" && typeof window !== "undefined";
      const redirectTo = buildSignupRedirectUrl({
        baseDomain: shopBaseDomain(),
        defaultUrl: Linking.createURL("/"),
        hostname: isWeb ? window.location.hostname : "",
        isWeb,
        origin: isWeb ? window.location.origin : "",
        shopSlug: currentShopSlug(),
      });
      const { needsEmailConfirmation } = await signUpCustomer(supabase, parsed.value, redirectTo);
      setConfirmationSent(needsEmailConfirmation);
    } catch (caught) {
      setServerError(errorMessage(caught, t, t("auth.signup.error")));
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  // No shop on the bare domain: nothing to sign up to.
  if (shopStatus === "no-slug") return <Redirect href="/login" />;

  if (confirmationSent) {
    return (
      <Screen className="flex-1 bg-canvas">
        <View className="flex-1 items-center justify-center gap-4 p-5">
          <EmptyState title={t("auth.signup.checkEmailTitle")} />
          <Text className="max-w-[420px] text-center text-base font-sans text-neutral-600">
            {t("auth.signup.checkEmailBody", { email: form.email.trim().toLowerCase() })}
          </Text>
          <Button label={t("auth.signup.backToSignIn")} onPress={() => router.replace("/login")} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen className="flex-1 bg-canvas">
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <Text accessibilityRole="header" className="text-3xl leading-[44px] font-display-bold text-ink">{t("auth.signup.title")}</Text>
            <Input {...field(0)} autoCapitalize="words" autoComplete="name" error={fieldError("fullName")} label={t("common.fullName")} onChangeText={set("fullName")} placeholder={t("examples.fullName")} testID="signup-name" value={form.fullName} />
            <Input {...field(1)} autoCapitalize="words" error={fieldError("nickname")} label={t("common.nicknameOptional")} onChangeText={set("nickname")} placeholder={t("examples.nickname")} testID="signup-nickname" value={form.nickname} />
            <Input {...field(2)} autoCapitalize="none" autoComplete="email" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" error={fieldError("email")} label={t("common.email")} onChangeText={set("email")} placeholder={t("examples.email")} testID="signup-email" value={form.email} />
            <PhoneInput {...field(3)} error={fieldError("phone")} label={t("common.phoneOptional")} onChangeValue={(value) => { set("phone")(value); setErrors((current) => ({ ...current, phone: undefined })); }} testID="signup-phone" value={form.phone} />
            <Input {...field(4)} autoComplete="new-password" error={fieldError("password")} label={t("common.password")} onChangeText={set("password")} secureTextEntry testID="signup-password" textContentType="newPassword" value={form.password} />
            <Input {...field(5)} autoComplete="new-password" error={fieldError("confirmPassword")} label={t("auth.signup.confirmPassword")} onChangeText={set("confirmPassword")} secureTextEntry onSubmitEditing={() => !isSubmitting && void submit()} returnKeyType="go" testID="signup-confirm-password" textContentType="newPassword" value={form.confirmPassword} />
            <Pressable
              accessibilityLabel={t("auth.signup.acceptTerms")}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: acceptedTerms }}
              className="min-h-[44px] flex-row items-center gap-3"
              onPress={() => setAcceptedTerms((value) => !value)}
              testID="signup-accept-terms"
            >
              <View className={`h-6 w-6 items-center justify-center rounded-md border ${acceptedTerms ? "border-primary-400 bg-primary-400" : "border-neutral-300 bg-surface"}`}>
                {acceptedTerms ? <Check color={colors.onPrimary} size={16} /> : null}
              </View>
              <Text className="flex-1 text-sm font-sans text-neutral-700">{t("auth.signup.acceptTerms")}</Text>
            </Pressable>
            {errors.acceptedTerms ? <Text className="text-sm font-sans text-danger-500">{fieldError("acceptedTerms")}</Text> : null}
            <View className="flex-row flex-wrap gap-2">
              <Button label={t("legal.link.privacy")} onPress={() => router.push("/privacidade")} size="sm" testID="signup-read-privacy" variant="ghost" />
              <Button label={t("legal.link.terms")} onPress={() => router.push("/termos")} size="sm" testID="signup-read-terms" variant="ghost" />
            </View>
            <Toast message={serverError ?? ""} onDismiss={() => setServerError(null)} variant="error" visible={serverError !== null} />
            <Button disabled={isSubmitting} label={t("auth.signup.submit")} onPress={submit} size="lg" testID="signup-submit" />
            <Button label={t("auth.signup.haveAccount")} onPress={() => router.replace("/login")} variant="ghost" />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </Screen>
  );
}
