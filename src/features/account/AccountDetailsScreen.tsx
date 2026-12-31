import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Avatar } from "../../components/domain/Avatar";
import { BandScreen } from "../../components/domain/BandScreen";
import { ErrorRetry } from "../../components/domain/ErrorRetry";
import { ScreenHeader } from "../../components/domain/ScreenHeader";
import { SkeletonBlock, SkeletonCircle } from "../../components/domain/SkeletonLoader";
import { Toast } from "../../components/domain/Toast";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Input, useFieldChain } from "../../components/ui/Input";
import { PhoneInput } from "../../components/ui/MaskedInputs";
import { errorMessage } from "../../i18n/errors";
import { useBack } from "../../lib/navigation/use-back";
import { useSupabaseSession } from "../../providers/AppProviders";
import { changeEmail } from "./api";
import { normalizeBrPhone } from "./phone";
import { isValidEmail } from "./security";
import { useAvatarUpload } from "./use-avatar-upload";

type Feedback = { message: string; variant: "error" | "success" };

export type AccountDraft = { bio?: string; fullName: string; nickname?: string; phone?: string };

export type AccountDetailsProps = {
  avatarName: string;
  avatarPath: string | null | undefined;
  avatarUri: string | null | undefined;
  invalidateKeys: readonly (readonly string[])[];
  isLoading: boolean;
  loadError: unknown;
  onAvatarUploaded?: (publicUrl: string) => Promise<void>;
  onRetry: () => void;
  onSave: (draft: AccountDraft) => Promise<void>;
  ready: boolean;
  role: "customer" | "owner" | "professional";
  savedMessageKey: "professional.profile.saved" | "profile.saved";
  saveErrorKey: "professional.profile.saveError" | "profile.saveError";
  stored: AccountDraft;
  testPrefix: "owner" | "professional" | "profile";
};

function EmailChangeCard({ isLoading, onFeedback }: { isLoading: boolean; onFeedback: (feedback: Feedback) => void }) {
  const { t } = useTranslation();
  const { session, supabase } = useSupabaseSession();
  const [newEmail, setNewEmail] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);

  const email = useMutation({
    mutationFn: () => changeEmail(supabase, newEmail),
    onError: (caught) => onFeedback({ message: errorMessage(caught, t, t("profile.account.emailError")), variant: "error" }),
    onSuccess: () => {
      onFeedback({ message: t("profile.account.emailSent", { email: newEmail.trim() }), variant: "success" });
      setChangingEmail(false);
      setNewEmail("");
    },
  });

  return (
    <Card testID="account-email-card" variant="outlined">
      <View className="gap-3">
        <View className="gap-1">
          <Text className="text-sm font-sans-medium text-neutral-600">{t("profile.account.emailLabel")}</Text>
          {isLoading && !session?.user.email ? (
            <SkeletonBlock height={20} testID="account-email-skeleton" width={200} />
          ) : (
            <Text className="text-base font-sans text-ink" testID="account-email">{session?.user.email}</Text>
          )}
        </View>
        {changingEmail ? (
          <View className="gap-2">
            <Input
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              error={newEmail && !isValidEmail(newEmail) ? t("profile.account.emailInvalid") : undefined}
              keyboardType="email-address"
              label={t("profile.account.newEmail")}
              onChangeText={setNewEmail}
              placeholder={t("examples.email")}
              testID="account-new-email"
              textContentType="emailAddress"
              value={newEmail}
            />
            <Button
              disabled={email.isPending || !isValidEmail(newEmail)}
              label={t("profile.account.sendLink")}
              onPress={() => email.mutate()}
              testID="account-send-link"
            />
            <Button label={t("common.cancel")} onPress={() => setChangingEmail(false)} variant="ghost" />
          </View>
        ) : (
          <Button label={t("profile.account.changeEmail")} onPress={() => setChangingEmail(true)} testID="account-change-email" variant="outline" />
        )}
      </View>
    </Card>
  );
}

