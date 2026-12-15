import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { TimeSlotPicker } from "../../src/components/domain/TimeSlotPicker";

const slots = [
  { time: "09:00", status: "free" as const },
  { time: "09:30", status: "selected" as const },
  { time: "10:00", status: "occupied" as const },
];

describe("TimeSlotPicker", () => {
  it("renders every slot's time", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots, onSelectSlot: jest.fn() }));

    expect(view.getByText("09:00")).toBeTruthy();
    expect(view.getByText("09:30")).toBeTruthy();
    expect(view.getByText("10:00")).toBeTruthy();
  });

  it("calls onSelectSlot when a free slot is pressed", async () => {
    const onSelectSlot = jest.fn();
    const view = await render(React.createElement(TimeSlotPicker, { slots, onSelectSlot }));

    await fireEvent.press(view.getByTestId("time-slot-09:00"));

    expect(onSelectSlot).toHaveBeenCalledWith("09:00");
  });

  it("does not call onSelectSlot when an occupied slot is pressed", async () => {
    const onSelectSlot = jest.fn();
    const view = await render(React.createElement(TimeSlotPicker, { slots, onSelectSlot }));

    await fireEvent.press(view.getByTestId("time-slot-10:00"));

    expect(onSelectSlot).not.toHaveBeenCalled();
  });

  it("sets accessibilityState.disabled on occupied slots and .selected on the selected slot", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots, onSelectSlot: jest.fn() }));

    expect(view.getByTestId("time-slot-10:00").props.accessibilityState).toEqual(
      expect.objectContaining({ disabled: true }),
    );
    expect(view.getByTestId("time-slot-09:30").props.accessibilityState).toEqual(
      expect.objectContaining({ selected: true }),
    );
    expect(view.getByTestId("time-slot-09:00").props.accessibilityState).toEqual(
      expect.objectContaining({ selected: false, disabled: false }),
    );
  });

  function getScale(element: ReturnType<typeof render> extends Promise<infer T> ? T : never, testID: string) {
    // The scale lives on an outer Animated.View: Reanimated's web animated components
    // drop NativeWind className styles, so the classed Pressable sits inside it.
    const style = element.getByTestId(`${testID}-scale`).props.style;
    const flattened = Array.isArray(style) ? Object.assign({}, ...style) : (style ?? {});
    const transform = flattened.transform as Array<{ scale?: number }> | undefined;

    return transform?.find((entry) => "scale" in entry)?.scale;
  }

  it("re-scales a slot up when it becomes selected via a prop change, and back down when deselected", async () => {
    const initialSlots = [
      { time: "09:00", status: "free" as const },
      { time: "09:30", status: "selected" as const },
    ];
    const view = await render(React.createElement(TimeSlotPicker, { slots: initialSlots, onSelectSlot: jest.fn() }));

    expect(getScale(view, "time-slot-09:00")).toBe(1);
    expect(getScale(view, "time-slot-09:30")).toBe(1.03);

    const nextSlots = [
      { time: "09:00", status: "selected" as const },
      { time: "09:30", status: "free" as const },
    ];
    await view.rerender(React.createElement(TimeSlotPicker, { slots: nextSlots, onSelectSlot: jest.fn() }));

    expect(getScale(view, "time-slot-09:00")).toBe(1.03);
    expect(getScale(view, "time-slot-09:30")).toBe(1);
  });

  const layout = (width: number) => ({ nativeEvent: { layout: { height: 100, width, x: 0, y: 0 } } });
  const widthOf = (view: Awaited<ReturnType<typeof render>>, time: string) => {
    const style = view.getByTestId(`time-slot-${time}`).props.style;
    const flattened = Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : (style ?? {});

    return flattened.width as number | undefined;
  };
  const five = ["09:00", "09:30", "10:00", "10:30", "11:00"].map((time) => ({ time, status: "free" as const }));

  it("centres a grid of at most 328px whose rows stay left-aligned", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots, onSelectSlot: jest.fn(), testID: "picker" }));

    expect(view.getByTestId("picker").props.className).toContain("items-center");
    expect(view.getByTestId("picker-grid").props.className).toContain("max-w-[328px]");
    expect(view.getByTestId("picker-grid").props.className).toContain("w-full");
    expect(view.getByTestId("picker-grid").props.className).toContain("flex-wrap");
  });

  it("gives each slot a quarter of the grid minus the gaps, so 4 always fit: 300px -> 69", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots: five, onSelectSlot: jest.fn(), testID: "picker" }));

    await fireEvent(view.getByTestId("picker-grid"), "layout", layout(300));
    for (const { time } of five) expect(widthOf(view, time)).toBe(69);
  });

  it("320px (a 360px phone minus its padding) -> 74, and the 328px cap -> 76", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots: five, onSelectSlot: jest.fn(), testID: "picker" }));

    await fireEvent(view.getByTestId("picker-grid"), "layout", layout(320));
    expect(widthOf(view, "09:00")).toBe(74);
    // A wider container: the grid itself stops at 328px (max-w), so that is the width it reports.
    await fireEvent(view.getByTestId("picker-grid"), "layout", layout(328));
    expect(widthOf(view, "09:00")).toBe(76);
  });

  it("keeps the old 76px until the grid is measured", async () => {
    const view = await render(React.createElement(TimeSlotPicker, { slots: five, onSelectSlot: jest.fn(), testID: "picker" }));

    expect(widthOf(view, "09:00")).toBe(76);
  });

  it("a busy slot is tappable, shows its badge and is as tall as a free one", async () => {
    const onSelectSlot = jest.fn();
    const view = await render(React.createElement(TimeSlotPicker, { slots: [{ time: "09:00", status: "free" as const }, { badge: "Pedro", time: "09:30", status: "busy" as const }], onSelectSlot }));

    expect(view.getByText("Pedro")).toBeTruthy();
    expect(view.getByTestId("time-slot-09:30").props.accessibilityState.disabled).toBe(false);
    expect(view.getByTestId("time-slot-09:30").props.className).toContain("h-slot-height");
    expect(view.getByTestId("time-slot-09:30").props.className).toContain("border-accent");
    expect(view.getByTestId("time-slot-09:30").props.className).not.toContain("dashed");
    await fireEvent.press(view.getByTestId("time-slot-09:30"));
    expect(onSelectSlot).toHaveBeenCalledWith("09:30");
  });
});
