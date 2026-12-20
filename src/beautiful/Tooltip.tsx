import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderPortal, usePresence } from "./provider";

function hintTarget(node: EventTarget | null) {
  return node instanceof Element ? node.closest<HTMLElement>("[data-bui-hint]") : null;
}

// One tooltip serves all anchors so rows and grid cells don't need a wrapper or a timer per item.
export function BuiTooltip() {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open, 130);
  const [hint, setHint] = useState<{ anchor: HTMLElement; text: string; theme?: string } | null>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!presence.mounted) setHint(null);
  }, [presence.mounted]);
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
      setOpen(false);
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
          if (button.hasAttribute("data-hint-truncated")) {
            const parts = [button, ...button.querySelectorAll<HTMLElement>(".bui-row-title, .bui-row-description, [data-truncate]")];
            if (!parts.some(el => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1)) return hide();
          }
          setHint({ anchor: button, text, theme: scope?.dataset.theme });
          setOpen(true);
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
    const preferred = top < 8 ? box.bottom + 6 : top;
    tip.style.top = `${Math.max(8, Math.min(preferred, window.innerHeight - tip.offsetHeight - 8))}px`;
  }, [hint]);
  if (!presence.mounted || !hint?.anchor.isConnected) return null;
  return renderPortal(
    <span ref={bubble} role="tooltip" data-state={presence.state} {...presence.exitProps} className="bui bui-tooltip-bubble" data-theme={hint.theme}>
      {hint.text}
    </span>,
    hint.anchor.closest("dialog[open]") ?? hint.anchor.ownerDocument.body,
  );
}
