import { useSupabaseSession } from "../../providers/AppProviders";
import { useOptionalCurrentShop } from "../shops/CurrentShopProvider";
import { useAtOwnShop } from "../shops/use-at-own-shop";

// Setup applies only to the owner's own business: visiting another shop must not trigger /setup or the business agreement (D1).
export function useSetupPending(): boolean {
  const { profile } = useSupabaseSession();
  const shopCtx = useOptionalCurrentShop();
  const atOwnShop = useAtOwnShop();

  return profile?.role === "owner" && atOwnShop && shopCtx?.shop?.ready === false;
}

// An owner accepts the business agreement only at their own open business (D1); terms and privacy are asked everywhere.
export function useBusinessAgreementDue(): boolean {
  const atOwnShop = useAtOwnShop();
  const setupPending = useSetupPending();

  return atOwnShop && !setupPending;
}
