import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";

import { AgendaCard } from "../../src/components/domain/AgendaCard";
import { listOwnerAgenda } from "../../src/features/appointments/agenda-query";
import { listMyProfessionalAgenda } from "../../src/features/appointments/professional-agenda";
import { PackagePaidPrompt } from "../../src/features/packages/PackagePaidPrompt";
import { shouldAskPackagePaid } from "../../src/features/packages/rules";
import i18n from "../../src/i18n";

const row = {
  created_at: "2026-12-01T10:00:00Z", customer_id: "c1", customer_name: "Ana", customer_package_id: "cp1", customer_phone: null, ends_at: "2026-12-03T13:30:00Z", id: "a1", notes: null, occupied_until: "2026-12-03T13:30:00Z",
  package_completed_before: 0, package_name: "Noiva", package_paid: false, professional_buffer_minutes_snapshot: 0, professional_id: "b1", professional_name: "Bruno", professional_service_id: "ps1",
  service_duration_minutes_snapshot: 30, service_id: "s1", service_name_snapshot: "Corte", service_price_cents_snapshot: 5000, shop_id: "shop", source: "owner", starts_at: "2026-12-03T13:00:00Z", status: "scheduled", updated_at: "2026-12-01T10:00:00Z",
};
const normalRow = { ...row, customer_package_id: null, package_completed_before: 0, package_name: null, package_paid: null };

describe("the agenda RPCs carry the package columns", () => {
  it("owner agenda", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [row, normalRow], error: null });
    const [pack, normal] = await listOwnerAgenda({ rpc } as never, { limit: 100, offset: 0, rangeEnd: "2026-12-04", rangeStart: "2026-12-03", shopId: "shop" });

    expect([pack.packageName, pack.customerPackageId, pack.packagePaid, pack.packageCompletedBefore]).toEqual(["Noiva", "cp1", false, 0]);
    expect([normal.packageName, normal.customerPackageId, normal.packagePaid, normal.packageCompletedBefore]).toEqual([null, null, false, 0]);
  });

  it("professional agenda", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ ...row, package_completed_before: 2, package_paid: true }], error: null });
    const [pack] = await listMyProfessionalAgenda({ rpc } as never, { limit: 100, offset: 0, rangeEnd: "2026-12-04", rangeStart: "2026-12-03" });

    expect([pack.packageName, pack.packagePaid, pack.packageCompletedBefore]).toEqual(["Noiva", true, 2]);
  });
});

describe("shouldAskPackagePaid", () => {
  const appointment = { customerPackageId: "cp1", packageCompletedBefore: 0, packageName: "Noiva", packagePaid: false };

  it("asks the owner when the first appointment of an unpaid package is completed", () => {
    expect(shouldAskPackagePaid(appointment, "owner")).toBe(true);
  });

  it.each([
    ["a professional", appointment, "professional"],
    ["a customer", appointment, "customer"],
    ["an already paid package", { ...appointment, packagePaid: true }, "owner"],
    ["a later completion", { ...appointment, packageCompletedBefore: 1 }, "owner"],
    ["a normal appointment", { customerPackageId: null, packageCompletedBefore: 0, packageName: null, packagePaid: false }, "owner"],
  ])("does not ask for %s", (_name, value, role) => {
    expect(shouldAskPackagePaid(value, role as "owner")).toBe(false);
  });
});

describe("the package tag and the prompt", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  const card = (packageName?: string) => React.createElement(AgendaCard, {
    actions: { complete: false, confirm: false, noShow: false }, appointmentId: "a1", busy: false, customerName: "Ana", onComplete: jest.fn(), onConfirm: jest.fn(), onNoShow: jest.fn(), onOpen: jest.fn(),
    packageName, status: "scheduled", testPrefix: "owner", timeLabel: "10:00",
  });

  it("an agenda card shows the package name as a tag, and none for a normal appointment", async () => {
    const view = await render(card("Noiva"));

    expect(screen.getByTestId("owner-package-tag-a1")).toHaveTextContent("Noiva");
    await view.unmount();
    await render(card(undefined));
    expect(screen.queryByTestId("owner-package-tag-a1")).toBeNull();
  });

  it("'Pacote pago?' says which package, 'Sim' marks it and 'Agora não' only closes", async () => {
    const onYes = jest.fn();
    const onLater = jest.fn();

    await render(React.createElement(PackagePaidPrompt, { busy: false, onLater, onYes, packageName: "Noiva", visible: true }));
    expect(screen.getByText("Pacote pago?")).toBeTruthy();
    expect(screen.getByText(/Noiva/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("package-paid-later"));
    expect(onLater).toHaveBeenCalled();
    expect(onYes).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("package-paid-yes"));
    expect(onYes).toHaveBeenCalled();
  });

  it("renders nothing when not visible", async () => {
    await render(React.createElement(PackagePaidPrompt, { busy: false, onLater: jest.fn(), onYes: jest.fn(), packageName: "Noiva", visible: false }));

    expect(screen.queryByText("Pacote pago?")).toBeNull();
  });
});
