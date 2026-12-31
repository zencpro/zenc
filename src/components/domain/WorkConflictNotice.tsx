import { useTranslation } from "react-i18next";

import { useWorkConflict } from "../../features/account/use-work-conflict";
import { formatInstantInShopTime } from "../../lib/dates/shop-time";
import { WarningMark } from "./WarningMark";

export function WorkConflictNotice({ endsAt, testID = "work-conflict-notice" }: { endsAt: string | null; testID?: string }) {
  const { t } = useTranslation();
  const end = endsAt ? formatInstantInShopTime(new Date(endsAt)).localTime : "";

  return <WarningMark action={t("book.workConflict.body", { end })} testID={testID} text={t("book.workConflict.title")} />;
}

export function WorkConflictBanner({
  durationMinutes,
  startsAt,
  testID,
}: {
  durationMinutes: number | null;
  startsAt: string | null;
  testID?: string;
}) {
  const conflict = useWorkConflict(startsAt, durationMinutes);

  return conflict.data?.hasConflict ? <WorkConflictNotice endsAt={conflict.data.endsAt} testID={testID} /> : null;
}
