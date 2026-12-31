import { useOptionalCurrentShop } from "./CurrentShopProvider";
import { useMyWorkPlace } from "./my-shop";

// True when the caller is at the address of the business where they work.
export function useAtOwnShop(): boolean {
  const shopCtx = useOptionalCurrentShop();
  const mine = useMyWorkPlace();
  const slug = shopCtx?.slug ?? shopCtx?.shop?.slug ?? null;

  if (!mine.data) return false;
  if (slug) return mine.data.slug === slug;

  return Boolean(shopCtx?.shop?.id && mine.data.shopId && shopCtx.shop.id === mine.data.shopId);
}
