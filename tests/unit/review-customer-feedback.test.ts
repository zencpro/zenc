import { readFileSync } from "fs";
import { join } from "path";

const root = join(__dirname, "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

// The review screen used to need the customer's record before the button worked; the record is now created by the booking itself.
describe("review screen and the customer's record", () => {
  const review = read("app/(customer)/(tabs)/book/review.tsx");

  it("books through useBookAsCustomer, without looking for a record first", () => {
    expect(review).toContain("bookAsCustomer((customerId) => bookAppointment(");
    expect(review).not.toContain("listMyCustomers");
  });
});
