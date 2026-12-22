import { isHubAccountPanel } from "../../src/features/hub/account-panel";

describe("isHubAccountPanel", () => {
  it("opens as a right-hand panel on wide screens when on /me without a shop", () => {
    expect(isHubAccountPanel({ hasShop: false, segments: ["(customer)", "me"], width: 1280 })).toBe(true);
    expect(isHubAccountPanel({ hasShop: false, segments: ["(customer)", "me", "account"], width: 900 })).toBe(true);
  });

  it("stays full screen on phones, on shop hosts, and outside /me", () => {
    expect(isHubAccountPanel({ hasShop: false, segments: ["(customer)", "me"], width: 390 })).toBe(false);
    expect(isHubAccountPanel({ hasShop: true, segments: ["(customer)", "me"], width: 1280 })).toBe(false);
    expect(isHubAccountPanel({ hasShop: false, segments: ["(customer)", "(tabs)", "home"], width: 1280 })).toBe(false);
  });
});
