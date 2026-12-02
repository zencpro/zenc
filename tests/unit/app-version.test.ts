import app from "../../app.json";
import pkg from "../../package.json";

describe("the app version", () => {
  it("is the same in app.json (what the 'Sobre' screen shows) and in package.json", () => {
    expect(app.expo.version).toBe(pkg.version);
  });

  it("is a release version (major.minor.patch)", () => {
    expect(app.expo.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
