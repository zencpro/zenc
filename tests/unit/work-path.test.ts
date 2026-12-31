import { readdirSync } from "node:fs";
import { join } from "node:path";

import { isWorkPath } from "../../src/features/shops/work-path";

// Every address that the screens of a folder of `app/` answer to.
function addresses(dir: string, base = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = entry.name.replace(/\.tsx$/, "");

    if (entry.isDirectory()) return addresses(join(dir, entry.name), /^\(.*\)$/.test(name) ? base : `${base}/${name}`);
    if (name.startsWith("_") || !entry.name.endsWith(".tsx")) return [];

    return [name === "index" ? base || "/" : `${base}/${name}`];
  });
}
const app = join(__dirname, "../../app");

describe("isWorkPath", () => {
  it.each(["(owner)", "(professional)"])("knows every address of %s", (group) => {
    const paths = addresses(join(app, group));

    expect(paths.length).toBeGreaterThan(15);
    expect(paths.filter((path) => !isWorkPath(path))).toEqual([]);
  });

  it("no address of the customer's side, of the sign-in or of the root is taken for work", () => {
    const paths = [...addresses(join(app, "(customer)")), ...addresses(join(app, "(auth)")), "/", "/invite", "/termos", "/accept-terms"];

    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter(isWorkPath)).toEqual([]);
  });

  it("reads the address with its query and what comes after it", () => {
    expect(isWorkPath("/agenda?date=2027-01-05")).toBe(true);
    expect(isWorkPath("/clients/abc")).toBe(true);
    expect(isWorkPath("/book/review?shopId=1")).toBe(false);
  });
});
