import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CalendarPlus, Search, Store } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";

import { InfoPopup } from "../../components/domain/InfoPopup";
import { MenuBlock, type MenuRowItem } from "../../components/domain/MenuBlock";
import { useSupabaseSession } from "../../providers/AppProviders";
import { listPublicProfessionals } from "../professionals/api";
import { useSetupPending } from "../setup/use-setup-pending";
import { canLeaveBusiness } from "./can-leave-business";
import { useOptionalCurrentShop } from "./CurrentShopProvider";
import { useMyWorkPlace } from "./my-shop";
import { useOpenHub } from "./use-open-hub";

// Is there somebody to book with at the own business? As customers, staff follow the customer's rules and never book with themselves.
// "unknown" while it loads or when it failed.
function useCanBookHere(): "yes" | "no" | "unknown" {
  const { supabase } = useSupabaseSession();
  const setupPending = useSetupPending();
  const shop = useOptionalCurrentShop()?.shop;
  const workPlace = useMyWorkPlace().data;
  const shopId = shop?.id ?? "";
  const open = Boolean(shopId) && !setupPending && shop?.selfBooking !== false;
  const team = useQuery({ enabled: open, queryFn: () => listPublicProfessionals(supabase, shopId), queryKey: ["public-professionals", shopId] }).data;

  if (!open) return "no";
  if (!team || !workPlace) return "unknown";

  return team.some((professional) => professional.id !== workPlace.professionalId) ? "yes" : "no";
}

// "Agendar para mim" of Conta and Perfil: the row (null when it leads nowhere) and the window that asks where.
export function useBookForMe(): { item: MenuRowItem | null; popup: ReactNode } {
  const { t } = useTranslation();
  const router = useRouter();
  const openHub = useOpenHub();
  const shopName = useOptionalCurrentShop()?.shop?.name ?? "";
  const here = useCanBookHere();
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  const bookHere = () => router.push("/book");
  const row = (onPress: () => void): MenuRowItem => ({ icon: CalendarPlus, key: "book-for-me", label: t("staffMenu.bookForMe"), onPress });

  // The installed app holds one business: there is no "where" to ask.
  if (!canLeaveBusiness()) return { item: here === "yes" ? row(bookHere) : null, popup: null };

  return {
    item: row(here === "no" ? openHub : () => setAsking(true)),
    popup: (
      <InfoPopup onClose={close} testID="book-for-me-popup" title={t("staffMenu.whereTitle")} visible={asking}>
        <MenuBlock
          items={[
            { hint: t("staffMenu.hereHint"), icon: Store, key: "book-here", label: shopName, onPress: () => { close(); bookHere(); } },
            { hint: t("staffMenu.elsewhereHint"), icon: Search, key: "book-elsewhere", label: t("staffMenu.elsewhere"), onPress: () => { close(); openHub(); } },
          ]}
        />
      </InfoPopup>
    ),
  };
}
