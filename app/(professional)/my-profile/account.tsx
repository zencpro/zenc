import { useQuery } from "@tanstack/react-query";

import { AccountDetailsScreen } from "../../../src/features/account/AccountDetailsScreen";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { getMyProfessionalProfile, updateMyProfessionalProfile } from "../../../src/features/professionals/api";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

const INVALIDATE_KEYS = [["my-professional-profile"]] as const;

export default function ProfessionalAccountScreen() {
  const { profile: sessionProfile, supabase } = useSupabaseSession();
  const profile = useMyProfile();
  const professional = useQuery({ queryFn: () => getMyProfessionalProfile(supabase), queryKey: ["my-professional-profile", sessionProfile?.userId] });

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
      onSave={(draft) => updateMyProfessionalProfile(supabase, { avatarUrl: professional.data?.avatarUrl ?? null, bio: draft.bio ?? null })}
      ready={Boolean(professional.data)}
      role="professional"
      savedMessageKey="professional.profile.saved"
      saveErrorKey="professional.profile.saveError"
      stored={{ bio: professional.data?.bio ?? "", fullName: professional.data?.name ?? "" }}
      testPrefix="professional"
    />
  );
}
