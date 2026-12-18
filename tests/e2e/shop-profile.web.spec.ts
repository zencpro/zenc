import { defaultShop, expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

import { json } from "./customer-helpers";

// The shop the screen reads comes from the current-shop lookup (answered by the fixture).
test.use({ shop: { ...defaultShop, address_city: "Recife", address_number: "10", address_state: "PE", address_street: "Rua A", phone: "1133334444", whatsapp: null } });

const ownerId = "55555555-5555-4555-8555-555555555555";
const shop = "11111111-1111-4111-8111-111111111111";

async function signInAsOwner(page: Page) {
  await page.addInitScript(({ id }) => {
    const now = Math.floor(Date.now() / 1000);
    const header = btoa(JSON.stringify({ alg: "none" })).replace(/=+$/, "");
    const token = `${header}.${btoa(JSON.stringify({ exp: now + 3600, sub: id }))}.`;
    const session = JSON.stringify({ access_token: token, expires_at: now + 3600, expires_in: 3600, refresh_token: "e2e-refresh-token", token_type: "bearer", user: { id } });
    localStorage.setItem("sb-example-auth-token", session);
    localStorage.setItem("sb-127-auth-token", session);
  }, { id: ownerId });
}

async function mockOwnerRest(page: Page, calls: Record<string, unknown>) {
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();

    if (path.endsWith("/rpc/get_current_profile")) return json(route, [{ full_name: "Owner", role: "owner", user_id: ownerId }]);
    if (path.endsWith("/shops") && method === "GET") return json(route, [{ address: "Rua A, 10", id: shop, name: "Shop", phone: "1133334444", whatsapp: null }]);
    if (path.endsWith("/shops") && method === "PATCH") {
      calls.contact = route.request().postDataJSON();

      return json(route, null);
    }
    if (path.endsWith("/shop_hours")) {
      // Monday 09:00-12:00 and 14:00-18:00 (a 12:00-14:00 break); every other day closed.
      return json(route, [
        { end_time: "12:00:00", start_time: "09:00:00", weekday: 1 },
        { end_time: "18:00:00", start_time: "14:00:00", weekday: 1 },
      ]);
    }
    if (path.endsWith("/rpc/list_owner_professionals")) {
      return json(route, [
        { active: true, archived_at: null, commission_percent: "0.00", compensation_type: "commission", id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1", name: "Ana", shop_id: shop, user_id: null },
        { active: true, archived_at: null, commission_percent: "0.00", compensation_type: "commission", id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2", name: "Bruno", shop_id: shop, user_id: null },
      ]);
    }
    if (path.endsWith("/rpc/list_owner_schedule_overrides") || (path.endsWith("/schedule_overrides") && method === "GET")) {
      return json(route, (calls.overrides as unknown[] | undefined) ?? []);
    }
    if (path.endsWith("/schedule_overrides") && method === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      (calls.inserts as unknown[] | undefined)?.push(body);

      return json(route, { ...body, id: `o-${(calls.inserts as unknown[]).length}` }, 201);
    }
    if (path.endsWith("/schedule_overrides") && method === "DELETE") {
      (calls.deletes as unknown[] | undefined)?.push(new URL(route.request().url()).search);

      return json(route, null, 204);
    }
    if (path.endsWith("/rpc/set_shop_hours")) {
      calls.hours = route.request().postDataJSON();

      return json(route, null);
    }
    await route.abort();
  });
}

// Width and height from the start-of-frame segment of the JPEG inside an upload body.
function jpegSize(body: Buffer): [number, number] {
  for (let at = body.indexOf(Buffer.from([0xff, 0xd8])) + 2; at > 1 && at < body.length - 9; at += 2 + body.readUInt16BE(at + 2)) {
    if (body[at + 1] >= 0xc0 && body[at + 1] <= 0xc3) return [body.readUInt16BE(at + 7), body.readUInt16BE(at + 5)];
  }

  return [0, 0];
}

test("the profile shows what the business has, tells what is missing and saves it all", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/shop-profile");
  await expect(page.getByTestId("hub-missing-notice")).toContainText("you still need: photo, category.");
  await expect(page.getByTestId("shop-street")).toHaveValue("Rua A");
  await expect(page.getByTestId("shop-city")).toHaveValue("Recife");
  await page.getByTestId("profile-description").fill("Gel nails by appointment");
  await page.getByTestId("profile-category-nails").click();
  await expect(page.getByTestId("profile-category-nails")).toHaveAttribute("aria-checked", "true");
  // The chosen category is painted with the shop accent, not left as the unchosen ones.
  const paint = (id: string) => page.getByTestId(id).evaluate((node) => getComputedStyle(node).borderTopColor);
  expect(await paint("profile-category-nails")).toBe("rgb(219, 154, 52)");
  expect(await paint("profile-category-spa")).not.toBe("rgb(219, 154, 52)");
  // The card preview keeps the 16:9 of the hub.
  const box = (await page.getByTestId("profile-cover-box").boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
  await page.getByTestId("profile-save").click();

  await expect(page.getByText("Profile saved.")).toBeVisible();
  expect(calls.contact).toEqual({
    address_cep: null, address_city: "Recife", address_city_ibge: null, address_complement: null, address_district: null,
    address_number: "10", address_state: "PE", address_street: "Rua A", categories: ["nails"], description: "Gel nails by appointment", hub_visible: true, name: "Shop", phone: "1133334444", whatsapp: null,
  });

  await page.getByRole("switch").click();
  await expect(page.getByTestId("hub-missing-notice")).toHaveCount(0);
});

// A logo chosen in the browser: what reaches the storage, decoded again.
async function uploadLogo(page: Page, make: { height: number; noise: boolean; width: number }) {
  const calls: Record<string, unknown> = {};
  const stored: Array<{ body: Buffer; path: string; type: string }> = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.route("**/storage/v1/object/shop-photos/**", async (route) => {
    stored.push({ body: route.request().postDataBuffer()!, path: new URL(route.request().url()).pathname.split("/shop-photos/")[1], type: route.request().headers()["content-type"] ?? "" });
    await json(route, { Key: "ok" });
  });
  await page.goto("/shop-profile");
  await expect(page.getByTestId("shop-street")).toHaveValue("Rua A");
  const source = await page.evaluate(({ height, noise, width }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    if (noise) {
      // Random colours do not compress: this PNG is far over 2 MB.
      const pixels = context.createImageData(width, height);
      for (let at = 0; at < pixels.data.length; at += 4) {
        pixels.data.set([Math.random() * 256, Math.random() * 256, Math.random() * 256, 255], at);
      }
      context.putImageData(pixels, 0, 0);
    }
    // Transparent all around, with a mark in the middle (the noise keeps a transparent left half).
    if (noise) context.clearRect(0, 0, width / 10, height);
    else {
      context.fillStyle = "#b5485d";
      context.fillRect(width / 3, height / 3, width / 3, height / 3);
    }

    return canvas.toDataURL("image/png").split(",")[1];
  }, make);
  const chooser = page.waitForEvent("filechooser");

  await page.getByTestId("profile-logo-pick").click();
  await (await chooser).setFiles({ buffer: Buffer.from(source, "base64"), mimeType: "image/png", name: "logo.png" });
  await expect.poll(() => calls.contact, { timeout: 20_000 }).toBeTruthy();

  const file = stored[0];
  const png = file.body.subarray(file.body.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
  const decoded = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);

    return { centreAlpha: context.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data[3], cornerAlpha: context.getImageData(1, 1, 1, 1).data[3], height: bitmap.height, width: bitmap.width };
  }, png.toString("base64"));

  return { calls, decoded, file, size: png.length };
}

