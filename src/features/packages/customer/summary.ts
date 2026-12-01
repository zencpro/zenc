import type { TFunction } from "i18next";

import type { Language } from "../../../i18n/language";
import { formatDateNumeric } from "../../../lib/i18n/format";
import { remainingServicesText } from "../format";
import type { PackageItemProgress, SoldPackage } from "../types";

// Items with something still open: what "Marcar" can book.
export const openItems = (sold: Pick<SoldPackage, "items">): PackageItemProgress[] => sold.items.filter((item) => item.remaining > 0);

// Active or waiting for the business: what the customer's Home shows.
export const isCurrentPackage = (sold: Pick<SoldPackage, "status">) => sold.status === "active" || sold.status === "pending";

// "Noiva · faltam 3 serviços · válido até 15/02/2027", or "Noiva · Aguardando confirmação" for a request.
export function packageSummary(t: TFunction, language: Language, sold: Pick<SoldPackage, "expiresOn" | "name" | "remainingTotal" | "status">) {
  if (sold.status === "pending") return `${sold.name} · ${t("packages.status.pending")}`;

  const parts = [sold.name, remainingServicesText(t, sold.remainingTotal)];

  if (sold.expiresOn) parts.push(t("owner.packages.validUntil", { date: formatDateNumeric(sold.expiresOn, language) }).toLowerCase());

  return parts.join(" · ");
}
