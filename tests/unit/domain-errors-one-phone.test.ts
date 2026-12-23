import i18n from "../../src/i18n";
import { errorMessage } from "../../src/i18n/errors";
import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";
import { DomainError, PhoneOwnerError, isPhoneRefusal, toDomainError } from "../../src/lib/errors/domain-errors";

describe("one-phone domain errors", () => {
  it("maps P0070 to LOOKUP_REQUIRED", () => {
    const err = toDomainError({ code: "P0070", message: "LOOKUP_REQUIRED" });

    expect(err).toBeInstanceOf(DomainError);
    expect(err.code).toBe("LOOKUP_REQUIRED");
    expect(isPhoneRefusal(err)).toBe(false);
  });

  it("maps P0071 to PhoneOwnerError with ownerName", () => {
    const err = toDomainError({ code: "P0071", details: "  Ana Souza  ", message: "CUSTOMER_PHONE_IN_USE" });

    expect(err).toBeInstanceOf(PhoneOwnerError);
    expect(err.code).toBe("CUSTOMER_PHONE_IN_USE");
    expect((err as PhoneOwnerError).ownerName).toBe("Ana Souza");
    expect(err.name).toBe("PhoneOwnerError");
    expect(isPhoneRefusal(err)).toBe(true);
  });

  it("maps P0072 to PhoneOwnerError with partial name", () => {
    const err = toDomainError({ code: "P0072", details: "Marina A.", message: "PHONE_ZENC_ACCOUNT" });

    expect(err).toBeInstanceOf(PhoneOwnerError);
    expect(err.code).toBe("PHONE_ZENC_ACCOUNT");
    expect((err as PhoneOwnerError).ownerName).toBe("Marina A.");
    expect(isPhoneRefusal(err)).toBe(true);
  });

  it("maps 23505 on customers_shop_phone_key to PhoneOwnerError with null ownerName", () => {
    const err = toDomainError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "customers_shop_phone_key"',
    });

    expect(err).toBeInstanceOf(PhoneOwnerError);
    expect(err.code).toBe("CUSTOMER_PHONE_IN_USE");
    expect((err as PhoneOwnerError).ownerName).toBeNull();
    expect(isPhoneRefusal(err)).toBe(true);
  });

  it("does not map unrelated 23505 constraints to CUSTOMER_PHONE_IN_USE", () => {
    const err = toDomainError({
      code: "23505",
      message: 'duplicate key value violates unique constraint "customers_shop_email_key"',
    });

    expect(err.code).toBe("BOOKING_REQUEST_FAILED");
  });
});

describe("errorMessage interpolation and locale parity", () => {
  beforeAll(async () => i18n.changeLanguage("pt"));

  it("renders CUSTOMER_PHONE_IN_USE with and without ownerName", () => {
    const withName = new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", "Ana Souza", "dup");
    const withoutName = new PhoneOwnerError("CUSTOMER_PHONE_IN_USE", null, "dup");

    expect(errorMessage(withName, (key, opts) => i18n.t(key, opts), "fallback")).toBe(
      "Este número já é de Ana Souza, cliente deste estabelecimento. Use esse cadastro ou cadastre sem telefone.",
    );
    expect(errorMessage(withoutName, (key, opts) => i18n.t(key, opts), "fallback")).toBe(
      "Este número já é de outro cliente deste estabelecimento. Use esse cadastro ou cadastre sem telefone.",
    );
  });

  it("renders PHONE_ZENC_ACCOUNT with partial name", () => {
    const err = new PhoneOwnerError("PHONE_ZENC_ACCOUNT", "Marina A.", "acc");

    expect(errorMessage(err, (key, opts) => i18n.t(key, opts), "fallback")).toBe(
      "A conta Zenc de Marina A. já usa este número. Para usá-lo, escolha essa conta ao buscar o número, ou cadastre sem telefone.",
    );
  });

  it("renders LOOKUP_REQUIRED", () => {
    expect(errorMessage(new DomainError("LOOKUP_REQUIRED", "look"), (key, opts) => i18n.t(key, opts), "fallback")).toBe("Busque o número antes de salvar.");
  });

  it("has all new keys in pt, es, and en", () => {
    const keys = [
      "CUSTOMER_PHONE_IN_USE",
      "CUSTOMER_PHONE_IN_USE_unnamed",
      "PHONE_ZENC_ACCOUNT",
      "LOOKUP_REQUIRED",
    ];

    for (const resource of [pt, es, en]) {
      for (const key of keys) {
        expect((resource.errors.codes as Record<string, string>)[key]).toBeTruthy();
      }
      expect(resource.staffField.sharedPhone).toBeTruthy();
    }
  });
});
