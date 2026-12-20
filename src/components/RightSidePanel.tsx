import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { BuiIconButton, useBuiScope } from "@/beautiful";

const PANEL = "[data-right-side-panel]";
const BLOCKING = `:is(dialog[open], [aria-modal="true"], [role="menu"]):not(${PANEL}, [inert], [inert] *)`;

export function focusWithinPanel(target: HTMLElement | null) {
  if (!target) return;
  const doc = target.ownerDocument;
  if (doc.activeElement === doc.body || target.closest(PANEL)?.contains(doc.activeElement)) {
    target.focus({ preventScroll: true });
  }
}

export function useSidePanelFocus(open: boolean, trigger: string) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const doc = panel.ownerDocument;
    const previous = doc.activeElement;
    if (previous === doc.body || previous?.matches(trigger)) {
      panel.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
    }
    return () => {
      if (doc.activeElement !== doc.body && !panel.contains(doc.activeElement)) return;
      const button = previous instanceof HTMLElement && previous.isConnected && previous.matches(trigger)
        ? previous : Array.from(doc.querySelectorAll<HTMLElement>(trigger)).find((item) => item.getClientRects().length);
      button?.focus({ preventScroll: true });
    };
  }, [open, trigger]);
  return ref;
}

export function useRightSidePanelEscape(name: string, open: boolean, onEscape: () => void) {
  const dismiss = useEffectEvent(onEscape);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector(BLOCKING)) return;
      const modal = document.querySelector(`${PANEL}[aria-modal="true"]:not([inert], [inert] *)`);
      const focused = event.target instanceof Element ? event.target.closest(PANEL) : null;
      const panels = document.querySelectorAll(`${PANEL}:not([inert], [inert] *)`);
      const panel = modal ?? focused ?? panels[panels.length - 1];
      if (panel?.getAttribute("data-right-side-panel") !== name) return;
      event.preventDefault();
      dismiss();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [name, open]);
}

export function RightSidePanel({ className, ...props }: ComponentProps<"aside">) {
  return (
    <aside
      {...props}
      {...useBuiScope(cn("bui-side-panel relative flex h-full max-w-full shrink-0 flex-col overflow-hidden", className))}
    />
  );
}

export function RightSidePanelHeader({ children, label, onClose, className, ...props }: ComponentProps<"div"> & {
  children: ReactNode;
  label: string;
  onClose: () => void;
}) {
  return (
    <div {...props} className={cn("bui-side-head flex min-h-[50px] shrink-0 items-start gap-2.5 px-4 pt-[13px]", className)}>
      {children}
      <BuiIconButton data-side-panel-close onClick={onClose} label={label} icon={<X size={16} aria-hidden />} />
    </div>
  );
}
