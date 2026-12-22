import { useTranslation } from "react-i18next";

import { CustomerProfileMenu } from "../../../src/features/account/CustomerProfileMenu";
import { SignInPrompt } from "../../../src/features/auth/SignInPrompt";
import { useSupabaseSession } from "../../../src/providers/AppProviders";

export default function CustomerProfileScreen() {
  const { t } = useTranslation();
  const { session } = useSupabaseSession();

  if (!session) {
    return <SignInPrompt body={t("visitor.signInProfileBody")} testID="profile-sign-in" title={t("visitor.signInProfileTitle")} />;
  }

  return <CustomerProfileMenu />;
}
