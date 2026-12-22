export const HUB_PANEL_BREAKPOINT = 900;
export const HUB_PANEL_WIDTH = 420;

export function isHubAccountPanel({ hasShop, segments, width }: { hasShop: boolean; segments: string[]; width: number }): boolean {
  if (hasShop || width < HUB_PANEL_BREAKPOINT) return false;

  return segments[0] === "(customer)" && segments[1] === "me";
}
