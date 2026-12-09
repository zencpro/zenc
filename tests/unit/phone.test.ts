import { formatPhone, phoneDigits, phoneFromEdit } from "../../src/features/account/phone";

describe("phoneDigits", () => {
  it("keeps digits only", () => {
    expect(phoneDigits("(11) 91234-5678")).toBe("11912345678");
    expect(phoneDigits("(11)91234-5678")).toBe("11912345678");
    expect(phoneDigits("abc")).toBe("");
    expect(phoneDigits("")).toBe("");
  });

  it("drops a pasted +55 country code", () => {
    expect(phoneDigits("+55 11 90000-0000")).toBe("11900000000");
    expect(phoneDigits("5511900000000")).toBe("11900000000");
  });

  it("is at most 11 digits", () => {
    expect(phoneDigits("119123456789999")).toBe("11912345678");
  });

  it("keeps a 10-digit landline as it is", () => {
    expect(phoneDigits("1112345678")).toBe("1112345678");
  });
});

describe("formatPhone", () => {
  it("formats 11 digits as (00) 00000-0000 and 10 digits as (00) 0000-0000", () => {
    expect(formatPhone("11912345678")).toBe("(11) 91234-5678");
    expect(formatPhone("1112345678")).toBe("(11) 1234-5678");
  });

  it("formats partial input progressively", () => {
    expect(formatPhone("")).toBe("");
    expect(formatPhone("1")).toBe("(1");
    expect(formatPhone("11")).toBe("(11");
    expect(formatPhone("119")).toBe("(11) 9");
    expect(formatPhone("119123")).toBe("(11) 9123");
    expect(formatPhone("1191234")).toBe("(11) 9123-4");
    expect(formatPhone("1191234567")).toBe("(11) 9123-4567");
  });

  it("accepts already formatted input (old stored values, pasted text) and re-formats it", () => {
    expect(formatPhone("(11)91234-5678")).toBe("(11) 91234-5678");
    expect(formatPhone("(11) 91234-5678")).toBe("(11) 91234-5678");
    expect(formatPhone("11 91234 5678")).toBe("(11) 91234-5678");
    expect(formatPhone("+55 11 90000-0000")).toBe("(11) 90000-0000");
  });

  it("ignores letters and everything past 11 digits", () => {
    expect(formatPhone("abc")).toBe("");
    expect(formatPhone("1a1b9")).toBe("(11) 9");
    expect(formatPhone("119123456789999")).toBe("(11) 91234-5678");
  });
});

describe("long-distance prefixes", () => {
  it.each([
    ["011 91234-5678", "11912345678"],
    ["0xx11 91234-5678", "11912345678"],
    ["0XX11 3333-4444", "1133334444"],
    ["0 21 11 91234-5678", "11912345678"],
    ["021 11 91234-5678", "11912345678"],
    ["021 11 3333-4444", "1133334444"],
    ["+55 (011) 91234-5678", "11912345678"],
    ["055 99123-4567", "55991234567"],
    ["\u202a+55 11 91234-5678\u202c", "11912345678"],
    ["11.91234.5678", "11912345678"],
    ["0", ""],
    ["011", "11"],
  ])("reads %j as %s", (pasted, digits) => {
    expect(phoneDigits(pasted)).toBe(digits);
    expect(formatPhone(pasted)).toBe(formatPhone(digits));
  });
});

describe("phoneFromEdit", () => {
  const old = "(11) 91234-5678";

  it.each([
    ["a number pasted after the old one", old, `${old}21 98888-7777`, "21988887777"],
    ["with the country code", old, `${old}+55 21 98888-7777`, "21988887777"],
    ["with the trunk zero", old, `${old}021 98888-7777`, "21988887777"],
    ["a number pasted before the old one", old, `(21) 98888-7777${old}`, "21988887777"],
    ["a landline pasted over a half typed number", "(11) 9", "(11) 92133334444", "2133334444"],
    ["a number pasted over a selection that starts like it", "(11", "(11) 91234-5678", "11912345678"],
    ["a number pasted over everything", old, "21 98888-7777", "21988887777"],
    ["one typed digit", "(11) 9123", "(11) 91234", "1191234"],
    ["a digit typed past the end", old, `${old}9`, "11912345678"],
    ["the local number pasted after the DDD", "(11", "(1191234-5678", "11912345678"],
    ["a deleted digit", old, "(11) 91234-567", "1191234567"],
    ["the first paste", "", "011 91234-5678", "11912345678"],
  ])("%s", (_name, previous, next, digits) => {
    expect(phoneFromEdit(previous, next)).toBe(digits);
  });
});
