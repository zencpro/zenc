import { isRead, READ_TIMEOUT_MS, withReadTimeout } from "../../src/lib/supabase/read-timeout";

const hanging = jest.fn((_input: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
}));

afterEach(() => jest.useRealTimers());

it.each([
  ["https://x/rest/v1/customers?select=id", "GET", true],
  ["https://x/rest/v1/rpc/list_owner_agenda", "POST", true],
  ["https://x/rest/v1/rpc/get_available_slots", "POST", true],
  ["https://x/rest/v1/rpc/staff_link_marks", "POST", true],
  ["https://x/rest/v1/rpc/professional_find_or_create_customer", "POST", false],
  ["https://x/rest/v1/rpc/claim_my_records", "POST", false],
  ["https://x/rest/v1/rpc/reschedule_appointment", "POST", false],
  ["https://x/rest/v1/customers", "PATCH", false],
  ["https://x/auth/v1/token", "POST", false],
])("%s %s", (url, method, read) => expect(isRead(url, method)).toBe(read));

it("gives up on a read that never answers, and never on a write", async () => {
  jest.useFakeTimers();
  const send = withReadTimeout(hanging as unknown as typeof fetch);
  const read = send("https://x/rest/v1/rpc/list_owner_agenda", { method: "POST" });
  const refused = expect(read).rejects.toThrow("aborted");
  let writeEnded = false;
  void send("https://x/rest/v1/rpc/reschedule_appointment", { method: "POST" }).finally(() => { writeEnded = true; });

  await jest.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
  await refused;
  await jest.advanceTimersByTimeAsync(60_000);
  expect(writeEnded).toBe(false);
});
