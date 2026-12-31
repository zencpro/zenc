import React from "react";
import { View } from "react-native";
import { render } from "@testing-library/react-native";

jest.mock("lucide-react-native", () => {
  const icon = (name: string) => (props: Record<string, unknown>) =>
    jest.requireActual("react").createElement(jest.requireActual("react-native").View, { ...props, testID: `icon-${name}` });

  return {
    Calendar: icon("Calendar"),
    Clock: icon("Clock"),
    Scissors: icon("Scissors"),
  };
});

import { AppointmentCard } from "../../src/components/domain/AppointmentCard";
import { EmptyState } from "../../src/components/domain/EmptyState";
import { ServiceCard } from "../../src/components/domain/ServiceCard";

describe("neutral icons", () => {
  it("EmptyState renders Calendar by default, not Scissors", async () => {
    const view = await render(React.createElement(EmptyState, { title: "Nothing here" }));

    expect(view.getByTestId("icon-Calendar")).toBeTruthy();
    expect(view.queryByTestId("icon-Scissors")).toBeNull();
  });

  it("EmptyState renders a custom icon when provided", async () => {
    const Custom = () => React.createElement(View, { testID: "custom-icon" });
    const view = await render(React.createElement(EmptyState, { icon: Custom, title: "Nothing here" }));

    expect(view.getByTestId("custom-icon")).toBeTruthy();
    expect(view.queryByTestId("icon-Calendar")).toBeNull();
    expect(view.queryByTestId("icon-Scissors")).toBeNull();
  });

  it("ServiceCard renders no Scissors icon and no extra icon gap while keeping name, duration, and price", async () => {
    const view = await render(
      React.createElement(ServiceCard, { durationMinutes: 30, name: "Standard session", priceCents: 6500 }),
    );

    const nameNode = view.getByText("Standard session");

    expect(view.queryByTestId("icon-Scissors")).toBeNull();
    expect(nameNode.parent?.props.className).toContain("flex-1");
    expect(nameNode.parent?.props.className).toContain("min-w-0");
    expect(nameNode.parent?.parent?.props.className ?? "").not.toContain("gap-2");
    expect(nameNode).toBeTruthy();
    expect(view.getByText("30 min")).toBeTruthy();
    expect(view.getByText("R$ 65,00")).toBeTruthy();
  });

  it("AppointmentCard renders no Scissors icon", async () => {
    const view = await render(
      React.createElement(AppointmentCard, {
        dateLabel: "Thu, Aug 18",
        professionalName: "Alex",
        serviceName: "Standard session",
        shopName: "Studio Alfa",
        status: "confirmed",
        timeLabel: "14:30",
      }),
    );

    expect(view.queryByTestId("icon-Scissors")).toBeNull();
    expect(view.getAllByTestId("icon-Calendar").length).toBeGreaterThanOrEqual(1);
  });
});
