import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";

const mockRpc = jest.fn();
const mockSession = { profile: { role: "professional", userId: "u1" }, session: { user: { id: "u1" } }, supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } };
jest.mock("../../src/providers/AppProviders", () => ({ useSupabaseSession: () => mockSession }));

import { toWorkPlaceState, useMyWorkPlace } from "../../src/features/shops/my-shop";

// The gate and a screen behind it both ask where the person works: the screen mounts only once the gate lets it through.
let mounts = 0;
function Screen() {
  useMyWorkPlace();
  React.useEffect(() => { mounts += 1; }, []);

  return React.createElement(Text, null, "panel");
}
function Gate() {
  const mine = useMyWorkPlace();

  return toWorkPlaceState(true, mine) === "loading" ? React.createElement(Text, null, "spinner") : React.createElement(Screen);
}

it("without internet the panel opens and stays: the lookup is not asked again by each screen that opens", async () => {
  mockRpc.mockResolvedValue({ data: null, error: new Error("offline") });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Gate)));

  for (let i = 0; i < 10; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  expect(view.getByText("panel")).toBeTruthy();
  expect(mounts).toBe(1);
  expect(mockRpc).toHaveBeenCalledTimes(1);

  // The internet is back: asked again, without going through the spinner.
  mockRpc.mockResolvedValue({ data: [{ professional_id: "p1", role: "professional", shop_id: "s1", shop_name: "Alfa", slug: "alfa" }], error: null });
  await act(async () => { await client.refetchQueries({ queryKey: ["my-work-place", "u1"] }); });
  expect(mounts).toBe(1);
});
