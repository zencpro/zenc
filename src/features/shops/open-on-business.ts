import { useRouter } from "expo-router";
import { Linking, Platform } from "react-native";

import { useCurrentShop } from "./CurrentShopProvider";
import { shopBaseDomain } from "./host";
import { itemActionUrl } from "./item-address";

// For an action that depends on a business's own rules (window, hours, self-booking, theme): here when the item is this address's business,
// otherwise on that business's address. The web loads it (the session cookie is shared); the app, which has no subdomains, opens the browser.
export function useOpenOnBusiness() {
  const router = useRouter();
  const current = useCurrentShop().shop?.slug ?? null;

  return (slug: string | null | undefined, path: string) => {
    if (!slug || slug === current) {
      router.push(path as never);
    } else if (Platform.OS === "web") {
      window.location.assign(itemActionUrl(slug, path, window.location, shopBaseDomain()));
    } else {
      void Linking.openURL(`https://${slug}.${shopBaseDomain()}${path}`);
    }
  };
}
