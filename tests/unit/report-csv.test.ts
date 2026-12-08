import { professionalReportCsv, ownerReportCsv, toCsv } from "../../src/features/reports/csv";

const BOM = "﻿";

describe("toCsv", () => {
  it("uses ; as delimiter, CRLF rows and a BOM so Brazilian Excel opens it directly", () => {
    expect(toCsv([["a", "b"], ["1", "2"]])).toBe(`${BOM}a;b\r\n1;2`);
  });

  it("quotes cells with delimiter, quotes or line breaks, and doubles inner quotes", () => {
    expect(toCsv([['He said "hi"', "a;b", "line\nbreak", "plain"]])).toBe(`${BOM}"He said ""hi""";"a;b";"line\nbreak";plain`);
  });

  it("neutralises spreadsheet formulas in text cells", () => {
    expect(toCsv([["=SUM(A1)", "+1", "-1", "@x", "ok"]])).toBe(`${BOM}'=SUM(A1);'+1;'-1;'@x;ok`);
  });
});

const labels = {
  professional: "Professional", professionalShare: "Professional share", cancelled: "Cancelled", completed: "Completed", date: "Date", earnings: "Earnings",
  noShow: "No-show", rentEstimate: "Rent (estimate)", rentPaid: "Rent paid", salary: "Fixed salary", salaryPaid: "Salary paid", revenue: "Revenue", service: "Service", upcoming: "Upcoming",
  customer: "Customer", package: "Package", paidOn: "Paid on",
  averageTicket: "Average ticket", packages: "Packages", plans: "Plans", single: "Single services", total: "Total revenue",
};

describe("ownerReportCsv", () => {
  it("writes days, professionals and services with decimal-comma amounts", () => {
    const csv = ownerReportCsv(
      {
        professionals: [{ professionalId: "b", professionalShareCents: 5000, compensationType: "chair_rental", completed: 1, grossCents: 5000, name: "Bruno", packageShareCents: 0, rentEstimateCents: 7000, rentPaidCents: 5000, salaryPaidCents: 0 }],
        days: [{ cancelled: 1, completed: 4, date: "2026-10-01", grossCents: 16000, noShow: 0, planCents: 6000, planCompleted: 2, singleCents: 10000, singleCompleted: 2, upcoming: 2 }],
        services: [{ completed: 3, grossCents: 11000, name: "Cut; Beard", serviceId: "s" }],
        packages: { count: 0, items: [], paidCents: 0 },
      },
      labels,
    );

    expect(csv).toBe([
      `${BOM}Single services;100,00`,
      "Plans;60,00",
      "Packages;0,00",
      "Total revenue;160,00",
      "Average ticket;40,00",
      "",
      "Date;Completed;Cancelled;No-show;Upcoming;Revenue",
      "2026-10-01;4;1;0;2;160,00",
      "",
      "Professional;Completed;Revenue;Professional share;Rent (estimate);Rent paid",
      "Bruno;1;50,00;50,00;70,00;50,00",
      "",
      "Service;Completed;Revenue",
      '"Cut; Beard";3;110,00',
    ].join("\r\n"));
  });
});

describe("ownerReportCsv packages", () => {
  it("adds a Packages block with what was paid in the period", () => {
    const csv = ownerReportCsv(
      {
        professionals: [], days: [], services: [],
        packages: { count: 1, items: [{ customerName: "Ana", id: "cp", name: "Pacote Noiva", paidOn: "2026-10-03", priceCents: 20000 }], paidCents: 20000 },
      },
      labels,
    );

    expect(csv.split("\r\n").slice(0, 5)).toEqual([`${BOM}Single services;0,00`, "Plans;0,00", "Packages;200,00", "Total revenue;200,00", "Average ticket;200,00"]);
    expect(csv.split("\r\n").slice(-2)).toEqual(["Package;Customer;Paid on;Revenue", "Pacote Noiva;Ana;2026-10-03;200,00"]);
  });
});

describe("professionalReportCsv", () => {
  it("writes the professional's own days", () => {
    const csv = professionalReportCsv({ salaryCents: 0, days: [{ cancelled: 0, completed: 2, date: "2026-10-01", earningsCents: 8000, noShow: 1, upcoming: 0 }], services: [{ completed: 2, name: "Cut", serviceId: "s" }] }, labels);

    expect(csv).toBe([
      `${BOM}Date;Completed;Cancelled;No-show;Upcoming;Earnings`,
      "2026-10-01;2;0;1;0;80,00",
      "",
      "Service;Completed",
      "Cut;2",
    ].join("\r\n"));
  });
});

describe("ownerReportCsv summary", () => {
  it("leaves the average ticket empty when nothing was sold", () => {
    const csv = ownerReportCsv({ professionals: [], days: [], services: [], packages: { count: 0, items: [], paidCents: 0 } }, labels);

    expect(csv.split("\r\n").slice(0, 6)).toEqual([`${BOM}Single services;0,00`, "Plans;0,00", "Packages;0,00", "Total revenue;0,00", "Average ticket;", ""]);
  });
});

describe("ownerReportCsv salary", () => {
  const person = { completed: 1, grossCents: 10_000, name: "Ana", packageShareCents: 0, professionalId: "p", professionalShareCents: 1_000, rentEstimateCents: 0, rentPaidCents: 0 };
  const csvOf = (compensationType: "commission" | "salary", salaryPaidCents: number) =>
    ownerReportCsv({ days: [], packages: { count: 0, items: [], paidCents: 0 }, professionals: [{ ...person, compensationType, salaryPaidCents }], services: [] }, labels);

  it("adds the salary column only when someone has a salary", () => {
    expect(csvOf("salary", 3_000)).toContain(";Rent paid;Salary paid\r\nAna;1;100,00;10,00;0,00;0,00;30,00");
    expect(csvOf("commission", 0)).not.toContain("Salary paid");
    expect(csvOf("commission", 0)).toContain("Ana;1;100,00;10,00;0,00;0,00\r\n");
  });
});
