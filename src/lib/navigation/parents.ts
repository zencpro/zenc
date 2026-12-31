import { stepHref } from "../../features/booking/steps";

export type RouteParams = Record<string, string | string[] | undefined>;
type Parent = string | ((params: RouteParams) => string | null);

const text = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

// Tab roots and entry screens: no parent, the system back button keeps its default behaviour.
export const ROOT_ROUTES = new Set([
  "/", "/login", "/accept-terms", "/setup",
  "/home", "/book", "/appointments", "/profile",
  "/my-agenda", "/clients", "/earnings", "/my-profile",
  "/agenda", "/revenue", "/manage", "/settings",
]);

// Screens reachable from several places (terms, a password-reset e-mail link) keep the history behaviour.
export const HISTORY_ROUTES = new Set(["/legal", "/privacidade", "/termos", "/contrato", "/reset-password", "/invite"]);

const bookingIds = (params: RouteParams) => ({
  categoryId: text(params.categoryId),
  professionalId: text(params.professionalId),
  professionalServiceId: text(params.professionalServiceId),
  serviceId: text(params.serviceId),
  localDate: text(params.localDate),
  shopId: text(params.shopId),
});

// A flow opened from the "O que agendar?" step (`from=type`) goes back to it; the professional's type step takes the free slot back so it can be
// chosen again.
const SLOT_KEYS = ["localDate", "localTime", "startsAt", "until"] as const;
const professionalTypeHref = (params: RouteParams) => {
  const query = new URLSearchParams();

  for (const key of SLOT_KEYS) if (text(params[key])) query.set(key, text(params[key]));

  return `/professional-book-type${query.size > 0 ? `?${query.toString()}` : ""}`;
};
const fromType = (typeHref: Parent, fallback: Parent): Parent => (params) => {
  const target = text(params.from) === "type" ? typeHref : fallback;

  return typeof target === "function" ? target(params) : target;
};

