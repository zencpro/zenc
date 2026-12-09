import { useState } from "react";

import type { PendingInvite } from "./api";

// "Convite enviado para …" is only true while that invite waits. The team screen stays mounted, so without this the note outlived the
// answer: once a list read after sending no longer has the address (accepted, declined or cancelled), the note is gone.
export function useSentNote(pending: { data: PendingInvite[] | undefined; dataUpdatedAt: number }) {
  const [sent, setSent] = useState<{ at: number; email: string; text: string } | null>(null);
  const answered = sent !== null && pending.dataUpdatedAt > sent.at && !pending.data?.some((invite) => invite.email.toLowerCase() === sent.email.toLowerCase());

  return {
    clear: () => setSent(null),
    show: (email: string, text: string) => setSent({ at: Date.now(), email, text }),
    text: sent && !answered ? sent.text : null,
  };
}
