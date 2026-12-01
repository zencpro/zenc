import { useTranslation } from "react-i18next";
import { Text } from "react-native";

// "Nenhum profissional faz X": a service of a package that nobody performs (not standard, assigned to no professional).
export function NoProfessionalHint({ service, testID }: { service: string; testID: string }) {
  const { t } = useTranslation();

  return <Text className="text-xs font-sans text-warning-500" testID={testID}>{t("packages.noProfessional", { service })}</Text>;
}