test("a wide transparent logo is stored as a PNG with its proportions and its transparency", async ({ page }) => {
  const { calls, decoded, file } = await uploadLogo(page, { height: 500, noise: false, width: 2000 });

  expect(file.path).toMatch(new RegExp(`^${shop}/logo-\\d+\\.png$`));
  expect(file.body.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
  expect(file.type).toContain("image/png");
  expect(decoded).toEqual({ centreAlpha: 255, cornerAlpha: 0, height: 256, width: 1024 });
  expect(calls.contact).toEqual({ logo_path: file.path });
});

test("a logo too heavy for the bucket is made smaller, not refused", async ({ page }) => {
  const { decoded, size } = await uploadLogo(page, { height: 1000, noise: true, width: 1500 });

  expect(size).toBeLessThanOrEqual(2 * 1024 * 1024);
  expect(decoded.width).toBeLessThan(1024);
  expect(decoded.width / decoded.height).toBeCloseTo(1.5, 2);
  expect(decoded.cornerAlpha).toBe(0);
});

test("a chosen cover is cropped to 16:9, uploaded with its thumbnail and saved", async ({ page }) => {
  const calls: Record<string, unknown> = {};
  const uploads: string[] = [];
  const sizes: Array<[number, number]> = [];

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);
  await page.route("**/storage/v1/object/shop-photos/**", async (route) => {
    uploads.push(new URL(route.request().url()).pathname.split("/shop-photos/")[1]);
    sizes.push(jpegSize(route.request().postDataBuffer()!));
    await json(route, { Key: "ok" });
  });

  await page.goto("/shop-profile");
  await expect(page.getByTestId("shop-street")).toHaveValue("Rua A");
  // A 2000x2000 picture: the web picker does not crop, the app must.
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2000;
    canvas.height = 2000;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#b5485d";
    context.fillRect(0, 0, 2000, 2000);

    return canvas.toDataURL("image/png").split(",")[1];
  });
  const chooser = page.waitForEvent("filechooser");

  await page.getByTestId("profile-cover-pick").click();
  await (await chooser).setFiles({ buffer: Buffer.from(png, "base64"), mimeType: "image/png", name: "cover.png" });

  await expect.poll(() => calls.contact).toBeTruthy();
  expect(uploads).toHaveLength(2);
  // The square picture was cut to 16:9 and resized: the cover and its thumbnail.
  expect(sizes).toEqual([[1280, 720], [640, 360]]);
  expect(uploads[0]).toMatch(new RegExp(`^${shop}/cover-\\d+\\.jpg$`));
  expect(uploads[1]).toMatch(new RegExp(`^${shop}/cover-thumb-\\d+\\.jpg$`));
  expect(calls.contact).toEqual({ cover_path: uploads[0], cover_thumb_path: uploads[1] });
});

