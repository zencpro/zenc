import { useTranslation } from "react-i18next";

import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { WarningMark } from "./WarningMark";

export function WorkConflictNotice({ endsAt, testID = "work-conflict-notice" }: { endsAt: string | null; testID?: string }) {
  const { t } = useTranslation();
  const end = endsAt ? formatInstantInShopTime(new Date(endsAt)).localTime : "";

  return <WarningMark action={t("book.workConflict.body", { end })} testID={testID} text={t("book.workConflict.title")} />;
}
