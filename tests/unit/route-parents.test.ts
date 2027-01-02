import { parentOf, routePattern } from "../../src/lib/navigation/parents";

describe("routePattern", () => {
  it("drops route groups and a trailing index", () => {
    expect(routePattern(["(professional)", "clients", "[id]"])).toBe("/clients/[id]");
    expect(routePattern(["(customer)", "(tabs)", "book", "service"])).toBe("/book/service");
    expect(routePattern(["(professional)", "my-profile", "index"])).toBe("/my-profile");
    expect(routePattern(["(owner)", "manage"])).toBe("/manage");
    expect(routePattern([])).toBe("/");
  });
});

describe("parentOf", () => {
  it("profile sub-screens go back to the profile hub of their role", () => {
    // The manual plan flow: the owner's and the professional's each go back to their own list or "O que agendar?".
    expect(parentOf("/recurrence-manual", { from: "type" })).toBe("/book-type");
    expect(parentOf("/professional-recurrence-manual")).toBe("/my-profile/recurrence");
    expect(parentOf("/professional-recurrence-manual", { from: "type", localDate: "2099-12-10" })).toBe("/professional-book-type?localDate=2099-12-10");
    expect(parentOf("/shop-profile")).toBe("/manage");
    expect(parentOf("/me/account")).toBe("/profile");
    expect(parentOf("/me/security")).toBe("/profile");
    expect(parentOf("/my-profile/availability")).toBe("/my-profile");
    expect(parentOf("/owner-profile/privacy")).toBe("/settings");
  });

  it("nested screens go back one level", () => {
    expect(parentOf("/me/security/password")).toBe("/me/security");
    expect(parentOf("/me/language")).toBe("/me/settings");
    expect(parentOf("/my-profile/security/password")).toBe("/my-profile/security");
    expect(parentOf("/owner-profile/security/password")).toBe("/owner-profile/security");
  });

  it("a client opened from anywhere goes back to the full list", () => {
    expect(parentOf("/clients/[id]")).toBe("/clients");
    expect(parentOf("/clients/new")).toBe("/clients");
  });

  it("manage screens go back to Manage and their forms to their lists", () => {
    expect(parentOf("/professionals")).toBe("/manage");
    expect(parentOf("/professional-profile")).toBe("/professionals");
    expect(parentOf("/service-form")).toBe("/services");
    expect(parentOf("/service-categories")).toBe("/services");
    expect(parentOf("/customer-detail")).toBe("/customers");
    expect(parentOf("/customer-form")).toBe("/customers");
    expect(parentOf("/customer-form", { from: "detail", id: "x" })).toBe("/customer-detail?id=x");
    expect(parentOf("/customer-form", { from: "detail" })).toBe("/customers");
    expect(parentOf("/recurrence-conflicts")).toBe("/monthly-customers");
  });

  it("notification screens go back to the role's home", () => {
    expect(parentOf("/notifications")).toBe("/home");
    expect(parentOf("/professional-notifications")).toBe("/my-agenda");
    expect(parentOf("/owner-notifications")).toBe("/agenda");
  });

  it("owner move goes back to the agenda it came from", () => {
    expect(parentOf("/owner-move-appointment")).toBe("/agenda");
    expect(parentOf("/owner-move-appointment", { from: "agenda" })).toBe("/agenda");
    expect(parentOf("/owner-move-appointment", { from: "mine" })).toBe("/my-professional-agenda");
  });

  it("booking steps go back one step keeping the choices made so far", () => {
    const params = { professionalId: "b1", professionalServiceId: "bs1", localDate: "2026-11-02", shopId: "s1" };

    expect(parentOf("/book/professional", params)).toBe("/home");
    expect(parentOf("/book/service", params)).toBe("/book/professional?shopId=s1");
    expect(parentOf("/book/date", params)).toBe("/book/service?shopId=s1&professionalId=b1");
    expect(parentOf("/book/time", params)).toBe("/book/date?shopId=s1&professionalId=b1&professionalServiceId=bs1");
    expect(parentOf("/book/review", params)).toBe("/book/time?shopId=s1&professionalId=b1&professionalServiceId=bs1&localDate=2026-11-02");
  });

  it("the service step goes back to the categories when one was chosen, and keeps it further on", () => {
    const params = { categoryId: "c1", professionalId: "b1", professionalServiceId: "bs1", localDate: "2026-11-02", shopId: "s1" };

    expect(parentOf("/book/category", params)).toBe("/book/professional?shopId=s1");
    expect(parentOf("/book/service", params)).toBe("/book/category?shopId=s1&professionalId=b1");
    expect(parentOf("/book/date", params)).toBe("/book/service?shopId=s1&professionalId=b1&categoryId=c1");
  });

  it("roots and unknown routes have no parent", () => {
    expect(parentOf("/home")).toBeNull();
    expect(parentOf("/my-agenda")).toBeNull();
    expect(parentOf("/no-such-screen")).toBeNull();
  });
});

