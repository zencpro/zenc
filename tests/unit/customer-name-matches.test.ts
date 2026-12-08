import { findCustomersByName } from "../../src/features/customers/api";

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
