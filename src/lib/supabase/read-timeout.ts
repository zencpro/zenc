// React Native's fetch has no time limit: with the Wi-Fi off and no answer, a screen kept its spinner for minutes. Reads give up after 8 s and the
// screen offers to try again. Writes keep waiting: giving up on one does not undo it on the server.
export const READ_TIMEOUT_MS = 8000;
// By their names; the second group is the functions that only read (`stable` in the database) under another kind of name.
const READ_FUNCTION = /\/rest\/v1\/rpc\/((list|get|count|search|find)_|(check_staff_booking|is_shop_owner|professional_search_customers|resolve_effective_service|shop_setup_status|staff_link_marks)$)/;

export function isRead(url: string, method = "GET"): boolean {
  return READ_FUNCTION.test(url) || (method.toUpperCase() === "GET" && url.includes("/rest/v1/"));
}

// When a read was last given up. Asking again right after that only makes the person wait twice.
let lastTimeout = 0;
export const readJustTimedOut = () => Date.now() - lastTimeout < 1000;

export function withReadTimeout(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isRead(url, init?.method)) return send(input, init);

    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(() => {
      lastTimeout = Date.now();
      abort();
    }, READ_TIMEOUT_MS);
    if (init?.signal?.aborted) abort();
    init?.signal?.addEventListener("abort", abort);
    try {
      return await send(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      init?.signal?.removeEventListener("abort", abort);
    }
  };
}
