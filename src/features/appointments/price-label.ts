import type { TFunction } from "i18next";

import { priceText } from "../services/price-text";
import type { Appointment } from "./types";

// What a customer sees for an appointment: its price, "A combinar" while the business has not agreed one (a price on request has none until then), or "Pacote" for a package appointment
// (the customer never sees the item's share of the package, only the package's own price on the package screens).
export const appointmentPriceLabel = (t: TFunction, appointment: Pick<Appointment, "customerPackageItemId" | "servicePriceCentsSnapshot">) =>
  appointment.customerPackageItemId ? t("packages.summaryPackage") : priceText(t, appointment.servicePriceCentsSnapshot);
