import { useTranslation } from "react-i18next";

import { PrivacyDataScreen } from "../../../src/features/account/PrivacyDataScreen";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function PrivacyScreen() {
  const { t } = useTranslation();
  const { profile } = useSupabaseSession();

  if (profile?.role === "owner") {
    return <PrivacyDataScreen allowDelete={false} note={t("owner.profile.privacyNote")} showBusiness />;
  }

  return <PrivacyDataScreen allowDelete />;
}
