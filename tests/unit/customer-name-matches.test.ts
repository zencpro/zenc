import { findCustomersByName, ownerFindOrCreateCustomer } from "../../src/features/customers/api";

describe("findCustomersByName", () => {
  it("asks the database about the typed name and maps the matches", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ full_name: "João da Silva", id: "c1", phone: "11999990001" }, { full_name: "Joao da Silva", id: "c2", phone: null }], error: null });

    await expect(findCustomersByName({ rpc } as never, "joao da silva")).resolves.toEqual([
      { fullName: "João da Silva", id: "c1", phone: "11999990001" },
      { fullName: "Joao da Silva", id: "c2", phone: null },
    ]);
    expect(rpc).toHaveBeenCalledWith("find_customers_by_name", { target_name: "joao da silva" });
  });

  it("throws what the database refuses", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0008", message: "BOOKING_FORBIDDEN" } });

    await expect(findCustomersByName({ rpc } as never, "x")).rejects.toMatchObject({ code: "BOOKING_FORBIDDEN" });
  });
});

describe("ownerFindOrCreateCustomer", () => {
  it("creates or reuses through the owner's function, a blank e-mail and phone as null", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ full_name: "Ana", has_account: false, id: "c1" }], error: null });

    await expect(ownerFindOrCreateCustomer({ rpc } as never, { email: " ", name: "Ana", phone: "", shopId: "s1" })).resolves.toEqual({ fullName: "Ana", id: "c1" });
    expect(rpc).toHaveBeenCalledWith("owner_find_or_create_customer", { target_email: null, target_name: "Ana", target_phone: null, target_shop_id: "s1" });
  });

  it("throws the domain error of an archived e-mail", async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "P0007" } });

    await expect(ownerFindOrCreateCustomer({ rpc } as never, { email: "a@x.com", name: "Ana", phone: "", shopId: "s1" })).rejects.toMatchObject({ code: "CUSTOMER_UNAVAILABLE" });
  });
});
