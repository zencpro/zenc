import { useTranslation } from "react-i18next";

import { useWorkConflict } from "../../features/account/use-work-conflict";
import { WarningMark } from "./WarningMark";

// get_my_work_place and my_work_conflict do not return the work business timezone, so show the hour in the device timezone.
function formatDeviceTime(instant: Date) {
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", hourCycle: "h23", minute: "2-digit" }).format(instant);
}

export function WorkConflictNotice({ endsAt, testID = "work-conflict-notice" }: { endsAt: string | null; testID?: string }) {
  const { t } = useTranslation();
  const end = endsAt ? formatDeviceTime(new Date(endsAt)) : "";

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
