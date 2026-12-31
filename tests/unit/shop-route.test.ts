import { closedShopAction, closedShopAllows, resolveShopRoute } from "../../src/features/shops/shop-route";

const base = { canRedirect: true, currentSlug: "alfa", mySlug: null, role: null, signedIn: false, status: "ready", workPath: false, workPlaceError: false } as const;

describe("resolveShopRoute", () => {
  it.each([
    // Contract 4 rows 1-25
    ["1. visitor on hub", { ...base, currentSlug: null, status: "no-slug" }, { kind: "app" }],
    ["2. plain customer on hub", { ...base, currentSlug: null, role: "customer", signedIn: true, status: "no-slug" }, { kind: "app" }],
    ["3. owner / partner on hub", { ...base, currentSlug: null, mySlug: "alfa", role: "owner", signedIn: true, status: "no-slug" }, { kind: "app" }],
    ["4. professional on hub", { ...base, currentSlug: null, mySlug: "alfa", role: "professional", signedIn: true, status: "no-slug" }, { kind: "app" }],
    ["5. owner / partner on own /", { ...base, mySlug: "alfa", role: "owner", shopReady: true, signedIn: true }, { kind: "app" }],
    ["6. professional on own /", { ...base, mySlug: "alfa", role: "professional", shopReady: true, signedIn: true }, { kind: "app" }],
    ["7. owner / partner on other /home", { ...base, currentSlug: "beta", mySlug: "alfa", role: "owner", shopReady: true, signedIn: true }, { kind: "app" }],
    ["8. professional on other /home", { ...base, currentSlug: "beta", mySlug: "alfa", role: "professional", shopReady: true, signedIn: true }, { kind: "app" }],
    ["9. owner / partner on other /agenda", { ...base, currentSlug: "beta", mySlug: "alfa", role: "owner", shopReady: true, signedIn: true, workPath: true }, { kind: "redirect", preservePath: true, slug: "alfa" }],
    ["10. professional on hub /my-agenda", { ...base, currentSlug: null, mySlug: "alfa", role: "professional", signedIn: true, status: "no-slug", workPath: true }, { kind: "redirect", preservePath: true, slug: "alfa" }],
    ["11. owner / partner on own /business", { ...base, mySlug: "alfa", role: "owner", shopReady: true, signedIn: true }, { kind: "app" }],
    ["12. professional on own /book/review", { ...base, mySlug: "alfa", role: "professional", shopReady: true, signedIn: true }, { kind: "app" }],
    ["13. staff loading workPlace", { ...base, mySlug: undefined, role: "owner", shopReady: true, signedIn: true }, { kind: "wait" }],
    ["14. staff (offline) on own /agenda", { ...base, mySlug: null, role: "owner", shopReady: true, signedIn: true, workPath: true, workPlaceError: true }, { kind: "app" }],
    ["15. staff (offline) on own closed shop", { ...base, mySlug: null, role: "owner", shopReady: false, signedIn: true, workPath: true, workPlaceError: true }, { kind: "app" }],
    ["16. visitor on unknown slug", { ...base, status: "not-found" }, { kind: "not-found" }],
    ["17. owner on unknown slug /home", { ...base, currentSlug: "nope", mySlug: "alfa", role: "owner", signedIn: true, status: "not-found" }, { kind: "not-found" }],
    ["18. owner on unknown slug /agenda", { ...base, currentSlug: "nope", mySlug: "alfa", role: "owner", signedIn: true, status: "not-found", workPath: true }, { kind: "redirect", preservePath: true, slug: "alfa" }],
    ["19. visitor on closed shop", { ...base, shopReady: false }, { kind: "coming-soon" }],
    ["20. customer on closed shop", { ...base, role: "customer", shopReady: false, signedIn: true }, { kind: "coming-soon" }],
    ["21. owner on own closed shop", { ...base, mySlug: "alfa", role: "owner", shopReady: false, signedIn: true }, { kind: "app" }],
    ["22. owner on other closed shop", { ...base, currentSlug: "beta", mySlug: "alfa", role: "owner", shopReady: false, signedIn: true }, { kind: "coming-soon" }],
    ["23. professional on own closed shop", { ...base, mySlug: "alfa", role: "professional", shopReady: false, signedIn: true }, { kind: "app" }],
    ["24. native owner on other shop /agenda", { ...base, canRedirect: false, currentSlug: "beta", mySlug: "alfa", role: "owner", shopReady: true, signedIn: true, workPath: true }, { kind: "app" }],
    ["25. native owner with no devSlug", { ...base, canRedirect: false, currentSlug: null, mySlug: "alfa", role: "owner", signedIn: true, status: "no-slug" }, { kind: "bare" }],
    // Additional existing states
    ["visitor on a shop", base, { kind: "app" }],
    ["visitor, shop loading", { ...base, status: "loading" }, { kind: "wait" }],
    ["visitor, lookup failed", { ...base, status: "error" }, { kind: "error" }],
    ["customer on a shop", { ...base, role: "customer", signedIn: true }, { kind: "app" }],
    ["owner with no shop yet", { ...base, mySlug: null, role: "owner", signedIn: true }, { kind: "app" }],
    ["an open shop", { ...base, shopReady: true }, { kind: "app" }],
  ] as const)("%s", (_name, input, expected) => {
    expect(resolveShopRoute(input as never)).toEqual(expected);
  });
});

describe("closed shop pages", () => {
  it.each(["/reset-password", "/privacidade", "/termos", "/contrato"])("%s is always reachable", (path) => {
    expect(closedShopAllows(path)).toBe(true);
  });

  it.each(["/login", "/forgot-password"])("%s is reachable only after the staff chose to sign in", (path) => {
    expect(closedShopAllows(path)).toBe(false);
    expect(closedShopAllows(path, true)).toBe(true);
  });

  it.each(["/", "/signup", "/home", "/agenda", "/book/professional"])("%s shows the closed page, even for staff", (path) => {
    expect(closedShopAllows(path)).toBe(false);
    expect(closedShopAllows(path, true)).toBe(false);
  });

  it("offers staff a way in when signed out, and a way out when signed in", () => {
    expect(closedShopAction(false)).toBe("staff-login");
    expect(closedShopAction(true)).toBe("sign-out");
  });
});
