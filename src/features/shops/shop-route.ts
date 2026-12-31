import type { AppRole } from "../auth/types";
import { LEGAL_PATHS } from "../legal";
import type { CurrentShopStatus } from "./CurrentShopProvider";

export type ShopRoute =
  | { kind: "app" }
  | { kind: "wait" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "bare" }
  | { kind: "coming-soon" }
  | { kind: "redirect"; preservePath?: boolean; slug: string };

export type ResolveShopRouteInput = {
  // Only the web can move to another address; native (Expo Go, development) has no subdomains.
  canRedirect: boolean;
  currentSlug: string | null;
  // undefined while the staff lookup is loading, null when the account has no staff shop.
  mySlug: string | null | undefined;
  role: AppRole | null;
  // Whether the shop in the host is open (setup completed). undefined = unknown, treated as open.
  shopReady?: boolean;
  signedIn: boolean;
  status: CurrentShopStatus;
  // True when pathname is inside (owner) or (professional).
  workPath?: boolean;
  // True when get_my_work_place failed (offline): never kick staff out of their panel.
  workPlaceError?: boolean;
};

// Which page a visitor may see on this host. Only work paths redirect staff to their own shop's address;
// the hub and other businesses open the customer screens for everyone.
export function resolveShopRoute({
  canRedirect,
  currentSlug,
  mySlug,
  role,
  shopReady,
  signedIn,
  status,
  workPath = false,
  workPlaceError = false,
}: ResolveShopRouteInput): ShopRoute {
  const staff = signedIn && (role === "owner" || role === "professional");

  if (staff && mySlug === undefined && !workPlaceError) return { kind: "wait" };
  if (canRedirect && staff && mySlug && workPath && currentSlug !== mySlug) return { kind: "redirect", preservePath: true, slug: mySlug };
  if (status === "loading") return { kind: "wait" };
  if (status === "no-slug") return canRedirect ? { kind: "app" } : staff ? { kind: "bare" } : { kind: "app" };
  if (status === "not-found") return { kind: "not-found" };
  if (status === "error") return { kind: "error" };

  // A closed shop shows "Em breve" to everyone except its own staff (they are setting it up).
  if (shopReady === false && !(staff && (mySlug === currentSlug || workPlaceError))) return { kind: "coming-soon" };

  return { kind: "app" };
}

// What a closed business's visitor can still open: the legal documents and the password-reset landing (an invited owner opens it from the
// e-mail before anything else) always; the staff's login and password recovery only after they chose "I'm staff, sign in" on the closed
// page (`staffEntry`), so an ordinary visitor of a closed business never lands on a login form. Signup stays blocked.
const STAFF_PATHS = ["/login", "/forgot-password"];

export const closedShopAllows = (pathname: string, staffEntry = false) =>
  // /invite: a partner can be invited while the business is still being set up.
  LEGAL_PATHS.includes(pathname) || pathname === "/reset-password" || pathname === "/invite" || (staffEntry && STAFF_PATHS.includes(pathname));

// The one action on the closed page: staff of this business (the owner finishing the setup) sign in; anyone already signed in who is not
// staff of it can only sign out.
export const closedShopAction = (signedIn: boolean): "sign-out" | "staff-login" => (signedIn ? "sign-out" : "staff-login");