export const ROUTE_PARENTS: Record<string, Parent> = {
  // auth
  "/forgot-password": "/login",
  "/signup": "/login",

  // customer
  "/business": "/home",
  "/book/professional": "/home",
  "/book/category": (params) => stepHref("professional", bookingIds(params)),
  "/book/service": (params) => stepHref(text(params.categoryId) ? "category" : "professional", bookingIds(params)),
  "/book/date": (params) => stepHref("service", bookingIds(params)),
  "/book/time": (params) => stepHref("date", bookingIds(params)),
  "/book/review": (params) => stepHref("time", bookingIds(params)),
  "/reschedule": "/appointments",
  "/notifications": "/home",
  "/me": "/",
  "/me/account": "/profile",
  "/me/security": "/profile",
  "/me/security/password": "/me/security",
  "/me/settings": "/profile",
  "/me/language": "/me/settings",
  "/me/privacy": "/profile",
  "/me/about": "/profile",
  "/me/recurrence": "/profile",
  "/me/packages": "/profile",
  "/me/package": "/me/packages",
  "/me/package-request": "/me/packages",
  "/me/package-book": (params) => (text(params.id) ? `/me/package?id=${text(params.id)}` : "/me/package"),

  // professional
  "/clients/[id]": "/clients",
  "/clients/new": "/clients",
  "/move-appointment": "/my-agenda",
  "/professional-package-detail": "/clients",
  "/professional-book-type": "/my-agenda",
  "/professional-book": fromType(professionalTypeHref, (params) => (params.from === "new-client" ? "/clients/new" : text(params.customerId) ? `/clients/${text(params.customerId)}` : "/my-agenda")),
  "/professional-package-sell": fromType(professionalTypeHref, (params) => (text(params.customerId) ? `/clients/${text(params.customerId)}` : "/clients")),
  "/professional-package-book": (params) => (text(params.id) ? `/professional-package-detail?id=${text(params.id)}` : "/professional-package-detail"),
  "/professional-notifications": "/my-agenda",
  "/my-profile/account": "/my-profile",
  "/my-profile/availability": "/my-profile",
  "/my-profile/compensation": "/my-profile",
  "/my-profile/services": "/my-profile",
  "/my-profile/recurrence": "/my-profile",
  "/my-profile/security": "/my-profile",
  "/my-profile/security/password": "/my-profile/security",
  "/my-profile/settings": "/my-profile",
  "/my-profile/language": "/my-profile/settings",
  "/my-profile/privacy": "/my-profile",
  "/my-profile/about": "/my-profile",
  "/my-profile/shop-link": "/my-profile",

  // owner
  "/owner-notifications": "/agenda",
  "/owner-move-appointment": (params) => (text(params.from) === "mine" ? "/my-professional-agenda" : "/agenda"),
  "/my-professional-agenda": "/agenda",
  "/book-type": "/agenda",
  "/appointment-form": fromType("/book-type", (params) => (text(params.customerId) ? `/customer-detail?id=${text(params.customerId)}` : "/agenda")),
  "/packages": "/manage",
  "/package-form": "/packages",
  "/package-sell": fromType("/book-type", (params) => (text(params.customerId) ? `/customer-detail?id=${text(params.customerId)}` : "/packages")),
  "/package-detail": "/packages",
  "/package-book": (params) => (text(params.id) ? `/package-detail?id=${text(params.id)}` : "/package-detail"),
  "/recurrence-plans": "/manage",
  "/recurrence-plan-form": "/recurrence-plans",
  "/professionals": "/manage",
  "/professional-new": "/professionals",
  "/professional-profile": "/professionals",
  "/services": "/manage",
  "/service-form": "/services",
  "/service-categories": "/services",
  "/customers": "/manage",
  "/customer-detail": "/customers",
  "/customer-form": (params) => (text(params.from) === "detail" && text(params.id) ? `/customer-detail?id=${text(params.id)}` : "/customers"),
  "/monthly-customers": "/manage",
  "/payouts": "/manage",
  "/recurrence-conflicts": "/monthly-customers",
  "/conflict-reschedule": "/recurrence-conflicts",
  "/recurrence-manual": fromType("/book-type", "/monthly-customers"),
  "/professional-recurrence-manual": fromType(professionalTypeHref, "/my-profile/recurrence"),
  "/schedule": "/manage",
  "/shop": "/manage",
  "/shop-profile": "/manage",
  "/shop-link": "/manage",
  "/appearance": "/manage",
  "/owner-profile/account": "/settings",
  "/owner-profile/security": "/settings",
  "/owner-profile/security/password": "/owner-profile/security",
  "/owner-profile/settings": "/settings",
  "/language": "/owner-profile/settings",
  "/owner-profile/privacy": "/settings",
  "/owner-profile/about": "/settings",
};

// "/clients/[id]" from the segments the router reports: groups ("(professional)") and a trailing "index" are not part of the URL.
export function routePattern(segments: string[]) {
  const parts = segments.filter((segment) => !/^\(.*\)$/.test(segment));
  if (parts[parts.length - 1] === "index") parts.pop();

  return `/${parts.join("/")}`;
}

const HUB_ME_ROOTS = new Set(["/notifications", "/me/account", "/me/security", "/me/settings", "/me/privacy", "/me/about", "/me/recurrence", "/me/packages"]);
const CUSTOMER_TAB_ROOTS = new Set(["/home", "/appointments", "/profile", "/book"]);

export type ParentOptions = {
  hasShop?: boolean;
  // Set only when signed-in staff view their own shop's customer side.
  ownPanel?: "/agenda" | "/my-agenda" | null;
};

export function parentOf(pattern: string, params: RouteParams = {}, options: ParentOptions = {}): string | null {
  if (options.hasShop === false) {
    if (pattern === "/me") return "/";
    if (HUB_ME_ROOTS.has(pattern)) return "/me";
  }

  if (options.ownPanel) {
    // Ruling D2: viewing the own business always returns to the tab where the row lives.
    if (pattern === "/business") return options.ownPanel === "/agenda" ? "/settings" : "/my-profile";
    if (CUSTOMER_TAB_ROOTS.has(pattern)) return options.ownPanel;
  }

  const parent = ROUTE_PARENTS[pattern];

  if (parent === undefined) return null;

  return typeof parent === "function" ? parent(params) : parent;
}
