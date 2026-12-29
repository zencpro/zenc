import { isUnderBaseDomain } from "./resolve-slug";

// Returns the bare-domain hub origin (drops the shop subdomain or `?shop=` query).
export function hubUrl(baseDomain: string, location: { hostname: string; port: string; protocol: string }): string {
  const port = location.port ? `:${location.port}` : "";

  return isUnderBaseDomain(location.hostname, baseDomain)
    ? `${location.protocol}//${baseDomain}${port}/`
    : `${location.protocol}//${location.hostname}${port}/`;
}
