import {
  createProfessionalService,
  createService,
  listOwnerProfessionalServices,
  listOwnerServices,
  listPublicServices,
  resolveEffectiveService,
  setProfessionalServiceActive,
  setServiceActive,
  setServiceStandard,
  updateProfessionalService,
  updateService,
} from "../../src/features/services/api";
import { DomainError } from "../../src/lib/errors/domain-errors";

const SHOP = "11111111-1111-4111-8111-111111111111";
const PRO = "22222222-2222-4222-8222-222222222222";
const SVC = "33333333-3333-4333-8333-333333333333";

// A recording stand-in for the PostgREST builder: every step returns the same chain, `order` (lists) and `maybeSingle` (one row) settle.
function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain = {
    eq: (...args: unknown[]) => (calls.push(["eq", ...args]), chain),
    insert: (...args: unknown[]) => (calls.push(["insert", ...args]), chain),
    maybeSingle: async () => result,
    order: async (...args: unknown[]) => (calls.push(["order", ...args]), result),
    select: (...args: unknown[]) => (calls.push(["select", ...args]), chain),
    update: (...args: unknown[]) => (calls.push(["update", ...args]), chain),
  };
  const from = jest.fn(() => chain);
  const rpc = jest.fn(async () => result);

  return { calls, client: { from, rpc } as never, from, rpc };
}

const serviceRow = { active: true, archived_at: null, category_id: null, description: "Na régua", duration_minutes: 30, id: SVC, is_standard: true, name: "Corte", price_cents: 4000, price_on_request: false, shop_id: SHOP };
const service = { active: true, archivedAt: null, categoryId: null, description: "Na régua", durationMinutes: 30, id: SVC, isStandard: true, name: "Corte", priceCents: 4000, priceOnRequest: false, shopId: SHOP };
const assignmentRow = { active: true, archived_at: null, duration_override_minutes: 45, id: "ps1", price_override_cents: 5000, professional_id: PRO, service_id: SVC, shop_id: SHOP };
const assignment = { active: true, archivedAt: null, durationOverrideMinutes: 45, id: "ps1", priceOverrideCents: 5000, professionalId: PRO, serviceId: SVC, shopId: SHOP };
const found = (data: unknown) => ({ data, error: null });
const failed = (error: unknown) => ({ data: null, error });

describe("listing services", () => {
  it("reads the shop's services by name and maps the rows", async () => {
    const { calls, client, from } = fakeClient(found([serviceRow]));

    await expect(listPublicServices(client, SHOP)).resolves.toEqual([service]);
    expect(from).toHaveBeenCalledWith("services");
    expect(calls).toContainEqual(["eq", "shop_id", SHOP]);
    expect(calls).toContainEqual(["order", "name", { ascending: true }]);
    expect(calls.find(([name]) => name === "select")?.[1]).toContain("price_on_request");
  });

  it("fills the optional columns: no description, not standard, a price on request has no price", async () => {
    const { client } = fakeClient(found([{ ...serviceRow, description: undefined, is_standard: null, price_cents: undefined, price_on_request: true }]));
    const [mapped] = await listPublicServices(client, SHOP);

    expect(mapped).toMatchObject({ description: null, isStandard: false, priceCents: null, priceOnRequest: true });
  });

  it("treats a missing price_on_request column as false", async () => {
    const { client } = fakeClient(found([{ ...serviceRow, price_on_request: undefined }]));

    expect((await listPublicServices(client, SHOP))[0].priceOnRequest).toBe(false);
  });

  it("is an empty list when the database answers nothing", async () => {
    await expect(listPublicServices(fakeClient(found(null)).client, SHOP)).resolves.toEqual([]);
  });

  it("throws the database error as it is", async () => {
    const error = { code: "42501", message: "denied" };

    await expect(listPublicServices(fakeClient(failed(error)).client, SHOP)).rejects.toBe(error);
  });

  it("the owner's list is the same query", async () => {
    const { calls, client } = fakeClient(found([serviceRow]));

    await expect(listOwnerServices(client, SHOP)).resolves.toEqual([service]);
    expect(calls).toContainEqual(["eq", "shop_id", SHOP]);
  });
});

