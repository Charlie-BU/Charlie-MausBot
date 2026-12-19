import { useEffect, useEffectEvent, type RefObject } from "react";

type PopupRef = RefObject<HTMLElement | null>;

export function usePopupDismiss(
  open: boolean,
  anchor: PopupRef,
  popup: PopupRef,
  close: () => void,
  onKey?: (event: KeyboardEvent) => void,
) {
  const dismiss = useEffectEvent(close);
  const key = useEffectEvent((event: KeyboardEvent) => onKey?.(event));
  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (anchor.current?.contains(target) || popup.current?.contains(target));
    const outside = (event: Event) => {
      if (!inside(event.target)) dismiss();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        anchor.current?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus({ preventScroll: true });
        dismiss();
      } else if (inside(event.target)) {
        key(event);
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", handleKey, true);
    };
  }, [open, anchor, popup]);
}
