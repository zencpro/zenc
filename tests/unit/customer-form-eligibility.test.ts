import { canSubmitCustomerForm, parseCustomerInput } from "../../src/features/customers/validation";

const ready = { fullName: "Walk In", isLoading: false, isSaving: false, shopId: "shop-1" };

describe("customer form eligibility", () => {
  it("needs only a name", () => {
    expect(canSubmitCustomerForm(ready)).toBe(true);
    expect(canSubmitCustomerForm({ ...ready, fullName: "   " })).toBe(false);
  });

  it("waits for the screen to be ready", () => {
    expect(canSubmitCustomerForm({ ...ready, isLoading: true })).toBe(false);
    expect(canSubmitCustomerForm({ ...ready, isSaving: true })).toBe(false);
    expect(canSubmitCustomerForm({ ...ready, shopId: null })).toBe(false);
  });

  it("accepts a name-only customer: no account, e-mail or phone", () => {
    expect(parseCustomerInput({ fullName: " Walk In ", shopId: "11111111-1111-4111-8111-111111111111" })).toEqual({
      email: null, fullName: "Walk In", phone: null, shopId: "11111111-1111-4111-8111-111111111111", userId: null,
    });
  });
});
