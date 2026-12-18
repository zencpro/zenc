import { render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";

import type { Appointment } from "../../src/features/appointments/types";
import { useAppointmentCards } from "../../src/features/appointments/use-appointment-cards";
import i18n from "../../src/i18n";

const appointment = {
  customerPackageItemId: null, priceOnRequest: false, professionalId: "b1", servicePriceCentsSnapshot: 4000, serviceNameSnapshot: "Corte", shopId: "s1", startsAt: "2026-08-17T12:00:00Z", status: "scheduled",
} as Appointment;

// The names come with each appointment (the customer's lists span businesses): no lookup, so nothing loads later.
async function read(value: Appointment) {
  function Probe() {
    return React.createElement(Text, { testID: "probe" }, JSON.stringify(useAppointmentCards()(value)));
  }
  const view = await render(React.createElement(Probe));

  return JSON.parse(view.getByTestId("probe").props.children as string) as Record<string, string>;
}

describe("useAppointmentCards", () => {
  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("uses translated fallbacks when an appointment carries no business or professional", async () => {
    await i18n.changeLanguage("pt");

    await expect(read(appointment)).resolves.toMatchObject({ priceLabel: "R$ 40,00", professionalName: "Profissional", shopName: "Estabelecimento" });
  });

  it("takes the names and the time zone from the appointment's own business", async () => {
    await i18n.changeLanguage("pt");
    const own = { ...appointment, business: { name: "Barbearia Alfa", timezone: "America/Manaus" }, professionalName: "João" } as unknown as Appointment;

    const card = await read(own);

    expect(card).toMatchObject({ professionalName: "João", shopName: "Barbearia Alfa", timeLabel: "08:00" });
    expect(card.dateLabel).toMatch(/^seg.*17.*ago/i);
  });
});
