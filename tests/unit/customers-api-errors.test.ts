import type { SupabaseClient } from "@supabase/supabase-js";

import { createCustomer, setCustomerActive, updateCustomer } from "../../src/features/customers/api";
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
