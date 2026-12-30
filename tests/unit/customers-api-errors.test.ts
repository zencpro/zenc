import type { SupabaseClient } from "@supabase/supabase-js";

import { createCustomer, customerColumns, setCustomerActive, toCustomer, updateCustomer } from "../../src/features/customers/api";
import { PhoneOwnerError } from "../../src/lib/errors/domain-errors";

const SHOP = "11111111-1111-4111-8111-111111111111";
const CUST = "22222222-2222-4222-8222-222222222222";

function fakeClient(error: { code: string; details?: string | null; message: string }) {
  const result = Promise.resolve({ data: null, error });
  const chain = {
    eq: () => chain,
    insert: () => chain,
    maybeSingle: () => result,
    select: () => chain,
    update: () => chain,
  };

  return { from: () => chain } as unknown as Pick<SupabaseClient, "from">;
}

describe("customers api error mapping", () => {
  it("maps P0071 on createCustomer to PhoneOwnerError", async () => {
    const client = fakeClient({ code: "P0071", details: "Ana Souza", message: "CUSTOMER_PHONE_IN_USE" });

    await expect(createCustomer(client, { fullName: "Nova", phone: "81911112222", shopId: SHOP })).rejects.toMatchObject({
      code: "CUSTOMER_PHONE_IN_USE",
      ownerName: "Ana Souza",
    });
  });

  it("maps P0072 on updateCustomer to PhoneOwnerError", async () => {
    const client = fakeClient({ code: "P0072", details: "Marina A.", message: "PHONE_ZENC_ACCOUNT" });

    await expect(updateCustomer(client, CUST, { fullName: "Nova", phone: "81911112222" })).rejects.toBeInstanceOf(PhoneOwnerError);
  });

  it("maps P0071 on setCustomerActive to PhoneOwnerError", async () => {
    const client = fakeClient({ code: "P0071", details: "Ana Souza", message: "CUSTOMER_PHONE_IN_USE" });

    await expect(setCustomerActive(client, CUST, true)).rejects.toMatchObject({
      code: "CUSTOMER_PHONE_IN_USE",
      ownerName: "Ana Souza",
    });
  });
});

describe("customer anonymizedAt mapping", () => {
  const baseRow = {
    active: false,
    archived_at: "2026-10-01T12:00:00Z",
    email: null,
    full_name: "Cliente removido",
    id: CUST,
    phone: null,
    shop_id: SHOP,
    user_id: null,
  };

  it("selects anonymized_at in customerColumns", () => {
    expect(customerColumns.split(",").map((column) => column.trim())).toContain("anonymized_at");
  });

  it("maps anonymized_at when present, null, or omitted", () => {
    expect(toCustomer({ ...baseRow, anonymized_at: "2026-10-02T12:00:00Z" }).anonymizedAt).toBe("2026-10-02T12:00:00Z");
    expect(toCustomer({ ...baseRow, anonymized_at: null }).anonymizedAt).toBeNull();
    expect("anonymizedAt" in toCustomer(baseRow)).toBe(false);
  });
});
