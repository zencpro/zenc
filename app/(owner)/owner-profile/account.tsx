import { AccountDetailsScreen } from "../../../src/features/account/AccountDetailsScreen";
import { updateMyStaffProfile } from "../../../src/features/account/api";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

const INVALIDATE_KEYS = [["my-profile"]] as const;

export default function OwnerAccountScreen() {
  const { supabase } = useSupabaseSession();
  const profile = useMyProfile();

  return (
    <AccountDetailsScreen
      avatarName={profile.data?.fullName ?? ""}
      avatarPath={profile.data?.avatarPath}
      avatarUri={profile.data?.avatarUrl}
      invalidateKeys={INVALIDATE_KEYS}
      isLoading={Boolean(profile.isLoading)}
      loadError={profile.error}
      onRetry={() => { void profile.refetch(); }}
      onSave={(draft) => updateMyStaffProfile(supabase, { fullName: draft.fullName, nickname: draft.nickname ?? null })}
      ready={Boolean(profile.data)}
      role="owner"
      savedMessageKey="profile.saved"
      saveErrorKey="profile.saveError"
      stored={{ fullName: profile.data?.fullName ?? "", nickname: profile.data?.nickname ?? "" }}
      testPrefix="owner"
    />
  );
}
