import { fireEvent, render } from "@testing-library/react-native";
import React from "react";

import { PeriodButtons, rangeForPeriod } from "../../src/features/reports/PeriodControls";
import i18n from "../../src/i18n";

describe("PeriodControls", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("rangeForPeriod returns exact 7-day, month-to-date, and 90-day ranges", () => {
    expect(rangeForPeriod("week", "2026-10-15")).toEqual({ end: "2026-10-15", start: "2026-10-09" });
    expect(rangeForPeriod("month", "2026-10-15")).toEqual({ end: "2026-10-15", start: "2026-10-01" });
    expect(rangeForPeriod("quarter", "2026-10-15")).toEqual({ end: "2026-10-15", start: "2026-07-18" });
  });

  it("PeriodButtons renders week, month, and quarter with prefix testIDs, highlights active, and calls onChange", async () => {
    const onChange = jest.fn();
    const view = await render(React.createElement(PeriodButtons, { onChange, period: "month", testPrefix: "revenue" }));

    expect(view.getByTestId("revenue-period-week").props.className).toContain("bg-transparent");
    expect(view.getByTestId("revenue-period-month").props.className).toContain("bg-ink");
    expect(view.getByTestId("revenue-period-quarter").props.className).toContain("bg-transparent");

    expect(view.getByTestId("revenue-period-week").props.accessibilityLabel).toBe(i18n.t("professional.reports.periodWeek"));
    expect(view.getByTestId("revenue-period-month").props.accessibilityLabel).toBe(i18n.t("professional.reports.periodMonth"));
    expect(view.getByTestId("revenue-period-quarter").props.accessibilityLabel).toBe(i18n.t("professional.reports.periodQuarter"));

    await fireEvent.press(view.getByTestId("revenue-period-quarter"));
    expect(onChange).toHaveBeenCalledWith("quarter");

    await fireEvent.press(view.getByTestId("revenue-period-week"));
    expect(onChange).toHaveBeenCalledWith("week");
  });

  it("PeriodButtons supports the earnings testID prefix", async () => {
    const view = await render(React.createElement(PeriodButtons, { onChange: jest.fn(), period: "week", testPrefix: "earnings" }));

    expect(view.getByTestId("earnings-period-week").props.className).toContain("bg-ink");
    expect(view.getByTestId("earnings-period-month").props.className).toContain("bg-transparent");
    expect(view.getByTestId("earnings-period-quarter").props.className).toContain("bg-transparent");
  });
});
