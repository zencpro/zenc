import { useQuery } from "@tanstack/react-query";

import { AccountDetailsScreen } from "../../../src/features/account/AccountDetailsScreen";
import { updateMyProfile } from "../../../src/features/account/api";
import { phoneDigits } from "../../../src/features/account/phone";
import { useMyProfile } from "../../../src/features/account/use-my-profile";
import { listMyCustomers } from "../../../src/features/customers/api";
import { useCurrentShop } from "../../../src/features/shops/CurrentShopProvider";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

const INVALIDATE_KEYS = [["my-customers"], ["my-profile"]] as const;

export default function AccountScreen() {
  const { session, supabase } = useSupabaseSession();
  const profile = useMyProfile();
  const shopId = useCurrentShop().shop?.id ?? "";
  const userId = session?.user.id ?? "";
  const customers = useQuery({ enabled: Boolean(shopId && userId), queryFn: () => listMyCustomers(supabase, shopId, userId), queryKey: ["my-customers", userId, shopId] });
  const customer = customers.data?.[0];
  // The account is the source; a shop's record only fills a phone the account does not have yet.
  const storedPhone = phoneDigits(profile.data?.phone ?? customer?.phone ?? "");
  const storedFullName = profile.data?.fullName || customer?.fullName || "";
  const storedNickname = profile.data?.nickname ?? "";

  return (
    <AccountDetailsScreen
      avatarName={storedFullName}
      avatarPath={profile.data?.avatarPath}
      avatarUri={profile.data?.avatarUrl}
      invalidateKeys={INVALIDATE_KEYS}
      isLoading={Boolean(profile.isLoading)}
      loadError={profile.error}
      onRetry={() => { void profile.refetch(); }}
      onSave={(draft) => updateMyProfile(supabase, {
        fullName: draft.fullName,
        nickname: draft.nickname?.trim() || null,
        phone: draft.phone?.trim() || null,
      })}
      ready={Boolean(profile.data)}
      role="customer"
      savedMessageKey="profile.saved"
      saveErrorKey="profile.saveError"
      stored={{ fullName: storedFullName, nickname: storedNickname, phone: storedPhone }}
      testPrefix="profile"
    />
  );
}
