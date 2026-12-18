import { isUnderBaseDomain } from "./resolve-slug";

type Location = { hostname: string; port: string; protocol: string };

// The address of `path` on another business: its own subdomain under the base domain; on any other web host (the hosted dev address, a plain
// localhost) the same origin with ?shop=<slug>, the way those hosts pick a business.
export function itemActionUrl(slug: string, path: string, location: Location, baseDomain: string) {
  const port = location.port ? `:${location.port}` : "";

  if (isUnderBaseDomain(location.hostname, baseDomain)) return `${location.protocol}//${slug}.${baseDomain}${port}${path}`;

  return `${location.protocol}//${location.hostname}${port}${path}${path.includes("?") ? "&" : "?"}shop=${slug}`;
}
