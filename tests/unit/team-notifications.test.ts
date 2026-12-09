import { notificationPath } from "../../supabase/functions/_shared/notification-path";
import { createDispatcher } from "../../supabase/functions/dispatch-notifications/dispatch";
import type { ClaimedNotification, Deps } from "../../supabase/functions/dispatch-notifications/dispatch";
import { buildInviteEmail, buildReminderEmail } from "../../supabase/functions/dispatch-notifications/email";
import { buildMessage } from "../../supabase/functions/dispatch-notifications/messages";

const row: ClaimedNotification = {
  attempts: 1, event_type: "team.invite_email", expo_push_token: null, id: "n1", locale: "en", max_attempts: 3,
  payload: { level: "partner", shop_id: "s1", shop_name: "Studio <Ana>" }, recipient_email: "bia@example.com", recipient_role: "customer",
  shop_name: "Studio <Ana>", shop_slug: "ana", web_origin: null, web_subscription: null,
};

describe("the e-mail to someone who already has an account", () => {
  it("names the business and the level, and links to the invite screen of that business", async () => {
    const sendEmail = jest.fn().mockResolvedValue({ ok: true });
    const markSent = jest.fn();
    const deps = { appointmentsUrl: () => "", inviteUrl: (slug: string | null) => `https://${slug}.zencpro.app/invite`, markSent, sendEmail } as unknown as Deps;

    await expect(createDispatcher(deps)([row])).resolves.toEqual({ failed: 0, sent: 1, skipped: 0 });
    const [email, key] = sendEmail.mock.calls[0];
    expect(email.to).toBe("bia@example.com");
    expect(email.subject).toBe("Você foi convidado para ser sócio de Studio <Ana> no Zenc");
    expect(email.html).toContain("Studio &lt;Ana&gt;");
    expect(email.html).toContain('href="https://ana.zencpro.app/invite"');
    expect(email.text).toContain("https://ana.zencpro.app/invite");
    expect(key).toBe("n1");
  });

  it("says funcionário for staff", () => {
    expect(buildInviteEmail({ level: "professional", shop_name: "Studio" }, "u").subject).toBe("Você foi convidado para ser funcionário de Studio no Zenc");
  });
});

describe("the reminder to someone who now works somewhere", () => {
  const payload = { service_name: "Corte", shop_name: "Studio", starts_at: "2026-12-10T13:00:00Z" };

  it("has no button to the customer area, which they no longer have", () => {
    const email = buildReminderEmail(payload, "https://x/appointments", undefined, false);

    expect(email.html).not.toContain("Ver meus agendamentos");
    expect(email.text).not.toContain("Ver meus agendamentos");
    expect(email.html).toContain("Para cancelar ou remarcar, fale com o estabelecimento.");
  });

  it("is unchanged for a customer", () => {
    expect(buildReminderEmail(payload, "https://x/appointments").html).toContain("Ver meus agendamentos");
  });
});

describe("what the partners are told", () => {
  it.each([
    ["team.invite_accepted", "Convite aceito", "Bia agora faz parte da equipe."],
    ["team.invite_declined", "Convite recusado", "Bia recusou o convite."],
  ])("%s", (event, title, body) => {
    expect(buildMessage(event, "pt", { name: "Bia" })).toEqual({ body, title });
    expect(notificationPath(event, "owner")).toBe("/professionals");
  });
});
