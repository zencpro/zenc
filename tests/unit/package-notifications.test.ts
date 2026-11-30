import { buildMessage } from "../../supabase/functions/dispatch-notifications/messages";
import { notificationPath } from "../../supabase/functions/_shared/notification-path";
import { en } from "../../src/i18n/locales/en";
import { es } from "../../src/i18n/locales/es";
import { pt } from "../../src/i18n/locales/pt";
import { inboxText } from "../../src/features/notifications/inbox-text";
import { inboxRoute } from "../../src/features/notifications/inbox-route";

describe("package push messages", () => {
  it.each([
    ["package.activated", "pt", "Pacote ativado", "Noiva"],
    ["package.activated", "en", "Package activated", "Noiva"],
    ["package.activated", "es", "Paquete activado", "Noiva"],
    ["package.ended", "pt", "Pacote encerrado", "Noiva"],
    ["package.ended", "en", "Package ended", "Noiva"],
    ["package.ended", "es", "Paquete finalizado", "Noiva"],
  ])("%s in %s: title %s and the package name in the body", (eventType, locale, title, name) => {
    const message = buildMessage(eventType, locale, { package_name: name });

    expect(message.title).toBe(title);
    expect(message.body).toContain(name);
    expect(message.body).not.toContain(eventType);
  });

  it("still reads well without a package name", () => {
    const { body } = buildMessage("package.activated", "pt", {});

    expect(body.length).toBeGreaterThan(5);
    expect(body).not.toContain("undefined");
  });

  it("opens the customer's agenda (the package screens arrive with the customer part)", () => {
    expect(notificationPath("package.activated", "customer")).toBe("/appointments");
  });
});

describe("package notifications in the inbox", () => {
  it.each(["package_activated", "package_ended"] as const)("%s has copy in pt, en and es", (kind) => {
    const { bodyKey, titleKey } = inboxText(kind);

    for (const resource of [pt, en, es]) {
      const section = (resource as unknown as { notifications: Record<string, { body: string; title: string }> }).notifications[kind];

      expect(section.title.length).toBeGreaterThan(0);
      expect(section.body).toContain("{{packageName}}");
    }
    expect(titleKey).toBe(`notifications.${kind}.title`);
    expect(bodyKey).toBe(`notifications.${kind}.body`);
  });

  it("routes them to the customer's agenda like the other non-appointment entries", () => {
    expect(inboxRoute("package_activated", "customer")).toBe("/appointments");
    expect(inboxRoute("package_ended", "customer")).toBe("/appointments");
  });
});

describe("a price-on-request booking in the inbox", () => {
  it("uses its own text only for an awaiting-confirmation notice with the flag, in every language", () => {
    expect(inboxText("appointment_awaiting_confirmation", true)).toEqual({ bodyKey: "notifications.appointment_awaiting_price.body", titleKey: "notifications.appointment_awaiting_price.title" });
    expect(inboxText("appointment_awaiting_confirmation", false).titleKey).toBe("notifications.appointment_awaiting_confirmation.title");
    expect(inboxText("appointment_booked", true).titleKey).toBe("notifications.appointment_booked.title");
    for (const resource of [pt, en, es]) {
      const entry = (resource.notifications as unknown as Record<string, { body: string; title: string }>).appointment_awaiting_price;

      expect(entry.title.length).toBeGreaterThan(3);
      expect(entry.body).toContain("{{serviceName}}");
    }
  });
});
