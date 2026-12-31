import { useSupabaseSession } from "../../providers/AppProviders";
import { useCurrentShop } from "../shops/CurrentShopProvider";
import { useMyWorkPlace } from "../shops/my-shop";

// Setup applies only to the owner's own business: visiting another shop must not trigger /setup or the business agreement (D1).
export function useSetupPending(): boolean {
  const { profile } = useSupabaseSession();
  const { shop, slug } = useCurrentShop();
  const mine = useMyWorkPlace();
  const atOwnShop = Boolean(mine.data?.slug && slug && mine.data.slug === slug);

  return profile?.role === "owner" && atOwnShop && shop?.ready === false;
}
