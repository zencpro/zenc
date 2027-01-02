import type { Session } from "@supabase/supabase-js";

import type { AppRole } from "./types";

export type ResolveAuthRedirectInput = {
  // False on the bare domain (no shop slug), where "/" renders the public hub. Defaults to true (a shop host).
  hasShop?: boolean;
  // They signed in from the invite screen: return there instead of the home.
  inviteEntry?: boolean;
  // True when a staff member is at their own shop's address. Defaults to true for callers that do not check multi-shop.
  isOwnShop?: boolean;
  // An owner whose business is not open yet is kept on the setup checklist instead of the panel.
  ownerSetupPending?: boolean;
  // A user returning from login with a pending booking choice goes straight back to review.
  pendingBookingHref?: string | null;
  // A legal document the user has not accepted in its current version: the app is blocked behind /accept-terms.
  pendingLegal?: boolean;
  profileRole: AppRole | null;
  segments: string[];
  session: Session | null;
  // Signed out from another device: every private or visitor screen leaves for the login, which says why, until someone signs in or the
  // page is loaded again (the login's way to the hub does that on the web).
  // ponytail: in the native app that way out comes back here; clear the flag there when the app is published.
  sessionEnded?: boolean;
  // True when get_my_work_place failed (offline): never kick staff out of their panel.
  workPlaceError?: boolean;
};

// Readable without a session (and by anyone signed in): the legal documents and the password-reset landing.
const PUBLIC_SEGMENTS = new Set(["legal", "privacidade", "termos", "contrato", "reset-password"]);

// Customer routes a signed-out visitor may browse freely (tabs, business profile, booking flow).
const VISITOR_CUSTOMER_ROUTES = new Set(["home", "appointments", "profile", "business", "book"]);

function isVisitorAllowed(segments: string[]): boolean {
  if (segments[0] === "invite") return true;
  if (segments[0] !== "(customer)") return false;
  if (segments[1] === "(tabs)") return Boolean(segments[2] && VISITOR_CUSTOMER_ROUTES.has(segments[2]));

  return segments[1] === "business";
}

// The four panel tabs: while the setup is pending they lead to /setup. The screens the checklist steps open stay reachable.
const OWNER_PANEL_ROOTS = new Set(["agenda", "revenue", "manage", "settings"]);

export const LOGIN_ROUTE = "/login";
export const HOME_ROUTE = "/";
export const VISITOR_HOME_ROUTE = "/home";
export const PROFESSIONAL_HOME_ROUTE = "/my-agenda";

function getTopLevelGroup(segments: string[]) {
  return segments.find((segment) => segment.startsWith("(")) ?? null;
}

const GROUP_ROLE: Record<string, AppRole> = {
  "(professional)": "professional",
  "(customer)": "customer",
  "(owner)": "owner",
};

export function resolveAuthRedirect({
  hasShop = true,
  inviteEntry = false,
  isOwnShop = true,
  ownerSetupPending = false,
  pendingBookingHref = null,
  pendingLegal = false,
  profileRole,
  segments,
  session,
  sessionEnded = false,
  workPlaceError = false,
}: ResolveAuthRedirectInput) {
  if (segments[0] && PUBLIC_SEGMENTS.has(segments[0])) {
    return null;
  }

  const group = getTopLevelGroup(segments);

  if (!session) {
    if (sessionEnded) return group === "(auth)" ? null : LOGIN_ROUTE;

    // On a shop host "/" redirects to the visitor profile (/home). On the bare domain (hasShop === false) "/" renders the public hub.
    if (segments.length === 0 || (segments.length === 1 && segments[0] === "index")) {
      return hasShop ? VISITOR_HOME_ROUTE : null;
    }

    return group === "(auth)" || isVisitorAllowed(segments) ? null : LOGIN_ROUTE;
  }

  // A stored review counts as soon as someone signs in, for every role.
  const pendingReview = pendingBookingHref ?? null;

  if (segments[0] === "accept-terms") {
    return pendingLegal ? null : pendingReview ?? HOME_ROUTE;
  }

  if (pendingLegal) {
    return "/accept-terms";
  }

  if (group === "(auth)") {
    if (inviteEntry) return "/invite";
    if (pendingReview) return pendingReview;

    return HOME_ROUTE;
  }

  if (group === "(customer)") {
    return null;
  }

  if (group === "(owner)") {
    if (profileRole === "owner" && (isOwnShop || workPlaceError)) {
      if (isOwnShop) {
        const screen = segments[segments.length - 1];

        if (ownerSetupPending && OWNER_PANEL_ROOTS.has(screen)) return "/setup";
        if (!ownerSetupPending && screen === "setup") return "/agenda";
      }

      return null;
    }

    return profileRole === "professional" && isOwnShop ? PROFESSIONAL_HOME_ROUTE : HOME_ROUTE;
  }

  if (group === "(professional)") {
    if (profileRole === "professional" && (isOwnShop || workPlaceError)) {
      return null;
    }

    return HOME_ROUTE;
  }

  const requiredRole = group ? GROUP_ROLE[group] : undefined;

  if (!requiredRole || profileRole === requiredRole) {
    return null;
  }

  return HOME_ROUTE;
}
