import i18n from "../../src/i18n";
import { appointmentPriceLabel } from "../../src/features/appointments/price-label";

const base = { customerPackageItemId: null, servicePriceCentsSnapshot: 4000 as number | null };

describe("appointmentPriceLabel (what a customer sees on an appointment)", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("is the price of the appointment", () => {
    expect(appointmentPriceLabel(i18n.t, base)).toBe("R$ 40,00");
  });

  it("is 'A combinar' while the business has not agreed the price, and the agreed value afterwards", () => {
    expect(appointmentPriceLabel(i18n.t, { ...base, servicePriceCentsSnapshot: null })).toBe("A combinar");
    expect(appointmentPriceLabel(i18n.t, { ...base, servicePriceCentsSnapshot: 12000 })).toBe("R$ 120,00");
  });

  it("is 'Pacote' for a package appointment, never the item's share", () => {
    expect(appointmentPriceLabel(i18n.t, { ...base, customerPackageItemId: "i1", servicePriceCentsSnapshot: 4546 })).toBe("Pacote");
  });
});
