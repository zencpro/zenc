import { hubUrl } from "../../src/features/shops/hub-url";

describe("hubUrl", () => {
  it("strips the shop subdomain under the base domain", () => {
    expect(hubUrl("zencpro.app", { hostname: "alfa.zencpro.app", port: "", protocol: "https:" })).toBe("https://zencpro.app/");
    expect(hubUrl("localhost", { hostname: "alfa.localhost", port: "8081", protocol: "http:" })).toBe("http://localhost:8081/");
  });

  it("returns the bare origin on a hosted dev worker without ?shop=", () => {
    expect(hubUrl("zencpro.app", { hostname: "zenc-dev.zenc.workers.dev", port: "", protocol: "https:" })).toBe("https://zenc-dev.zenc.workers.dev/");
  });
});
