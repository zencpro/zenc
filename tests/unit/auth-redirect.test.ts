import { resolveAuthRedirect } from "../../src/features/auth/session";

const sessionStub = { user: { id: "u1" } } as never;

it.each(["privacidade", "termos", "contrato"])("lets a signed-out visitor read /%s", (segment) => {
  expect(resolveAuthRedirect({ profileRole: null, segments: [segment], session: null })).toBeNull();
});

describe("pending legal documents", () => {
  it("sends a signed-in user with pending documents to /accept-terms", () => {
    expect(resolveAuthRedirect({ pendingLegal: true, profileRole: "customer", segments: ["(customer)", "(tabs)", "home"], session: sessionStub })).toBe("/accept-terms");
  });

  it("leaves /accept-terms, the legal documents and sign-out alone", () => {
    for (const segments of [["accept-terms"], ["privacidade"], ["termos"], ["contrato"]]) {
      expect(resolveAuthRedirect({ pendingLegal: true, profileRole: "customer", segments, session: sessionStub })).toBeNull();
    }
  });

  it("sends a user with nothing pending away from /accept-terms", () => {
    expect(resolveAuthRedirect({ pendingLegal: false, profileRole: "customer", segments: ["accept-terms"], session: sessionStub })).toBe("/");
  });

  it("does not interfere while signed out", () => {
    expect(resolveAuthRedirect({ pendingLegal: true, profileRole: null, segments: ["(auth)", "login"], session: null })).toBeNull();
  });
});

describe("owner setup pending", () => {
  const owner = { profileRole: "owner", session: sessionStub } as const;

  it.each(["agenda", "revenue", "manage", "settings"])("sends the owner from the %s tab to /setup", (tab) => {
    expect(resolveAuthRedirect({ ...owner, ownerSetupPending: true, segments: ["(owner)", tab] })).toBe("/setup");
  });

  it.each(["shop", "services", "professionals", "professional-new", "professional-profile", "schedule", "appearance", "setup", "shop-link"])("lets the owner open /%s while pending", (screen) => {
    expect(resolveAuthRedirect({ ...owner, ownerSetupPending: true, segments: ["(owner)", screen] })).toBeNull();
  });

  it("sends an owner with nothing pending away from /setup", () => {
    expect(resolveAuthRedirect({ ...owner, ownerSetupPending: false, segments: ["(owner)", "setup"] })).toBe("/agenda");
  });

  it("never affects other roles", () => {
    expect(resolveAuthRedirect({ ownerSetupPending: true, profileRole: "customer", segments: ["(customer)", "(tabs)", "home"], session: sessionStub })).toBeNull();
  });
});

describe("visitor browsing without login", () => {
  it.each([
    [[]],
    [["index"]],
  ])("sends signed-out visitors on %j to /home", (segments) => {
    expect(resolveAuthRedirect({ profileRole: null, segments, session: null })).toBe("/home");
  });

  it.each([
    [[]],
    [["index"]],
  ])("keeps bare-domain %j public when signed out (renders hub)", (segments) => {
    expect(resolveAuthRedirect({ hasShop: false, profileRole: null, segments, session: null })).toBeNull();
  });

  it.each([
    [["(customer)", "(tabs)", "home"]],
    [["(customer)", "(tabs)", "appointments"]],
    [["(customer)", "(tabs)", "profile"]],
    [["(customer)", "business"]],
    [["(customer)", "(tabs)", "book"]],
    [["(customer)", "(tabs)", "book", "professional"]],
    [["(customer)", "(tabs)", "book", "category"]],
    [["(customer)", "(tabs)", "book", "service"]],
    [["(customer)", "(tabs)", "book", "date"]],
    [["(customer)", "(tabs)", "book", "time"]],
    [["(customer)", "(tabs)", "book", "review"]],
  ])("allows signed-out access to %j", (segments) => {
    expect(resolveAuthRedirect({ profileRole: null, segments, session: null })).toBeNull();
  });

  it.each([
    [["(customer)", "me", "account"]],
    [["(customer)", "me", "packages"]],
    [["(customer)", "me", "recurrence"]],
    [["(customer)", "notifications"]],
    [["(customer)", "reschedule"]],
    [["(owner)", "agenda"]],
    [["(professional)", "my-agenda"]],
  ])("still redirects signed-out visitors from %j to /login", (segments) => {
    expect(resolveAuthRedirect({ profileRole: null, segments, session: null })).toBe("/login");
  });
});

