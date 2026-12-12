const KEYBOARD_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[contenteditable='true']")) return true;
  return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

/** Tracks whether the user is currently navigating with keyboard vs pointer. */
export function installKeyboardModality(): () => void {
  const root = document.documentElement;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Tab" || (KEYBOARD_KEYS.has(event.key) && !isEditableTarget(event.target))) {
      root.dataset.keyboardNav = "true";
    }
  };
  const onPointer = () => {
    if (root.dataset.keyboardNav) delete root.dataset.keyboardNav;
  };
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("pointerdown", onPointer, true);
  document.addEventListener("mousedown", onPointer, true);
  document.addEventListener("touchstart", onPointer, { capture: true, passive: true });
  return () => {
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("pointerdown", onPointer, true);
    document.removeEventListener("mousedown", onPointer, true);
    document.removeEventListener("touchstart", onPointer, true);
  };
}
