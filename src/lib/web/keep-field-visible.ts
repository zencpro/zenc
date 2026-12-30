// Smaller changes are the browser's address bar coming and going.
const KEYBOARD_MIN_HEIGHT = 120;

// Phone browsers: when the on-screen keyboard has opened, the field being typed in is brought into the part still visible, once, so a later
// scroll by hand is respected. Needs `interactive-widget=resizes-content` (app/+html.tsx): without it the page keeps its height under the
// keyboard and has nowhere to scroll. Does nothing in the native app, which has no `visualViewport`.
export function keepFieldVisible(): () => void {
  const viewport = typeof window === "undefined" ? undefined : window.visualViewport;
  if (!viewport) return () => undefined;

  let full = viewport.height;
  let width = viewport.width;
  let open = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    // Turning the phone starts the comparison again.
    full = viewport.width === width ? Math.max(full, viewport.height) : viewport.height;
    width = viewport.width;
    const wasOpen = open;
    open = full - viewport.height > KEYBOARD_MIN_HEIGHT;
    const field = document.activeElement;
    if (open && !wasOpen && (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) field.scrollIntoView({ block: "center" });
  };
  // The keyboard slides in: wait for its final height.
  const onResize = () => {
    clearTimeout(timer);
    timer = setTimeout(settle, 100);
  };
  viewport.addEventListener("resize", onResize);

  return () => {
    clearTimeout(timer);
    viewport.removeEventListener("resize", onResize);
  };
}
