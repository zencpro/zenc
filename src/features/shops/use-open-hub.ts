import { useRouter } from "expo-router";
import { Platform } from "react-native";

import { shopBaseDomain } from "./host";
import { hubUrl } from "./hub-url";

// Leaves the shop for the Zenc hub: on the web a full load of the bare address, which also drops the shop.
export function useOpenHub(): () => void {
  const router = useRouter();

  return () => {
    if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(hubUrl(shopBaseDomain(), window.location));
    else router.replace("/");
  };
}
