import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import { Avatar } from "../../src/components/domain/Avatar";
import { BandScreen } from "../../src/components/domain/BandScreen";
import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ScreenHeader } from "../../src/components/domain/ScreenHeader";
import { SkeletonBlock } from "../../src/components/domain/SkeletonLoader";
import { Toast } from "../../src/components/domain/Toast";
import { Button } from "../../src/components/ui/Button";
import { Card } from "../../src/components/ui/Card";
import { Input } from "../../src/components/ui/Input";
import { inviteProfessional, setProfessionalActive, updateProfessional } from "../../src/features/professionals/api";
import { ProfessionalServicesEditor } from "../../src/features/professionals/owner/ProfessionalServicesEditor";
import { CompensationEditor } from "../../src/features/professionals/owner/CompensationEditor";
import { invalidateProfessionalsEffects } from "../../src/features/professionals/owner/invalidate-professionals";
import { useOwnerProfessionals } from "../../src/features/professionals/owner/use-owner-professionals";
import { errorMessage } from "../../src/i18n/errors";
import { useFromSetup } from "../../src/features/setup/from-setup";
import { TeamAccess } from "../../src/features/team/TeamAccess";
import { useBack } from "../../src/lib/navigation/use-back";
import { useConfirmation } from "../../src/lib/use-confirmation";
import { useSupabaseSession } from "../../src/providers/AppProviders";

export default function OwnerProfessionalProfileScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const queryClient = useQueryClient();
  const { supabase } = useSupabaseSession();
  // `section=services`: opened by a "Choose services" button, so the long profile starts at the services.
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  const scrollRef = useRef<ComponentRef<typeof KeyboardAwareScrollView>>(null);
  const [services, setServices] = useState<{ id: string; y: number } | null>(null);
  const servicesY = services?.id === id ? services.y : null;
  const { professionals } = useOwnerProfessionals();
  const professional = professionals.data?.list.find((candidate) => candidate.id === id) ?? null;
  const signedIn = professional ? Boolean(professionals.data?.signedIn[professional.id]) : false;
  const [feedback, setFeedback] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const [name, setName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const notify = (message: string, variant: "error" | "success") => setFeedback({ message, variant });
  // The services load after the screen: it keeps scrolling to them as the page grows, until the first touch.
  const [pageHeight, setPageHeight] = useState(0);
  const touched = useRef<string | null>(null);
  useEffect(() => {
    if (section === "services" && servicesY !== null && touched.current !== id) scrollRef.current?.scrollTo({ animated: false, y: servicesY });
  }, [id, pageHeight, section, servicesY]);
  const refresh = () => invalidateProfessionalsEffects(queryClient);

  useEffect(() => setName(professional?.name ?? ""), [professional?.name]);

  const { returnToSetup } = useFromSetup();
  const rename = useMutation({
    mutationFn: () => updateProfessional(supabase, id, { name }),
    onError: (error) => notify(errorMessage(error, t, t("owner.professionals.saveError")), "error"),
    onSuccess: () => {
      notify(t("owner.professionals.saved"), "success");
      void refresh();
      returnToSetup();
    },
  });

  const [inviteStatus, setInviteStatus] = useState<{ message: string; variant: "error" | "success" } | null>(null);
  const invite = useMutation({
    // No address = resend to the account already linked to this professional.
    mutationFn: (address?: string) => inviteProfessional(supabase, { professionalId: id, email: address }),
    // A message that stays until the next attempt (a toast fades after 3 s and was easy to miss).
    onError: (error) => setInviteStatus({ message: errorMessage(error, t, t("owner.professionals.inviteError")), variant: "error" }),
    onSuccess: (result, variables) => {
      setInviteEmail("");
      // Someone who already has an account has to accept before they are linked.
      setInviteStatus({ message: t(result.invited ? "team.partners.invitedAccount" : "owner.professionals.inviteSentTo", { email: result.email ?? variables }), variant: "success" });
      void refresh();
    },
  });

  const toggle = useMutation({
    mutationFn: (target: { active: boolean; id: string }) => setProfessionalActive(supabase, target.id, target.active),
    onError: (error) => notify(errorMessage(error, t, t("owner.professionals.updateError")), "error"),
    onSuccess: (_result, variables) => {
      void refresh();
      if (variables.active) notify(t("owner.professionals.saved"), "success");
      else back();
    },
  });
  const deactivateConfirm = useConfirmation<string>(toggle.isPending);

  const status = !professional?.userId ? "owner.professionals.statusNone" : signedIn ? "owner.professionals.statusActive" : "owner.professionals.statusInvited";

  return (
    <BandScreen left="back" onBack={back}>
      <KeyboardAwareScrollView bottomOffset={24} className="flex-1" keyboardShouldPersistTaps="handled" onContentSizeChange={(_, height) => setPageHeight(height)} ref={scrollRef}>
        <View className="items-center p-5" onStartShouldSetResponderCapture={() => { touched.current = id; return false; }}>
          <View className="w-full max-w-[420px] gap-4">
            <ScreenHeader title={t("owner.professionals.profileTitle")} />
            {professionals.isLoading ? <SkeletonBlock height={96} width={320} /> : null}
            {professionals.error ? <ErrorRetry message={errorMessage(professionals.error, t, t("owner.professionals.loadError"))} testID="professional-profile-retry" /> : null}
            {professionals.data && !professional ? <EmptyState title={t("owner.professionals.notFound")} /> : null}

            {professional ? (
              <>
                <View className="items-center gap-1">
                  <Avatar name={professional.name} size={72} uri={professional.avatarUrl} />
                  <Text accessibilityRole="header" className="pt-2 text-2xl font-display-bold text-ink">{professional.name}{professional.active ? "" : ` ${t("common.archived")}`}</Text>
                  <Text className="text-sm font-sans text-neutral-600">{t(status)}</Text>
                </View>

                <Card variant="outlined">
                  <View className="gap-3">
                    <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.professionals.dataTitle")}</Text>
                    <Input label={t("owner.professionals.nameLabel")} onChangeText={setName} placeholder={t("examples.fullName")} testID="professional-name-input" value={name} />
                    <Button disabled={rename.isPending || name.trim().length === 0 || name.trim() === professional.name} label={t("owner.professionals.save")} onPress={() => rename.mutate()} size="sm" testID="professional-save" />
                  </View>
                </Card>

                {!professional.userId || status === "owner.professionals.statusInvited" ? (
                  <Card variant="outlined">
                    <View className="gap-3">
                      <Text accessibilityRole="header" className="text-lg font-display-semibold text-ink">{t("owner.professionals.accessTitle")}</Text>
                      {!professional.userId ? (
                        <>
                          <Input autoCapitalize="none" keyboardType="email-address" label={t("owner.professionals.inviteEmailLabel")} onChangeText={setInviteEmail} placeholder={t("examples.email")} testID="professional-invite-email" value={inviteEmail} />
                          <Button disabled={invite.isPending || !inviteEmail.includes("@")} label={t("owner.professionals.sendInvite")} onPress={() => { setInviteStatus(null); invite.mutate(inviteEmail.trim()); }} size="sm" testID="professional-invite-send" />
                        </>
                      ) : (
                        <Button disabled={invite.isPending} label={t("owner.professionals.resendInvite")} onPress={() => { setInviteStatus(null); invite.mutate(undefined); }} size="sm" testID="professional-invite-resend" />
                      )}
                      {inviteStatus ? <Text accessibilityLiveRegion="polite" className={`text-sm font-sans-medium ${inviteStatus.variant === "error" ? "text-danger-500" : "text-success-500"}`} testID="professional-invite-status">{inviteStatus.message}</Text> : null}
                    </View>
                  </Card>
                ) : null}

                {professional.userId && signedIn && professional.active ? <TeamAccess onRemoved={back} professionalId={professional.id} userId={professional.userId} /> : null}

                <CompensationEditor professional={professional} onFeedback={notify} />
                {/* Only the first position counts: opening an editor above must not move the screen. */}
                <View onLayout={({ nativeEvent }) => { const { y } = nativeEvent.layout; setServices((at) => (at?.id === id ? at : { id, y })); }}>
                  <ProfessionalServicesEditor professional={professional} onFeedback={notify} />
                </View>

                <Button
                  disabled={toggle.isPending}
                  label={professional.active ? t("common.deactivate") : t("common.activate")}
                  onPress={() => (professional.active ? deactivateConfirm.ask(professional.id) : toggle.mutate({ active: true, id: professional.id }))}
                  testID="professional-toggle"
                  variant={professional.active ? "danger" : "primary"}
                />
              </>
            ) : null}
            <Toast message={feedback?.message ?? ""} onDismiss={() => setFeedback(null)} variant={feedback?.variant ?? "info"} visible={feedback !== null} />
            <ConfirmDialog
              body={t("confirm.deactivateProfessional.body")}
              busy={toggle.isPending}
              cancelLabel={t("common.cancel")}
              confirmLabel={t("common.deactivate")}
              onCancel={deactivateConfirm.cancel}
              onConfirm={() => deactivateConfirm.confirm((professionalId) => toggle.mutate({ active: false, id: professionalId }, { onSettled: deactivateConfirm.cancel }))}
              title={t("confirm.deactivateProfessional.title")}
              visible={deactivateConfirm.target !== null}
            />
          </View>
        </View>
      </KeyboardAwareScrollView>
    </BandScreen>
  );
}
