import { fireEvent, render } from "@testing-library/react-native";
import type { TFunction } from "i18next";
import React from "react";

import { CalendarPopup } from "../../src/components/domain/CalendarPopup";
import { ConfirmDialog } from "../../src/components/domain/ConfirmDialog";
import { DateField } from "../../src/components/ui/DateField";
import { agendaDateYears } from "../../src/features/appointments/agenda-dates";
import { reminderWhatsappUrl } from "../../src/features/appointments/agenda-reminder";
import { allPages } from "../../src/features/appointments/all-pages";
import i18n from "../../src/i18n";

describe("agendaDateYears", () => {
  it("loads previous year in January", () => {
    expect(agendaDateYears("2026-01-10", "2026-01-10")).toEqual([2025, 2026]);
  });

  it("loads next year in December", () => {
    expect(agendaDateYears("2026-12-20", "2026-12-20")).toEqual([2026, 2027]);
  });

  it("always includes this year and next year when alwaysNextYear is true", () => {
    expect(agendaDateYears("2026-06-15", "2026-06-15", true)).toEqual([2026, 2027]);
    expect(agendaDateYears("2026-01-10", "2026-06-15", true)).toEqual([2025, 2026, 2027]);
  });
});

describe("allPages", () => {
  it("keeps fetching after exactly 100 rows until a short page ends the loop", async () => {
    const offsets: number[] = [];
    const rows = await allPages(async (offset) => {
      offsets.push(offset);
      return offset === 0 ? Array.from({ length: 100 }, (_, i) => i) : [];
    });

    expect(offsets).toEqual([0, 100]);
    expect(rows).toHaveLength(100);
  });

  it("collects 250 rows across three pages", async () => {
    const offsets: number[] = [];
    const rows = await allPages(async (offset) => {
      offsets.push(offset);
      if (offset === 0) return Array.from({ length: 100 }, (_, i) => i);
      if (offset === 100) return Array.from({ length: 100 }, (_, i) => i + 100);
      return Array.from({ length: 50 }, (_, i) => i + 200);
    });

    expect(offsets).toEqual([0, 100, 200]);
    expect(rows).toHaveLength(250);
    expect(rows[249]).toBe(249);
  });

  it("propagates an error in the middle", async () => {
    const boom = new Error("middle page failed");

    await expect(
      allPages(async (offset) => {
        if (offset === 100) throw boom;
        return Array.from({ length: 100 }, (_, i) => i);
      }),
    ).rejects.toBe(boom);
  });
});

describe("reminderWhatsappUrl", () => {
  const t = ((key: string, values?: Record<string, string>) => `${key}:${values?.name ?? ""}:${values?.service ?? ""}:${values?.date ?? ""}:${values?.time ?? ""}`) as unknown as TFunction;
  const now = new Date("2026-10-15T12:00:00Z");

  it("returns null for past appointments", () => {
    expect(
      reminderWhatsappUrl(
        t,
        { customerName: "Ana", customerPhone: "11999990000", serviceNameSnapshot: "Cut", startsAt: "2026-10-15T12:00:00Z", status: "scheduled" },
        { localDate: "2026-10-15", localTime: "09:00" },
        now,
      ),
    ).toBeNull();
  });

  it("returns null when customer has no phone", () => {
    expect(
      reminderWhatsappUrl(
        t,
        { customerName: "Ana", customerPhone: null, serviceNameSnapshot: "Cut", startsAt: "2026-10-16T12:00:00Z", status: "scheduled" },
        { localDate: "2026-10-16", localTime: "09:00" },
        now,
      ),
    ).toBeNull();
  });

  it("does not remind of an appointment that is not going to happen", () => {
    for (const status of ["cancelled", "completed", "no_show"]) {
      expect(reminderWhatsappUrl(t, { customerName: "Ana", customerPhone: "11999990000", serviceNameSnapshot: "Cut", startsAt: "2026-10-16T12:00:00Z", status }, { localDate: "2026-10-16", localTime: "09:00" }, now)).toBeNull();
    }
  });

  it("writes the date the way people read it", async () => {
    const before = i18n.language;
    await i18n.changeLanguage("pt");
    const url = reminderWhatsappUrl(t, { customerName: "Ana", customerPhone: "11999990000", serviceNameSnapshot: "Cut", startsAt: "2026-10-16T12:00:00Z", status: "scheduled" }, { localDate: "2026-10-16", localTime: "09:00" }, now);
    expect(decodeURIComponent(url ?? "")).toContain("16/10/2026");
    await i18n.changeLanguage(before);
  });

  it("builds a WhatsApp link for future appointments with phone", () => {
    const url = reminderWhatsappUrl(
      t,
      { customerName: "Ana", customerPhone: "11999990000", serviceNameSnapshot: "Cut", startsAt: "2026-10-16T12:00:00Z", status: "scheduled" },
      { localDate: "2026-10-16", localTime: "09:00" },
      now,
    );

    expect(url).toContain("https://wa.me/5511999990000?text=");
  });
});

describe("step 0 shared UI props", () => {
  beforeAll(async () => i18n.changeLanguage("en"));

  it("ConfirmDialog inline renders without a Modal", async () => {
    const view = await render(
      React.createElement(ConfirmDialog, {
        body: "Body",
        cancelLabel: "Back",
        confirmLabel: "Confirm",
        inline: true,
        onCancel: jest.fn(),
        onConfirm: jest.fn(),
        title: "Title",
        visible: true,
      }),
    );

    expect(JSON.stringify(view.toJSON())).not.toContain('"type":"Modal"');
    expect(view.getByTestId("confirm-dialog")).toBeTruthy();
  });

  it("CalendarPopup renders a dot for markedDates", async () => {
    const view = await render(
      React.createElement(CalendarPopup, {
        markedDates: ["2026-10-20"],
        onClose: jest.fn(),
        onSelect: jest.fn(),
        title: "Choose date",
        value: "2026-10-15",
        visible: true,
      }),
    );

    expect(view.getByTestId("date-picker-day-2026-10-20-dot")).toBeTruthy();
    expect(view.queryByTestId("date-picker-day-2026-10-21-dot")).toBeNull();
  });

  it("CalendarPopup allows selectableDates outside max", async () => {
    const onSelect = jest.fn();
    const view = await render(
      React.createElement(CalendarPopup, {
        max: "2026-10-18",
        onClose: jest.fn(),
        onSelect,
        selectableDates: ["2026-10-25"],
        title: "Choose date",
        value: "2026-10-15",
        visible: true,
      }),
    );

    expect(view.getByTestId("date-picker-day-2026-10-24")).toBeDisabled();
    expect(view.getByTestId("date-picker-day-2026-10-25")).not.toBeDisabled();
    await fireEvent.press(view.getByTestId("date-picker-day-2026-10-25"));
    expect(onSelect).toHaveBeenCalledWith("2026-10-25");
  });

  it("DateField hideLabel hides visible label while keeping accessibilityLabel", async () => {
    const view = await render(
      React.createElement(DateField, {
        hideLabel: true,
        label: "Agenda date",
        onChange: jest.fn(),
        testID: "agenda-date",
        value: "2026-10-15",
      }),
    );

    expect(view.queryByText("Agenda date")).toBeNull();
    expect(view.getByTestId("agenda-date").props.accessibilityLabel).toContain("Agenda date");
  });
});
