import i18n from "../../src/i18n";

describe("owner calendar naming", () => {
  it("English owner tab says Agenda while agenda titles keep calendar", async () => {
    await i18n.changeLanguage("en");

    expect(i18n.t("tabs.calendar")).toBe("Agenda");
    expect(i18n.t("owner.agenda.titleDay")).toBe("Day calendar");
    expect(i18n.t("owner.agenda.titleWeek")).toBe("Week calendar");
    expect(i18n.t("owner.agenda.titleMonth")).toBe("Month calendar");
    expect(i18n.t("tabs.agenda")).toBe("Agenda");
  });

  it.each(["pt", "es"])("%s keeps Agenda", async (language) => {
    await i18n.changeLanguage(language);

    expect(i18n.t("tabs.calendar")).toBe("Agenda");
  });
});
