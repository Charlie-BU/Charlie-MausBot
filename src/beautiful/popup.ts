import { isTypeaheadKey, nextMenuIndex, typeaheadMatch, typeaheadText, type Typeahead } from "@/lib/menu-keys";
import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

type PopupRef = RefObject<HTMLElement | null>;

/** WebKit delivers the confirming Enter or cancelling Escape with keyCode 229 after compositionend. */
export function isImeComposing(event?: Partial<Pick<KeyboardEvent, "isComposing" | "keyCode">> | null): boolean {
  return Boolean(event?.isComposing || event?.keyCode === 229);
}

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
      if (event.defaultPrevented || isImeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const trigger = anchor.current?.querySelector<HTMLElement>('[role="combobox"]:not(:disabled)')
          ?? anchor.current?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)");
        trigger?.focus({ preventScroll: true });
        dismiss();
      } else if (inside(event.target)) {
        key(event);
      }
    };
    const windowKey = (event: KeyboardEvent) => {
      if (!(event.target instanceof Node)) handleKey(event);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", handleKey, true);
    window.addEventListener("keydown", windowKey, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", handleKey, true);
      window.removeEventListener("keydown", windowKey, true);
    };
  }, [open, anchor, popup]);
}

export function useMenuNavigation() {
  const typed = useRef<Typeahead | null>(null);
  return (event: Pick<KeyboardEvent, "key" | "timeStamp" | "altKey" | "ctrlKey" | "metaKey" | "preventDefault">, items: HTMLElement[]) => {
    const active = items.indexOf(document.activeElement as HTMLElement);
    let next = nextMenuIndex(event.key, active, items.length);
    if (next !== null) typed.current = null;
    else if (isTypeaheadKey(event)) {
      typed.current = typeaheadText(typed.current, event.key, event.timeStamp);
      const labels = items.map(item => item.getAttribute("aria-label") ?? item.textContent ?? "");
      next = typeaheadMatch(labels, active, typed.current.text) ?? typeaheadMatch(labels, active, event.key);
    }
    if (next === null) return false;
    event.preventDefault();
    items[next]?.focus();
    return true;
  };
}