describe("pending booking return after login", () => {
  const reviewHref = "/book/review?shopId=s1&professionalId=p1&professionalServiceId=ps1&localDate=2099-08-17&startsAt=2099-08-17T12%3A00%3A00Z";

  it("sends a customer leaving auth to the stored review instead of /", () => {
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: "customer", segments: ["(auth)", "login"], session: sessionStub })).toBe(reviewHref);
  });

  it("prefers /accept-terms over the stored review", () => {
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, pendingLegal: true, profileRole: "customer", segments: ["(auth)", "login"], session: sessionStub })).toBe("/accept-terms");
  });

  it("prefers /invite over the stored review", () => {
    expect(resolveAuthRedirect({ inviteEntry: true, pendingBookingHref: reviewHref, profileRole: "customer", segments: ["(auth)", "login"], session: sessionStub })).toBe("/invite");
  });

  it("goes back to the stored review right after login, before the profile has loaded", () => {
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: null, segments: ["(auth)", "login"], session: sessionStub })).toBe(reviewHref);
  });

  it("goes back to the stored review after accepting the new terms", () => {
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: "customer", segments: ["accept-terms"], session: sessionStub })).toBe(reviewHref);
    expect(resolveAuthRedirect({ profileRole: "customer", segments: ["accept-terms"], session: sessionStub })).toBe("/");
  });

  it("keeps the stored review for staff accounts too", () => {
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: "owner", segments: ["(auth)", "login"], session: sessionStub })).toBe(reviewHref);
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: "professional", segments: ["(auth)", "login"], session: sessionStub })).toBe(reviewHref);
    expect(resolveAuthRedirect({ pendingBookingHref: reviewHref, profileRole: "owner", segments: ["accept-terms"], session: sessionStub })).toBe(reviewHref);
  });
});

describe("dual-role auth redirect (contract 5)", () => {
  const reviewHref = "/book/review?shopId=s1&professionalId=p1&professionalServiceId=ps1&localDate=2099-08-17&startsAt=2099-08-17T12%3A00%3A00Z";

  it.each([
    ["1. visitor on hub", { hasShop: false, isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: null, segments: [], session: null, workPlaceError: false }, null],
    ["2. visitor on shop root", { hasShop: true, isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: null, segments: [], session: null, workPlaceError: false }, "/home"],
    ["3. owner leaving login on other shop with pending booking", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: reviewHref, profileRole: "owner", segments: ["(auth)", "login"], session: sessionStub, workPlaceError: false }, reviewHref],
    ["4. professional leaving login on other shop with pending booking", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: reviewHref, profileRole: "professional", segments: ["(auth)", "login"], session: sessionStub, workPlaceError: false }, reviewHref],
    ["5. owner leaving login on own shop with pending booking", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: reviewHref, profileRole: "owner", segments: ["(auth)", "login"], session: sessionStub, workPlaceError: false }, reviewHref],
    ["6. owner on accept-terms with pending booking", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: reviewHref, profileRole: "owner", segments: ["accept-terms"], session: sessionStub, workPlaceError: false }, reviewHref],
    ["7. owner on own customer home", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: null, profileRole: "owner", segments: ["(customer)", "(tabs)", "home"], session: sessionStub, workPlaceError: false }, null],
    ["8. owner on other customer home while setup pending", { isOwnShop: false, ownerSetupPending: true, pendingBookingHref: null, profileRole: "owner", segments: ["(customer)", "(tabs)", "home"], session: sessionStub, workPlaceError: false }, null],
    ["9. professional on own /business", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(customer)", "business"], session: sessionStub, workPlaceError: false }, null],
    ["10. professional on other /book/review", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(customer)", "(tabs)", "book", "review"], session: sessionStub, workPlaceError: false }, null],
    ["11. owner on own /agenda", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: null, profileRole: "owner", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, null],
    ["12. owner on own /agenda while setup pending", { isOwnShop: true, ownerSetupPending: true, pendingBookingHref: null, profileRole: "owner", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, "/setup"],
    ["13. owner on other /agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "owner", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, "/"],
    ["14. owner offline on /agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "owner", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: true }, null],
    ["15. professional on own /my-agenda", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(professional)", "my-agenda"], session: sessionStub, workPlaceError: false }, null],
    ["16. professional on other /my-agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(professional)", "my-agenda"], session: sessionStub, workPlaceError: false }, "/"],
    ["17. professional offline on /my-agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(professional)", "my-agenda"], session: sessionStub, workPlaceError: true }, null],
    ["18. professional on own /agenda", { isOwnShop: true, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, "/my-agenda"],
    ["19. professional on other /agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "professional", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, "/"],
    ["20. customer on /agenda", { isOwnShop: false, ownerSetupPending: false, pendingBookingHref: null, profileRole: "customer", segments: ["(owner)", "agenda"], session: sessionStub, workPlaceError: false }, "/"],
  ] as const)("%s", (_name, input, expected) => {
    expect(resolveAuthRedirect(input as never)).toBe(expected);
  });
});

describe("resolveAuthRedirect after the session was ended from another device", () => {
  it.each([
    ["an owner's screen", ["(owner)", "agenda"]],
    ["the root", []],
    ["a page visitors may see", ["(customer)", "(tabs)", "home"]],
  ])("%s leaves for the login, which says why", (_label, segments) => {
    expect(resolveAuthRedirect({ profileRole: null, segments, session: null, sessionEnded: true })).toBe("/login");
  });

  it("the sign-in screens and the public pages stay open", () => {
    expect(resolveAuthRedirect({ profileRole: null, segments: ["(auth)", "login"], session: null, sessionEnded: true })).toBeNull();
    expect(resolveAuthRedirect({ profileRole: null, segments: ["(auth)", "forgot-password"], session: null, sessionEnded: true })).toBeNull();
    expect(resolveAuthRedirect({ profileRole: null, segments: ["privacidade"], session: null, sessionEnded: true })).toBeNull();
  });
});
