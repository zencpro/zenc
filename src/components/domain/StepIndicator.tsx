import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";

import { BOOKING_STEPS, stepHref, stepNumber } from "../../features/booking/steps";
import type { BookingIds, BookingStep } from "../../features/booking/steps";
import { useHasCategoryStep } from "../../features/booking/use-has-category-step";
import { StepBar } from "./StepBar";

export function StepIndicator({ current, ids }: { current: BookingStep; ids: BookingIds }) {
  const { t } = useTranslation();
  const router = useRouter();
  const hasCategories = useHasCategoryStep(ids.shopId, ids.professionalId);
  const steps = BOOKING_STEPS.filter((step) => step !== "category" || hasCategories || current === "category");

  return (
    <StepBar
      canSelect={(key) => stepHref(key as BookingStep, ids) !== null}
      currentKey={current}
      label={t("book.stepOf", { current: stepNumber(current, steps), name: t(`book.steps.${current}`), total: steps.length })}
      onSelect={(key) => {
        const href = stepHref(key as BookingStep, ids);

        if (href) router.dismissTo(href as never);
      }}
      steps={steps.map((step) => ({ key: step, label: t(`book.steps.${step}`) }))}
    />
  );
}