test("phone and WhatsApp show formatted, accept digits only and are stored as digits", async ({ page }) => {
  const calls: Record<string, unknown> = {};

  await signInAsOwner(page);
  await mockOwnerRest(page, calls);

  await page.goto("/shop-profile");
  // The stored 10 digits are shown in the 10-digit format.
  await expect(page.getByTestId("shop-phone")).toHaveValue("(11) 3333-4444");
  await page.getByTestId("shop-whatsapp").pressSequentially("11a9-1234 56x78");
  await expect(page.getByTestId("shop-whatsapp")).toHaveValue("(11) 91234-5678");
  await page.getByTestId("profile-save").click();

  await expect(page.getByText("Profile saved.")).toBeVisible();
  expect(calls.contact).toMatchObject({ phone: "1133334444", whatsapp: "11912345678" });
});

test("typing a CEP fills the address, moves to the number and keeps every field editable", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("https://viacep.com.br/ws/01310100/json/", (route) =>
    route.fulfill({ body: JSON.stringify({ bairro: "Bela Vista", ibge: "3550308", localidade: "São Paulo", logradouro: "Avenida Paulista", uf: "SP" }), contentType: "application/json" }),
  );
  await page.goto("/shop-profile");
  await expect(page.getByTestId("profile-name")).toHaveValue("Shop");

  await page.getByTestId("shop-cep").fill("01310100");
  await expect(page.getByTestId("shop-street")).toHaveValue("Avenida Paulista");
  await expect(page.getByTestId("shop-city")).toHaveValue("São Paulo");
  await expect(page.getByTestId("shop-state")).toHaveValue("SP");
  await expect(page.getByTestId("shop-number")).toBeFocused();

  await page.getByTestId("shop-street").fill("Rua que eu mudei");
  await expect(page.getByTestId("shop-street")).toHaveValue("Rua que eu mudei");
});

test("an unknown CEP shows a message and clears nothing", async ({ page }) => {
  await signInAsOwner(page);
  await mockOwnerRest(page, {});
  await page.route("https://viacep.com.br/ws/99999999/json/", (route) => route.fulfill({ body: JSON.stringify({ erro: true }), contentType: "application/json" }));
  await page.goto("/shop-profile");
  await expect(page.getByTestId("profile-name")).toHaveValue("Shop");

  await page.getByTestId("shop-street").fill("Rua que eu digitei");
  await page.getByTestId("shop-cep").fill("99999999");

  await expect(page.getByText("CEP not found, fill in the address.")).toBeVisible();
  await expect(page.getByTestId("shop-street")).toHaveValue("Rua que eu digitei");
});

test.describe("a stored CEP", () => {
  test.use({ shop: { ...defaultShop, address_cep: "01310100", address_city: "Recife", address_number: "10", address_state: "PE", address_street: "Rua A", phone: "1133334444", whatsapp: null } });

  test("opens formatted as 00000-000 and is saved as digits", async ({ page }) => {
    const calls: Record<string, unknown> = {};

    await signInAsOwner(page);
    await mockOwnerRest(page, calls);

    await page.goto("/shop-profile");
    await expect(page.getByTestId("shop-cep")).toHaveValue("01310-100");
    await page.getByTestId("profile-save").click();

    await expect(page.getByText("Profile saved.")).toBeVisible();
    expect(calls.contact).toMatchObject({ address_cep: "01310100" });
  });
});

test.describe("a stored logo", () => {
  test.use({ shop: { ...defaultShop, logo_path: "x/logo-1.png" } });

  test("is shown whole on a neutral background, not cropped", async ({ page }) => {
    await signInAsOwner(page);
    await mockOwnerRest(page, {});
    await page.route("**/storage/v1/object/public/shop-photos/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="200"><rect x="0" y="0" width="80" height="200" fill="#b5485d"/><rect x="720" y="0" width="80" height="200" fill="#b5485d"/></svg>' }));
    await page.goto("/shop-profile");
    await expect(page.getByTestId("profile-logo-box")).toBeVisible();
    // react-native-web paints an Image as a background: "contain" keeps both ends of a wide logo.
    await expect.poll(() => page.getByTestId("profile-logo").evaluate((node) => [...node.querySelectorAll("div")].map((child) => getComputedStyle(child).backgroundSize).filter((size) => size !== "auto"))).toContain("contain");
    await page.getByTestId("profile-logo-box").scrollIntoViewIfNeeded();
    await page.getByTestId("profile-logo-box").screenshot({ path: "test-results/logo-preview.png" });
  });
});