describe("createService", () => {
  const input = { description: "Na régua", durationMinutes: 30, name: "  Corte  ", priceCents: 4000, priceOnRequest: false, shopId: SHOP };

  it("inserts the trimmed, validated fields and returns the new service", async () => {
    const { calls, client, from } = fakeClient(found(serviceRow));

    await expect(createService(client, input)).resolves.toEqual(service);
    expect(from).toHaveBeenCalledWith("services");
    expect(calls[0]).toEqual(["insert", { category_id: null, description: "Na régua", duration_minutes: 30, name: "Corte", price_cents: 4000, price_on_request: false, shop_id: SHOP }]);
  });

  it("a price on request is stored without a price, whatever was typed", async () => {
    const { calls, client } = fakeClient(found({ ...serviceRow, price_cents: null, price_on_request: true }));

    await createService(client, { ...input, priceCents: 9900, priceOnRequest: true });

    expect(calls[0][1]).toMatchObject({ price_cents: null, price_on_request: true });
  });

  it.each([
    ["an empty name", { name: "   " }],
    ["a zero duration", { durationMinutes: 0 }],
    ["a negative price", { priceCents: -1 }],
    ["no price when it is not on request", { priceCents: null }],
    ["a shop id that is not a UUID", { shopId: "shop-1" }],
  ])("refuses %s before touching the database", async (_label, patch) => {
    const { client, from } = fakeClient(found(serviceRow));

    await expect(createService(client, { ...input, ...patch })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("fails when the insert returns no row", async () => {
    await expect(createService(fakeClient(found(null)).client, input)).rejects.toThrow("Service insert returned no row.");
  });

  it("throws a database error as it is", async () => {
    const error = { code: "23505", message: "duplicate" };

    await expect(createService(fakeClient(failed(error)).client, input)).rejects.toBe(error);
  });
});

describe("updateService", () => {
  const input = { durationMinutes: 45, name: "Corte", priceCents: 5000, priceOnRequest: false };

  it("updates the editable fields of that service only (never the shop)", async () => {
    const { calls, client } = fakeClient(found({ ...serviceRow, duration_minutes: 45, price_cents: 5000 }));

    await expect(updateService(client, SVC, input)).resolves.toMatchObject({ durationMinutes: 45, priceCents: 5000 });
    expect(calls[0]).toEqual(["update", { category_id: null, description: null, duration_minutes: 45, name: "Corte", price_cents: 5000, price_on_request: false }]);
    expect(calls).toContainEqual(["eq", "id", SVC]);
  });

  it("turning on 'price on request' clears the stored price", async () => {
    const { calls, client } = fakeClient(found({ ...serviceRow, price_cents: null, price_on_request: true }));

    await updateService(client, SVC, { ...input, priceOnRequest: true });

    expect(calls[0][1]).toMatchObject({ price_cents: null, price_on_request: true });
  });

  it("maps the database refusal of a price on request for a service in a plan or package (P0056)", async () => {
    const error = updateService(fakeClient(failed({ code: "P0056" })).client, SVC, { ...input, priceOnRequest: true });

    await expect(error).rejects.toBeInstanceOf(DomainError);
    await expect(error).rejects.toMatchObject({ code: "SERVICE_PRICE_LOCKED" });
  });

  it("any other database error is thrown as it is", async () => {
    const error = { code: "42501" };

    await expect(updateService(fakeClient(failed(error)).client, SVC, input)).rejects.toBe(error);
  });

  it("refuses invalid input before touching the database", async () => {
    const { client, from } = fakeClient(found(serviceRow));

    await expect(updateService(client, SVC, { ...input, name: "" })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("fails when no row comes back (not the owner's service)", async () => {
    await expect(updateService(fakeClient(found(null)).client, SVC, input)).rejects.toThrow("Service update returned no row.");
  });
});

describe("a service's category", () => {
  const CATEGORY = "44444444-4444-4444-8444-444444444444";
  const input = { categoryId: CATEGORY, durationMinutes: 30, name: "Corte", priceCents: 4000, priceOnRequest: false };

  it("is read, and sent on create and on update", async () => {
    const created = fakeClient(found({ ...serviceRow, category_id: CATEGORY }));
    await expect(createService(created.client, { ...input, shopId: SHOP })).resolves.toMatchObject({ categoryId: CATEGORY });
    expect(created.calls[0][1]).toMatchObject({ category_id: CATEGORY });
    expect(created.calls.find(([name]) => name === "select")?.[1]).toContain("category_id");

    const updated = fakeClient(found({ ...serviceRow, category_id: CATEGORY }));
    await updateService(updated.client, SVC, input);
    expect(updated.calls[0][1]).toMatchObject({ category_id: CATEGORY });
  });
});

describe("setServiceActive", () => {
  afterEach(() => jest.useRealTimers());

  it("archiving stamps archived_at with the current time", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-07T12:00:00Z"));
    const { calls, client } = fakeClient(found({ ...serviceRow, active: false, archived_at: "2026-12-07T12:00:00.000Z" }));

    await expect(setServiceActive(client, SVC, false)).resolves.toMatchObject({ active: false, archivedAt: "2026-12-07T12:00:00.000Z" });
    expect(calls[0]).toEqual(["update", { active: false, archived_at: "2026-12-07T12:00:00.000Z" }]);
    expect(calls).toContainEqual(["eq", "id", SVC]);
  });

  it("reactivating clears archived_at", async () => {
    const { calls, client } = fakeClient(found(serviceRow));

    await setServiceActive(client, SVC, true);

    expect(calls[0]).toEqual(["update", { active: true, archived_at: null }]);
  });

  it("throws the database error, and fails when no row comes back", async () => {
    const error = { code: "42501" };

    await expect(setServiceActive(fakeClient(failed(error)).client, SVC, false)).rejects.toBe(error);
    await expect(setServiceActive(fakeClient(found(null)).client, SVC, false)).rejects.toThrow("Service status update returned no row.");
  });
});

describe("setServiceStandard", () => {
  it("fails when no row comes back, and throws the database error", async () => {
    const error = { code: "42501" };

    await expect(setServiceStandard(fakeClient(found(null)).client, SVC, true)).rejects.toThrow("Service standard update returned no row.");
    await expect(setServiceStandard(fakeClient(failed(error)).client, SVC, true)).rejects.toBe(error);
  });
});

describe("professional service assignments", () => {
  afterEach(() => jest.useRealTimers());

  it("lists the shop's assignments by id and maps the overrides", async () => {
    const { calls, client, from } = fakeClient(found([assignmentRow, { ...assignmentRow, duration_override_minutes: null, id: "ps2", price_override_cents: null }]));

    await expect(listOwnerProfessionalServices(client, SHOP)).resolves.toEqual([assignment, { ...assignment, durationOverrideMinutes: null, id: "ps2", priceOverrideCents: null }]);
    expect(from).toHaveBeenCalledWith("professional_services");
    expect(calls).toContainEqual(["eq", "shop_id", SHOP]);
    expect(calls).toContainEqual(["order", "id", { ascending: true }]);
  });

  it("is an empty list for no data, and throws the database error", async () => {
    const error = { code: "42501" };

    await expect(listOwnerProfessionalServices(fakeClient(found(null)).client, SHOP)).resolves.toEqual([]);
    await expect(listOwnerProfessionalServices(fakeClient(failed(error)).client, SHOP)).rejects.toBe(error);
  });

  it("creates an assignment; the overrides default to null", async () => {
    const { calls, client } = fakeClient(found({ ...assignmentRow, duration_override_minutes: null, price_override_cents: null }));

    await expect(createProfessionalService(client, { professionalId: PRO, serviceId: SVC, shopId: SHOP })).resolves.toMatchObject({ durationOverrideMinutes: null, priceOverrideCents: null, professionalId: PRO, serviceId: SVC });
    expect(calls[0]).toEqual(["insert", { duration_override_minutes: null, price_override_cents: null, professional_id: PRO, service_id: SVC, shop_id: SHOP }]);
  });

  it.each([
    ["a professional id that is not a UUID", { professionalId: "ana" }],
    ["a zero duration override", { durationOverrideMinutes: 0 }],
    ["a negative price override", { priceOverrideCents: -5 }],
  ])("refuses %s before touching the database", async (_label, patch) => {
    const { client, from } = fakeClient(found(assignmentRow));

    await expect(createProfessionalService(client, { professionalId: PRO, serviceId: SVC, shopId: SHOP, ...patch })).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("fails when the insert returns no row, and throws the database error", async () => {
    const error = { code: "23505" };
    const input = { professionalId: PRO, serviceId: SVC, shopId: SHOP };

    await expect(createProfessionalService(fakeClient(found(null)).client, input)).rejects.toThrow("Professional service insert returned no row.");
    await expect(createProfessionalService(fakeClient(failed(error)).client, input)).rejects.toBe(error);
  });

  it("updates only the two overrides of that assignment; empty ones go back to the service's own values", async () => {
    const { calls, client } = fakeClient(found(assignmentRow));

    await expect(updateProfessionalService(client, "ps1", { durationOverrideMinutes: 45, priceOverrideCents: 5000 })).resolves.toEqual(assignment);
    expect(calls[0]).toEqual(["update", { duration_override_minutes: 45, price_override_cents: 5000 }]);
    expect(calls).toContainEqual(["eq", "id", "ps1"]);

    const cleared = fakeClient(found(assignmentRow));

    await updateProfessionalService(cleared.client, "ps1", {});
    expect(cleared.calls[0]).toEqual(["update", { duration_override_minutes: null, price_override_cents: null }]);
  });

  it("refuses an invalid override, fails with no row, throws the database error", async () => {
    const error = { code: "42501" };

    await expect(updateProfessionalService(fakeClient(found(assignmentRow)).client, "ps1", { durationOverrideMinutes: -1 })).rejects.toThrow();
    await expect(updateProfessionalService(fakeClient(found(null)).client, "ps1", {})).rejects.toThrow("Professional service update returned no row.");
    await expect(updateProfessionalService(fakeClient(failed(error)).client, "ps1", {})).rejects.toBe(error);
  });

  it("unassigning archives the assignment, assigning again clears archived_at", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-07T12:00:00Z"));
    const off = fakeClient(found({ ...assignmentRow, active: false }));

    await expect(setProfessionalServiceActive(off.client, "ps1", false)).resolves.toMatchObject({ active: false });
    expect(off.calls[0]).toEqual(["update", { active: false, archived_at: "2026-12-07T12:00:00.000Z" }]);
    expect(off.calls).toContainEqual(["eq", "id", "ps1"]);

    const on = fakeClient(found(assignmentRow));

    await setProfessionalServiceActive(on.client, "ps1", true);
    expect(on.calls[0]).toEqual(["update", { active: true, archived_at: null }]);
  });

  it("the active toggle fails with no row and throws the database error", async () => {
    const error = { code: "42501" };

    await expect(setProfessionalServiceActive(fakeClient(found(null)).client, "ps1", true)).rejects.toThrow("Professional service status update returned no row.");
    await expect(setProfessionalServiceActive(fakeClient(failed(error)).client, "ps1", true)).rejects.toBe(error);
  });
});

describe("resolveEffectiveService", () => {
  const resolvedRow = { active: true, duration_minutes: 45, price_cents: 5000, price_on_request: false, professional_id: PRO, professional_name: "Ana", professional_service_id: "ps1", service_id: SVC, service_name: "Corte", shop_id: SHOP };
  const resolved = { active: true, durationMinutes: 45, priceCents: 5000, priceOnRequest: false, professionalId: PRO, professionalName: "Ana", professionalServiceId: "ps1", serviceId: SVC, serviceName: "Corte", shopId: SHOP };

  it("asks the database to resolve the assignment and maps the first row", async () => {
    const { client, rpc } = fakeClient(found([resolvedRow, { ...resolvedRow, professional_service_id: "other" }]));

    await expect(resolveEffectiveService(client, "ps1")).resolves.toEqual(resolved);
    expect(rpc).toHaveBeenCalledWith("resolve_effective_service", { target_professional_service_id: "ps1" });
  });

  it("accepts a single object, and a price on request has no price", async () => {
    const { client } = fakeClient(found({ ...resolvedRow, price_cents: null, price_on_request: true }));

    await expect(resolveEffectiveService(client, "ps1")).resolves.toMatchObject({ priceCents: null, priceOnRequest: true });
  });

  it("is null when nothing resolves (an empty answer or no rows)", async () => {
    await expect(resolveEffectiveService(fakeClient(found([])).client, "ps1")).resolves.toBeNull();
    await expect(resolveEffectiveService(fakeClient(found(null)).client, "ps1")).resolves.toBeNull();
  });

  it("throws the database error", async () => {
    const error = { code: "42501" };

    await expect(resolveEffectiveService(fakeClient(failed(error)).client, "ps1")).rejects.toBe(error);
  });
});
