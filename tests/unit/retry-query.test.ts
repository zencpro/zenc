import { retryQuery, toDomainError } from "../../src/lib/errors/domain-errors";

it("does not ask again for a customer the server refused, and still retries a bad connection", () => {
  expect(retryQuery(0, toDomainError({ code: "P0007" }))).toBe(false);
  expect(retryQuery(0, toDomainError({ message: "Failed to fetch" }))).toBe(true);
  expect(retryQuery(2, new Error("Failed to fetch"))).toBe(true);
  expect(retryQuery(3, new Error("Failed to fetch"))).toBe(false);
});
