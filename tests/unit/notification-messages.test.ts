import { buildMessage, normalizeLocale, withShopName } from "../../supabase/functions/dispatch-notifications/messages";

const appointment = { service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" }; // 09:00 in America/Sao_Paulo

describe("normalizeLocale", () => {
  it.each([
    ["pt", "pt"],
    ["es", "es"],
    ["en", "en"],
    ["fr", "en"],
    [null, "en"],
    [undefined, "en"],
    [42, "en"],
  ])("%p -> %p", (value, expected) => {
    expect(normalizeLocale(value)).toBe(expected);
  });
});

describe("buildMessage", () => {
  it("says the business booked a time, under the business's name", () => {
    expect(withShopName(buildMessage("appointment.booked_for_you", "pt", { service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" }), "Loja")).toEqual({ body: expect.stringContaining("Agendou um horário para você: Corte em "), title: "Loja" });
  });

  it.each([
    ["pt", "Maria (agendado pela conta Marina A.)"],
    ["en", "Maria (booked by the account Marina A.)"],
    ["es", "Maria (reservado por la cuenta Marina A.)"],
  ])("names the account next to the record's name (%s)", (locale, name) => {
    expect(buildMessage("staff.booked", locale, { booked_by_account: "Marina A.", customer_name: "Maria", service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" }).body).toContain(name);
  });

  it.each([
    ["appointment.booked", "en", "Appointment booked"],
    ["appointment.booked", "pt", "Agendamento confirmado"],
    ["appointment.booked", "es", "Cita reservada"],
    ["appointment.cancelled", "pt", "Agendamento cancelado"],
    ["appointment.rescheduled", "es", "Cita reprogramada"],
    ["appointment.reminder", "en", "Appointment reminder"],
    ["appointment.reminder", "pt", "Lembrete de agendamento"],
    ["recurrence.conflict", "es", "Conflicto en cita recurrente"],
  ])("%s in %s has the title %s", (eventType, locale, title) => {
    expect(buildMessage(eventType, locale, appointment).title).toBe(title);
  });

  it("puts the service and the shop-local time in the body", () => {
    const body = buildMessage("appointment.booked", "pt", appointment).body;

    expect(body).toContain("Corte");
    expect(body).toContain("09:00");
  });

  it.each([
    ["appointment.cancelled", "pt", "Agendamento de Hidratação em"],
    ["appointment.cancelled", "es", "Cita de Hidratação el"],
    ["appointment.rescheduled", "pt", "Agendamento de Hidratação remarcado"],
    ["appointment.rescheduled", "es", "Cita de Hidratação reprogramada"],
  ])("%s in %s keeps the noun outside the service name", (eventType, locale, start) => {
    const body = buildMessage(eventType, locale, { ...appointment, service_name: "Hidratação" }).body;

    expect(body.startsWith(start)).toBe(true);
  });

  it("formats the time in the shop timezone, not UTC", () => {
    expect(buildMessage("appointment.reminder", "en", appointment).body).toContain("09:00");
    expect(buildMessage("appointment.reminder", "en", appointment, "UTC").body).toContain("12:00");
  });

  it("describes a recurrence conflict with its date", () => {
    const body = buildMessage("recurrence.conflict", "en", { occurrence_date: "2026-08-17" }).body;

    expect(body).toMatch(/17/);
    expect(body).toMatch(/conflict/i);
  });

  it("falls back to English for unknown locales", () => {
    expect(buildMessage("appointment.booked", "fr", appointment).title).toBe("Appointment booked");
  });

  it("uses a generic word when the service name is missing", () => {
    expect(buildMessage("appointment.booked", "en", { starts_at: appointment.starts_at }).body).toContain("Appointment");
  });

  it("returns a generic message for an unknown event type", () => {
    expect(buildMessage("something.else", "pt", {})).toEqual({ body: "Você tem uma nova notificação.", title: "Zenc" });
  });

  it("never returns the raw event code as title or body", () => {
    for (const eventType of ["appointment.booked", "appointment.cancelled", "appointment.rescheduled", "appointment.reminder", "recurrence.conflict"]) {
      const { body, title } = buildMessage(eventType, "en", appointment);

      expect(title).not.toContain(eventType);
      expect(body).not.toContain(eventType);
    }
  });
});

describe("staff and recurrence push messages", () => {
  const staff = { customer_name: "Ana", interval_weeks: 2, service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" };

  it.each([
    ["appointment.confirmed", "pt", "Agendamento confirmado"],
    ["staff.awaiting_confirmation", "pt", "Aguardando confirmação"],
    ["staff.awaiting_confirmation", "en", "Awaiting confirmation"],
    ["staff.booked", "es", "Nueva cita"],
    ["staff.cancelled", "pt", "Agendamento cancelado"],
    ["staff.rescheduled", "en", "Appointment rescheduled"],
    ["recurrence.requested", "pt", "Novo pedido de recorrência"],
    ["recurrence.accepted", "en", "Recurrence accepted"],
    ["recurrence.rejected", "es", "Recurrencia rechazada"],
    ["recurrence.cancel_requested", "pt", "Cancelamento de plano solicitado"],
    ["recurrence.cancel_requested", "en", "Plan cancellation requested"],
    ["recurrence.cancel_accepted", "es", "Plan cancelado"],
    ["recurrence.cancel_declined", "pt", "Cancelamento recusado"],
  ])("%s in %s has the title %s", (eventType, locale, title) => {
    expect(buildMessage(eventType, locale, staff).title).toBe(title);
  });

  it("names the customer, service and shop-local time for staff events", () => {
    const body = buildMessage("staff.booked", "pt", staff).body;

    expect(body).toContain("Ana");
    expect(body).toContain("Corte");
    expect(body).toContain("09:00");
  });

  it("names the frequency for recurrence events", () => {
    expect(buildMessage("recurrence.requested", "pt", staff).body).toContain("a cada 2 semanas");
    expect(buildMessage("recurrence.requested", "en", { ...staff, interval_weeks: 1 }).body).toContain("weekly");
  });

  it("names any number of weeks, not only weekly and biweekly", () => {
    expect(buildMessage("recurrence.requested", "pt", { ...staff, interval_weeks: 3 }).body).toContain("a cada 3 semanas");
    expect(buildMessage("recurrence.requested", "en", { ...staff, interval_weeks: 3 }).body).toContain("every 3 weeks");
    expect(buildMessage("recurrence.requested", "es", { ...staff, interval_weeks: 4 }).body).toContain("cada 4 semanas");
  });
});

describe("payout push messages", () => {
  it("tells the owner who is due today, in the owner's language", () => {
    expect(buildMessage("payout.due", "pt", { professional_names: ["Ana", "Caio"], count: 2, date: "2026-10-27" })).toEqual({
      body: "Ana, Caio",
      title: "Hoje é dia de repasse",
    });
    expect(buildMessage("payout.due", "en", { professional_names: ["Ana"], count: 1, date: "2026-10-27" }).title).toBe("Payout day");
  });

  it("marks that more professionals are due than the names listed", () => {
    expect(buildMessage("payout.due", "es", { professional_names: ["Ana", "Beto", "Caio"], count: 5, date: "2026-10-27" }).body).toBe("Ana, Beto, Caio +2");
  });

  it("tells the professional how much arrived", () => {
    const message = buildMessage("payout.paid", "pt", { amount_cents: 7050, paid_on: "2026-10-27" });

    expect(message.title).toBe("Repasse recebido");
    expect(message.body).toContain("70,50");
  });
});

describe("withShopName", () => {
  const booked = (locale: string) => buildMessage("appointment.booked", locale, appointment);

  it.each([["pt", "Agendamento confirmado"], ["en", "Appointment booked"], ["es", "Cita reservada"]])("%s: the shop name is the title and the event title starts the body", (locale, eventTitle) => {
    const plain = booked(locale);

    expect(withShopName(plain, "Studio Bella")).toEqual({ body: `${eventTitle}: ${plain.body}`, title: "Studio Bella" });
  });

  it("matches the example: pt, Corte, 17 Aug 09:00", () => {
    expect(withShopName(booked("pt"), "Studio Bella").body).toMatch(/^Agendamento confirmado: Corte em .+\.$/);
  });

  it.each([[null], [undefined], [""], ["   "]])("keeps today's title and body exactly when the shop name is %p", (name) => {
    expect(withShopName(booked("pt"), name)).toEqual(booked("pt"));
  });

  it("trims the name", () => {
    expect(withShopName(booked("en"), "  Studio Bella ").title).toBe("Studio Bella");
  });

  it("the generic Zenc fallback keeps its body (no 'Zenc: ...' prefix)", () => {
    const unknown = buildMessage("nothing.known", "en", {});

    expect(unknown.title).toBe("Zenc");
    expect(withShopName(unknown, "Studio Bella")).toEqual({ body: unknown.body, title: "Studio Bella" });
  });

  it("works for staff and recurrence events too", () => {
    const staff = buildMessage("staff.awaiting_confirmation", "pt", { customer_name: "Ana", service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" });

    expect(withShopName(staff, "Studio Bella")).toEqual({ body: `Aguardando confirmação: ${staff.body}`, title: "Studio Bella" });
  });
});

describe("a price-on-request booking", () => {
  it.each([
    ["pt", "Novo agendamento a combinar", "Combine o valor pelo WhatsApp e confirme."],
    ["en", "New appointment, price on request", "Agree the price on WhatsApp and confirm."],
    ["es", "Nueva cita a convenir", "Acuerda el valor por WhatsApp y confirma."],
  ])("the staff push in %s says so", (locale, title, hint) => {
    const message = buildMessage("staff.awaiting_confirmation", locale, { customer_name: "Ana", price_on_request: true, service_name: "Tranças", starts_at: "2026-08-17T12:00:00Z" });

    expect(message.title).toBe(title);
    expect(message.body).toContain("Tranças");
    expect(message.body).toContain("Ana");
    expect(message.body).toContain("09:00");
    expect(message.body).toContain(hint);
  });

  it("an ordinary awaiting-confirmation push is unchanged", () => {
    expect(buildMessage("staff.awaiting_confirmation", "pt", { customer_name: "Ana", service_name: "Corte", starts_at: "2026-08-17T12:00:00Z" }).title).toBe("Aguardando confirmação");
  });
});