export function AccountDetailsScreen({
  avatarName,
  avatarPath,
  avatarUri,
  invalidateKeys,
  isLoading,
  loadError,
  onAvatarUploaded,
  onRetry,
  onSave,
  ready,
  role,
  savedMessageKey,
  saveErrorKey,
  stored,
  testPrefix,
}: AccountDetailsProps) {
  const { t } = useTranslation();
  const back = useBack();
  const queryClient = useQueryClient();
  const field = useFieldChain(role === "professional" ? 1 : 3);
  // Fields not touched follow the server, so late data never overwrites what is being typed.
  const [typed, setTyped] = useState<Partial<AccountDraft>>({});
  const [phoneError, setPhoneError] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const inFlightRef = useRef(false);
  const fail = (caught: unknown, fallback: string) => setFeedback({ message: errorMessage(caught, t, fallback), variant: "error" });

  const photo = useAvatarUpload({
    avatarPath,
    invalidateKeys: role === "professional" ? [["my-professional-profile"]] : undefined,
    onError: fail,
    onInvalid: (message) => setFeedback({ message, variant: "error" }),
    onUploaded: onAvatarUploaded,
  });

  const fullName = typed.fullName ?? stored.fullName;
  const nickname = typed.nickname ?? stored.nickname ?? "";
  const phone = typed.phone ?? stored.phone ?? "";
  const bio = typed.bio ?? stored.bio ?? "";
  const type = (change: Partial<AccountDraft>) => setTyped((current) => ({ ...current, ...change }));
  const storedPhone = stored.phone ?? "";

  const save = useMutation({
    mutationFn: (draft: AccountDraft) => onSave(draft),
    onError: (caught) => fail(caught, t(saveErrorKey)),
    onSettled: () => {
      inFlightRef.current = false;
    },
    onSuccess: async (_data, sent) => {
      setFeedback({ message: t(savedMessageKey), variant: "success" });
      // Refetch before clearing typed text so old server values never flash back.
      await Promise.all(invalidateKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      // Keep any field edited again while the save or refetch was running.
      setTyped((current) => {
        const next = { ...current };
        if (next.fullName === sent.fullName) delete next.fullName;
        if (next.nickname === sent.nickname) delete next.nickname;
        if (next.phone === sent.phone) delete next.phone;
        if (next.bio === sent.bio) delete next.bio;

        return next;
      });
    },
  });

  const submit = () => {
    if (inFlightRef.current || !ready || isLoading) return;
    if (phone && phone !== storedPhone && !normalizeBrPhone(phone)) return setPhoneError(true);
    if (role === "owner" && fullName.trim().length === 0) return;
    inFlightRef.current = true;
    save.mutate({ bio, fullName, nickname, phone });
  };

  const photoDisabled = isLoading || !ready || photo.isPending;
  const changePhoto = () => {
    if (!photoDisabled) photo.mutate();
  };
  const saveDisabled = isLoading || save.isPending || !ready || (role === "owner" && fullName.trim().length === 0);

  return (
    <BandScreen left="back" onBack={back} signIn={false}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled">
        <View className="items-center p-5">
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("profile.account.title")} />

            <View className="items-center gap-2 py-2">
              {isLoading ? (
                <SkeletonCircle size={96} testID="account-avatar-skeleton" />
              ) : (
                <>
                  <Avatar
                    accessibilityLabel={t("profile.account.changePhoto")}
                    busy={photo.isPending}
                    disabled={photoDisabled}
                    name={role === "customer" ? fullName : avatarName}
                    onPress={changePhoto}
                    testID="account-avatar"
                    uri={avatarUri}
                  />
                  <Button disabled={photoDisabled} label={t("profile.account.changePhoto")} onPress={changePhoto} size="sm" testID="account-change-photo" variant="ghost" />
                </>
              )}
            </View>

            {loadError ? (
              <ErrorRetry message={errorMessage(loadError, t, t("profile.loadError"))} onRetry={onRetry} testID="account-retry" />
            ) : null}

            <Card testID="profile-fields-card">
              <View className="gap-4">
                {isLoading ? (
                  <View className="w-full overflow-hidden rounded-xl">
                    <SkeletonBlock height={180} testID="profile-fields-skeleton" width={320} />
                  </View>
                ) : role === "owner" ? (
                  <>
                    <Input {...field(0)} label={t("common.fullName")} maxLength={100} onChangeText={(value) => type({ fullName: value })} placeholder={t("examples.fullName")} testID="owner-full-name" value={fullName} />
                    <Input {...field(1)} autoCapitalize="words" label={t("common.nicknameOptional")} onChangeText={(value) => type({ nickname: value })} placeholder={t("examples.nickname")} testID="owner-nickname" value={nickname} />
                  </>
                ) : role === "professional" ? (
                  <>
                    <View className="gap-1">
                      <Text className="text-sm font-sans-medium text-neutral-600">{t("common.fullName")}</Text>
                      <Text className="text-base font-sans text-ink" testID="professional-name">{stored.fullName}</Text>
                      <Text className="text-xs font-sans text-neutral-600">{t("professional.account.nameHint")}</Text>
                    </View>
                    <Input label={t("professional.profile.bio")} multiline onChangeText={(value) => type({ bio: value })} placeholder={t("examples.bio")} testID="professional-bio" value={bio} />
                    <Text className="-mt-2 text-xs font-sans text-neutral-600">{t("professional.account.bioHint")}</Text>
                  </>
                ) : (
                  <>
                    <Input {...field(0)} autoCapitalize="words" autoComplete="name" label={t("common.fullName")} maxLength={100} onChangeText={(value) => type({ fullName: value })} placeholder={t("examples.fullName")} testID="profile-name" value={fullName} />
                    <Input {...field(1)} autoCapitalize="words" label={t("common.nicknameOptional")} onChangeText={(value) => type({ nickname: value })} placeholder={t("examples.nickname")} testID="profile-nickname" value={nickname} />
                  </>
                )}
                {!isLoading ? (
                  <>
                    <PhoneInput
                      {...field(role === "professional" ? 0 : 2)}
                      error={phoneError ? t("auth.validation.phone") : undefined}
                      label={t("common.phoneOptional")}
                      onChangeValue={(value) => { type({ phone: value }); setPhoneError(false); }}
                      onSubmitEditing={() => !save.isPending && ready && submit()}
                      returnKeyType="done"
                      testID={`${testPrefix}-phone`}
                      value={phone}
                    />
                    {role !== "customer" ? <Text className="-mt-2 text-xs font-sans text-neutral-600">{t("profile.account.phonePrivateHint")}</Text> : null}
                  </>
                ) : null}
                <Button disabled={saveDisabled} label={t("profile.save")} onPress={submit} testID={`${testPrefix}-save`} />
              </View>
            </Card>

            <EmailChangeCard isLoading={isLoading} onFeedback={setFeedback} />

            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
