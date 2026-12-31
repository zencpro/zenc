import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform } from "react-native";

import { MyWorkCard } from "../../src/features/hub/MyWorkCard";
import type { MyWorkPlace } from "../../src/features/shops/my-shop";
import i18n from "../../src/i18n";

const workPlace: MyWorkPlace = {
  professionalId: "p1",
  role: "partner",
  shopId: "s1",
  shopName: "Barbearia Alfa",
  slug: "alfa",
};

describe("MyWorkCard", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders title, shop name, role label, and opens the shop URL on web", async () => {
    const assign = jest.fn();
    const originalLocation = globalThis.window?.location;
    const originalBase = process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
    process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = "zencpro.app";
    Object.defineProperty(globalThis.window, "location", {
      configurable: true,
      value: { assign, hostname: "zencpro.app", port: "", protocol: "https:" },
    });

    try {
      jest.replaceProperty(Platform, "OS", "web");
      const view = await render(React.createElement(MyWorkCard, { workPlace }));

      expect(view.getByText(i18n.t("hub.myWork.title"))).toBeTruthy();
      expect(view.getByText("Barbearia Alfa")).toBeTruthy();
      expect(view.getByText(i18n.t("owner.roles.partner"))).toBeTruthy();
      expect(view.getByTestId("hub-my-work").props.accessibilityRole).toBe("link");

      await fireEvent.press(view.getByTestId("hub-my-work"));
      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledWith("https://alfa.zencpro.app/");
    } finally {
      if (originalBase === undefined) delete process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN;
      else process.env.EXPO_PUBLIC_SHOP_BASE_DOMAIN = originalBase;
      if (originalLocation === undefined) delete (globalThis.window as { location?: Location }).location;
      else Object.defineProperty(globalThis.window, "location", { configurable: true, value: originalLocation });
    }
  });

  it.each(["owner", "partner", "professional"] as const)("uses owner.roles.%s for role label", async (role) => {
    const view = await render(React.createElement(MyWorkCard, { onPress: jest.fn(), workPlace: { ...workPlace, role } }));

    expect(view.getByText(i18n.t(`owner.roles.${role}`))).toBeTruthy();
    expect(view.getByTestId("hub-my-work").props.accessibilityRole).toBe("button");
  });
});
