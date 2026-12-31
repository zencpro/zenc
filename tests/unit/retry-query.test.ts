import { retryQuery, toDomainError } from "../../src/lib/errors/domain-errors";
import { READ_TIMEOUT_MS, withReadTimeout } from "../../src/lib/supabase/read-timeout";

it("does not ask again for a customer the server refused, and still retries a bad connection", () => {
  expect(retryQuery(0, toDomainError({ code: "P0007" }))).toBe(false);
  expect(retryQuery(0, toDomainError({ message: "Failed to fetch" }))).toBe(true);
  expect(retryQuery(1, new Error("Failed to fetch"))).toBe(false);
});

it("does not insist right after the server left a read without an answer", async () => {
  jest.useFakeTimers();
  const send = withReadTimeout((async (_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  })) as unknown as typeof fetch);
  const refused = expect(send("https://x/rest/v1/rpc/list_owner_agenda", { method: "POST" })).rejects.toThrow("aborted");

  await jest.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
  await refused;
  expect(retryQuery(0, new Error("aborted"))).toBe(false);
  await jest.advanceTimersByTimeAsync(5000);
  expect(retryQuery(0, new Error("Failed to fetch"))).toBe(true);
  jest.useRealTimers();
});
