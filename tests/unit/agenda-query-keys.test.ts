import { QueryClient } from "@tanstack/react-query";

import { AGENDA_INVALIDATION_KEYS, invalidateAgendaEffects } from "../../src/features/appointments/agenda-query-keys";

describe("invalidateAgendaEffects", () => {
  it("invalidates all 9 agenda effect query keys including agenda-dates", () => {
    const queryClient = new QueryClient();
    const spy = jest.spyOn(queryClient, "invalidateQueries");

    invalidateAgendaEffects(queryClient);

    expect(AGENDA_INVALIDATION_KEYS).toHaveLength(9);
    expect(AGENDA_INVALIDATION_KEYS).toContainEqual(["agenda-dates"]);
    for (const key of AGENDA_INVALIDATION_KEYS) {
      expect(spy).toHaveBeenCalledWith({ queryKey: [...key] });
    }
    expect(spy).toHaveBeenCalledTimes(9);
  });

  it("also invalidates customer record keys when customerId is provided", () => {
    const queryClient = new QueryClient();
    const spy = jest.spyOn(queryClient, "invalidateQueries");

    invalidateAgendaEffects(queryClient, "cust-1");

    expect(spy).toHaveBeenCalledWith({ queryKey: ["owner-customer", "cust-1"] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["my-client", "cust-1"] });
    expect(spy).toHaveBeenCalledTimes(11);
  });

  it("does not invalidate customer record keys when customerId is null", () => {
    const queryClient = new QueryClient();
    const spy = jest.spyOn(queryClient, "invalidateQueries");

    invalidateAgendaEffects(queryClient, null);

    expect(spy).toHaveBeenCalledTimes(9);
  });
});
