import type { TFunction } from "i18next";

import { formatPriceBRL } from "../../components/domain/ServiceCard";

// "R$ 40,00", or "A combinar" for a service whose price is agreed with the customer (no price).
export const priceText = (t: TFunction, priceCents: number | null | undefined, priceOnRequest = false) =>
  priceOnRequest || priceCents === null || priceCents === undefined ? t("common.priceOnRequest") : formatPriceBRL(priceCents);
