import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

function hintTarget(node: EventTarget | null) {
  return node instanceof Element ? node.closest<HTMLElement>("[data-bui-hint]") : null;
}

export function BuiTooltipHost() {
  const [hint, setHint] = useState<{ anchor: HTMLElement; text: string; theme?: string } | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: number | undefined;
    let target: HTMLElement | null = null;
    let stopObserving: (() => void) | undefined;
    const hide = () => {
      if (!target) return;
      target = null;
      window.clearTimeout(timer);
      stopObserving?.();
      stopObserving = undefined;
      setHint(null);
    };
    const show = (event: FocusEvent | PointerEvent) => {
      if ("pointerType" in event && event.pointerType === "touch") return;
      const button = hintTarget(event.target);
      if (!button || button === target || button.closest("[inert]")) return;
      if (event.type === "focusin" && !button.matches(":focus-visible")) return;
      hide();
      target = button;
      timer = window.setTimeout(() => {
        const scope = button.closest<HTMLElement>(".bui");
        const update = () => {
          if (target !== button) return;
          const text = button.dataset.buiHint;
          if (!text || !button.isConnected || button.closest("[inert]")) return hide();
          setHint({ anchor: button, text, theme: scope?.dataset.theme });
        };
        const changes = new MutationObserver(update);
        changes.observe(button, { attributeFilter: ["data-bui-hint", "data-theme"] });
        if (scope && scope !== button) changes.observe(scope, { attributeFilter: ["data-theme"] });
        const visibility = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
          if (!entry?.isIntersecting && target === button) hide();
        }) : undefined;
        visibility?.observe(button);
        stopObserving = () => {
          changes.disconnect();
          visibility?.disconnect();
        };
        update();
      }, event.type === "focusin" ? 300 : 500);
    };
    const leave = (event: FocusEvent | PointerEvent) => {
      if (target && hintTarget(event.target) === target && hintTarget(event.relatedTarget) !== target) hide();
    };
    document.addEventListener("pointerover", show);
    document.addEventListener("pointerout", leave);
    document.addEventListener("focusin", show);
    document.addEventListener("focusout", leave);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      stopObserving?.();
      document.removeEventListener("pointerover", show);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("focusin", show);
      document.removeEventListener("focusout", leave);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);
  useLayoutEffect(() => {
    const tip = bubble.current;
    if (!hint || !tip) return;
    const box = hint.anchor.getBoundingClientRect();
    const left = box.left + (box.width - tip.offsetWidth) / 2;
    const top = box.top - tip.offsetHeight - 6;
    tip.style.left = `${Math.max(8, Math.min(left, window.innerWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${top < 8 ? box.bottom + 6 : top}px`;
  }, [hint]);
  if (!hint?.anchor.isConnected) return null;
  return createPortal(
    <div ref={bubble} role="tooltip" className="bui bui-tooltip-bubble" data-theme={hint.theme}>
      {hint.text}
    </div>,
    hint.anchor.closest("dialog[open]") ?? hint.anchor.ownerDocument.body,
  );
}
