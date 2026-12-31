import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

import { Screen } from "../../src/components/ui/Screen";
import { ErrorRetry } from "../../src/components/domain/ErrorRetry";
import i18n from "../../src/i18n";
import { useRefresh } from "../../src/lib/use-refresh";

jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }) }));

describe("ErrorRetry", () => {
  beforeAll(async () => i18n.changeLanguage("en"));

  it("shows the message and calls onRetry from the retry button", async () => {
    const onRetry = jest.fn();
    const view = await render(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(ErrorRetry, { message: "Boom", onRetry })));

    expect(view.getByText("Boom")).toBeTruthy();
    await fireEvent.press(view.getByText("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  const failing = (queryFn: () => Promise<unknown>, extra?: React.ReactNode) => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    client.setQueryData(["list"], "old data");
    function Probe() {
      const list = useQuery({ queryFn, queryKey: ["list"] });

      return React.createElement(React.Fragment, null, list.error ? React.createElement(ErrorRetry, { message: "Boom", onRetry: () => void list.refetch() }) : null, extra);
    }

    return { client, element: React.createElement(QueryClientProvider, { client }, React.createElement(Probe)) };
  };

  it("while it tries, the button says so and waits; it comes back when it fails again, and the card leaves when it works", async () => {
    let settle: { reject: (error: Error) => void; resolve: (value: string) => void } | null = null;
    const queryFn = jest.fn().mockRejectedValueOnce(new Error("offline")).mockImplementation(() => new Promise((resolve, reject) => { settle = { reject, resolve }; }));
    const { client, element } = failing(queryFn);
    const view = await render(element);

    await fireEvent.press(await view.findByText("Try again"));
    await waitFor(() => expect(view.getByText("Trying…")).toBeTruthy());
    expect(view.getByRole("button")).toBeDisabled();
    expect(view.getByText("Boom")).toBeTruthy();
    await act(async () => settle!.reject(new Error("offline")));
    await waitFor(() => expect(view.getByText("Try again")).toBeTruthy());

    await fireEvent.press(view.getByText("Try again"));
    await waitFor(() => expect(view.getByText("Trying…")).toBeTruthy());
    await act(async () => settle!.resolve("new data"));
    await waitFor(() => expect(view.queryByText("Boom")).toBeNull());
    client.clear();
  });

  it("gives way to the wheel while the screen refreshes: never both", async () => {
    let finish: () => void = () => undefined;
    let refresh: () => Promise<void> = async () => undefined;
    function Puller() {
      refresh = useRefresh([() => new Promise<void>((resolve) => { finish = resolve; })]).onRefresh;

      return null;
    }
    const { client, element } = failing(jest.fn().mockRejectedValue(new Error("offline")), React.createElement(Puller));
    const view = await render(element);

    await view.findByText("Boom");
    await act(async () => void refresh());
    expect(view.queryByText("Boom")).toBeNull();
    await act(async () => finish());
    expect(view.getByText("Boom")).toBeTruthy();
    client.clear();
  });

  it("several failures on a screen: one card that speaks for all, and one tap asks for everything", async () => {
    const answers = [jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("a"), jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("b")];
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    function Part({ index }: { index: number }) {
      const part = useQuery({ queryFn: answers[index], queryKey: ["part", index] });

      return part.error ? React.createElement(ErrorRetry, { message: `Part ${index}`, onRetry: () => void part.refetch() }) : null;
    }
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Screen, null, React.createElement(Part, { index: 0 }), React.createElement(Part, { index: 1 }))));

    await waitFor(() => expect(view.getAllByRole("button")).toHaveLength(1));
    await waitFor(() => expect(view.getByText("Unable to load everything on this screen.")).toBeTruthy());
    await fireEvent.press(view.getByRole("button"));
    await waitFor(() => expect(view.queryByRole("button")).toBeNull());
    expect(answers[0]).toHaveBeenCalledTimes(2);
    expect(answers[1]).toHaveBeenCalledTimes(2);
    client.clear();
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

  it("ignores a failed notifications-unread query and still calls onRetry", async () => {
    const unread = jest.fn().mockRejectedValue(new Error("offline"));
    const onRetry = jest.fn();
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    function Probe() {
      const bell = useQuery({ queryFn: unread, queryKey: ["notifications-unread", "u1", "shop-1"] });

      return bell.error ? React.createElement(ErrorRetry, { message: "Boom", onRetry }) : null;
    }
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));

    await fireEvent.press(await view.findByText("Try again"));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(unread).toHaveBeenCalledTimes(1);
    client.clear();
  });

  it("when a screen query and notifications-unread both failed, retries only the screen query", async () => {
    const unread = jest.fn().mockRejectedValue(new Error("offline"));
    const bad = jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue("ok");
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    function Probe() {
      useQuery({ queryFn: unread, queryKey: ["notifications-unread", "u1", "shop-1"] });
      const failing = useQuery({ queryFn: bad, queryKey: ["bad"] });

      return failing.error ? React.createElement(ErrorRetry, { message: "Boom" }) : null;
    }
    const view = await render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));

    await fireEvent.press(await view.findByText("Try again"));
    await waitFor(() => expect(view.queryByText("Boom")).toBeNull());
    expect(bad).toHaveBeenCalledTimes(2);
    expect(unread).toHaveBeenCalledTimes(1);
    client.clear();
  });
});
