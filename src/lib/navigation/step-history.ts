// Web only: the browser Back (and the mouse's back button) inside a flow of steps goes back ONE step instead of leaving the whole flow.
// While some focused flow has a step behind, one extra history entry (the sentinel) sits on top; Back pops it, the flow goes one step back and the
// sentinel is put again if there is still a step behind. When the steps run out through the on-screen arrow the sentinel is consumed too, so the
// next Back leaves the flow as it always did. A flow that is left some other way (navigation, unmount) just forgets the sentinel: going back
// through the history there must never be undone from here.
type Handler = { canPop: () => boolean; pop: () => void };

const handlers: Handler[] = [];
let sentinel = false;
let ignore = 0;
let routerBack: ReturnType<typeof setTimeout> | null = null;
let listening = false;

const wanted = () => handlers.some((handler) => handler.canPop());
const topHandler = () => [...handlers].reverse().find((handler) => handler.canPop());

function forgetRouterBack() {
  if (routerBack !== null) clearTimeout(routerBack);
  routerBack = null;
}

function onPopState() {
  if (routerBack !== null) {
    forgetRouterBack();

    return;
  }
  if (ignore > 0) {
    ignore -= 1;

    return;
  }
  if (!sentinel) return;
  sentinel = false;
  topHandler()?.pop();
  // The flow re-rendered with its new step: put the sentinel again if there is still a step behind.
  setTimeout(() => {
    if (!sentinel && wanted()) arm();
  }, 0);
}

function arm() {
  if (typeof window === "undefined") return;
  if (!listening) {
    window.addEventListener("popstate", onPopState);
    listening = true;
  }
  window.history.pushState({ zencStep: true }, "");
  sentinel = true;
}

export const stepHistory = {
  // Call right before `router.back()` when the screen behind may be a flow: it is focused (and puts its sentinel) before the browser moves, so the
  // popstate that follows is the router's, not a Back pressed inside the flow. Forgotten soon, in case the router had nothing to move.
  expectRouterBack() {
    if (!listening) return;
    forgetRouterBack();
    routerBack = setTimeout(() => { routerBack = null; }, 500);
  },
  register(handler: Handler) {
    handlers.push(handler);

    return {
      // The flow's canPop may have changed: arm when a step appeared, consume the sentinel when the steps ran out.
      changed() {
        if (typeof window === "undefined") return;
        if (wanted() && !sentinel) arm();
        else if (!wanted() && sentinel && handlers.includes(handler)) {
          sentinel = false;
          ignore += 1;
          window.history.back();
        }
      },
      unregister() {
        const index = handlers.indexOf(handler);

        if (index >= 0) handlers.splice(index, 1);
        if (!wanted()) sentinel = false;
      },
    };
  },
};
