import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { getShopBySlug, updateShopContact } from "../../src/features/shops/api";
import { EMPTY_ADDRESS } from "../../src/features/shops/address";
import { SelfBookingCard } from "../../src/features/shops/SelfBookingCard";
import i18n from "../../src/i18n";
import { toDomainError } from "../../src/lib/errors/domain-errors";

const reading = (row: Record<string, unknown>) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [row], error: null }) }) }) }) }) as never;

describe("self-booking setting", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it.each([[{}, true], [{ self_booking_enabled: true }, true], [{ self_booking_enabled: false }, false]])("reads %j as %s", async (row, expected) => {
    expect((await getShopBySlug(reading(row), "x"))?.selfBooking).toBe(expected);
  });

  it("saves the switch with the rest of the business, and leaves it alone when not given", async () => {
    const eq = jest.fn().mockResolvedValue({ error: null });
    const update = jest.fn().mockReturnValue({ eq });
    const client = { from: () => ({ update }) } as never;
    const input = { address: EMPTY_ADDRESS, phone: "", whatsapp: "" };

    await updateShopContact(client, "s1", { ...input, selfBooking: false });
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ self_booking_enabled: false }));

    await updateShopContact(client, "s1", input);
    expect(update.mock.calls[1][0]).not.toHaveProperty("self_booking_enabled");
  });

  it("shows the switch with what it does", async () => {
    const onChange = jest.fn();
    const view = await render(React.createElement(SelfBookingCard, { onChange, value: true }));

    expect(view.getByText("Clientes podem agendar pelo app")).toBeTruthy();
    expect(view.getByTestId("shop-self-booking").props.value).toBe(true);
    await fireEvent(view.getByTestId("shop-self-booking"), "valueChange", false);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("says who books when the server refuses", () => {
    expect(toDomainError({ code: "P0057" }).code).toBe("SELF_BOOKING_OFF");
    expect(i18n.t("errors.codes.SELF_BOOKING_OFF")).toBe("Os agendamentos são feitos pelo estabelecimento.");
  });
});
