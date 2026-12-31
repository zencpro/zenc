import { useQuery, useQueryClient } from "@tanstack/react-query";

import { AccountDetailsScreen } from "../../../src/features/account/AccountDetailsScreen";
import { CLAIM_RECORDS_KEYS, updateMyProfile } from "../../../src/features/account/api";
import { phoneDigits } from "../../../src/features/account/phone";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { getMyProfessionalProfile, updateMyProfessionalProfile } from "../../../src/features/professionals/api";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

const INVALIDATE_KEYS = [["my-professional-profile"], ["my-profile"]] as const;

export default function ProfessionalAccountScreen() {
  const { profile: sessionProfile, supabase } = useSupabaseSession();
  const queryClient = useQueryClient();
  const profile = useMyProfile();
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", sessionProfile?.userId] });
  const storedPhone = phoneDigits(profile.data?.phone ?? "");

  return (
    <AccountDetailsScreen
      avatarName={professional.data?.name ?? ""}
      avatarPath={profile.data?.avatarPath}
      avatarUri={profile.data?.avatarUrl ?? professional.data?.avatarUrl}
      invalidateKeys={INVALIDATE_KEYS}
      isLoading={Boolean(profile.isLoading || professional.isLoading)}
      loadError={profile.error ?? professional.error}
      // Customers see the professional card photo from professionals.avatar_url, so keep it synced with server bio.
      onAvatarUploaded={async (publicUrl) => {
        if (!professional.data) throw new Error("Professional profile not loaded.");
        await updateMyProfessionalProfile(supabase, { avatarUrl: publicUrl, bio: professional.data.bio });
      }}
      onRetry={() => {
        if (profile.error) void profile.refetch();
        if (professional.error) void professional.refetch();
      }}
      onSave={async (draft) => {
        if (!profile.data || !professional.data) return;
        if ((draft.phone ?? "") !== storedPhone) {
          // Save phone before bio so PHONE_TAKEN aborts cleanly without touching the professional card.
          await updateMyProfile(supabase, {
            fullName: profile.data.fullName || professional.data.name,
            nickname: profile.data.nickname ?? null,
            phone: draft.phone?.trim() || null,
          });
          // Saving a phone can join customer records even if the bio update below fails.
          for (const key of ["my-profile", ...CLAIM_RECORDS_KEYS]) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
        await updateMyProfessionalProfile(supabase, { avatarUrl: professional.data.avatarUrl ?? null, bio: draft.bio ?? null });
      }}
      ready={Boolean(profile.data && professional.data)}
      role="professional"
      savedMessageKey="professional.profile.saved"
      saveErrorKey="professional.profile.saveError"
      stored={{ bio: professional.data?.bio ?? "", fullName: professional.data?.name ?? "", phone: storedPhone }}
      testPrefix="professional"
    />
  );
}