describe("the booking type step", () => {
  it("is reached from the agendas, and the flows opened from it go back to it", () => {
    expect(parentOf("/book-type")).toBe("/agenda");
    expect(parentOf("/professional-book-type")).toBe("/my-agenda");
    for (const [pattern, normal] of [["/appointment-form", "/agenda"], ["/package-sell", "/packages"], ["/recurrence-manual", "/monthly-customers"]] as const) {
      expect(parentOf(pattern, { from: "type" })).toBe("/book-type");
      expect(parentOf(pattern, {})).toBe(normal);
    }
  });

  it("gives the slot back to the professional's type step so it can be chosen again", () => {
    const slot = { from: "type", localDate: "2026-12-10", startsAt: "2026-12-10T12:30:00Z", until: "2026-12-10T13:00:00Z" };

    expect(parentOf("/professional-book", slot)).toBe("/professional-book-type?localDate=2026-12-10&startsAt=2026-12-10T12%3A30%3A00Z&until=2026-12-10T13%3A00%3A00Z");
    expect(parentOf("/professional-package-sell", { ...slot, customerId: "c1" })).toBe("/professional-book-type?localDate=2026-12-10&startsAt=2026-12-10T12%3A30%3A00Z&until=2026-12-10T13%3A00%3A00Z");
    expect(parentOf("/professional-book", { from: "type" })).toBe("/professional-book-type");
  });

  it("a flow opened from a client goes back to that client; from nowhere, to the agenda or the list", () => {
    expect(parentOf("/professional-book", { customerId: "c1" })).toBe("/clients/c1");
    expect(parentOf("/professional-book", { customerId: "c1", from: "new-client" })).toBe("/clients/new");
    expect(parentOf("/professional-book", {})).toBe("/my-agenda");
    expect(parentOf("/professional-package-sell", { customerId: "c1" })).toBe("/clients/c1");
    expect(parentOf("/professional-package-sell", {})).toBe("/clients");
    expect(parentOf("/appointment-form", { customerId: "c1" })).toBe("/customer-detail?id=c1");
    expect(parentOf("/appointment-form", {})).toBe("/agenda");
    expect(parentOf("/appointment-form", { from: "type" })).toBe("/book-type");
    expect(parentOf("/package-sell", { customerId: "c1" })).toBe("/customer-detail?id=c1");
    expect(parentOf("/package-sell", {})).toBe("/packages");
    expect(parentOf("/package-sell", { from: "type" })).toBe("/book-type");
  });
});

describe("hub /me parents when there is no shop", () => {
  it("routes /me to / and /me/* and /notifications directly to /me when hasShop is false", () => {
    expect(parentOf("/me", {}, { hasShop: false })).toBe("/");
    expect(parentOf("/notifications", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/account", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/security", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/settings", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/privacy", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/about", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/recurrence", {}, { hasShop: false })).toBe("/me");
    expect(parentOf("/me/packages", {}, { hasShop: false })).toBe("/me");
  });

  it("keeps nested sub-screen parents unchanged when hasShop is false", () => {
    expect(parentOf("/me/security/password", {}, { hasShop: false })).toBe("/me/security");
    expect(parentOf("/me/language", {}, { hasShop: false })).toBe("/me/settings");
    expect(parentOf("/me/package", {}, { hasShop: false })).toBe("/me/packages");
  });

  it("keeps /me/* pointing to /profile on a shop host", () => {
    expect(parentOf("/me/account", {}, { hasShop: true })).toBe("/profile");
    expect(parentOf("/me/packages", {}, { hasShop: true })).toBe("/profile");
  });
});

describe("own business customer side parents (contract 6, D2)", () => {
  it.each([
    ["/business", { hasShop: true, ownPanel: "/settings" }, "/settings"],
    ["/home", { hasShop: true, ownPanel: "/settings" }, "/settings"],
    ["/appointments", { hasShop: true, ownPanel: "/settings" }, "/settings"],
    ["/profile", { hasShop: true, ownPanel: "/settings" }, "/settings"],
    ["/book", { hasShop: true, ownPanel: "/settings" }, "/settings"],
    ["/business", { hasShop: true, ownPanel: "/my-profile" }, "/my-profile"],
    ["/home", { hasShop: true, ownPanel: "/my-profile" }, "/my-profile"],
    ["/appointments", { hasShop: true, ownPanel: "/my-profile" }, "/my-profile"],
    ["/profile", { hasShop: true, ownPanel: "/my-profile" }, "/my-profile"],
    ["/book", { hasShop: true, ownPanel: "/my-profile" }, "/my-profile"],
    ["/business", { hasShop: true, ownPanel: null }, "/home"],
    ["/home", { hasShop: true, ownPanel: null }, null],
    ["/appointments", { hasShop: true, ownPanel: null }, null],
    ["/profile", { hasShop: true, ownPanel: null }, null],
    ["/book", { hasShop: true, ownPanel: null }, null],
    ["/me/account", { hasShop: true, ownPanel: "/my-profile" }, "/profile"],
    ["/me/account", { hasShop: false, ownPanel: null }, "/me"],
  ] as const)("%s with %j -> %s", (pattern, options, expected) => {
    expect(parentOf(pattern, {}, options as never)).toBe(expected);
  });

  it("keeps booking step parents when viewing own shop as a customer", () => {
    const params = { localDate: "2026-11-02", professionalId: "b1", professionalServiceId: "bs1", shopId: "s1" };

    expect(parentOf("/book/review", params, { hasShop: true, ownPanel: "/settings" })).toBe("/book/time?shopId=s1&professionalId=b1&professionalServiceId=bs1&localDate=2026-11-02");
  });
});
