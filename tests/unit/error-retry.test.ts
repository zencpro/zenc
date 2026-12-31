import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import i18n from "../../src/i18n";

describe("ErrorRetry", () => {
  beforeAll(async () => i18n.changeLanguage("en"));

  it("shows the message and calls onRetry from the retry button", async () => {
    const onRetry = jest.fn();
    const view = await render(React.createElement(ErrorRetry, { message: "Boom", onRetry }));

    expect(view.getByText("Boom")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("without onRetry, asks again only for what failed on the screen", async () => {
    const good = jest.fn().mockResolvedValue("ok");
    const bad = jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("ok");
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0, retry: false } } });
    function Probe() {
      useQuery({ queryFn: good, queryKey: ["good"] });
      const failing = useQuery({ queryFn: bad, queryKey: ["bad"] });

      return failing.error ? React.createElement(ErrorRetry, { message: "Boom" }) : null;
    }
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));

    await fireEvent.press(await view.findByText("Try again"));
    await waitFor(() => expect(view.queryByText("Boom")).toBeNull());
    expect(bad).toHaveBeenCalledTimes(2);
    expect(good).toHaveBeenCalledTimes(1);
  });
});
