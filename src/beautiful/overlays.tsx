import { useDialogResize } from "@/hooks/use-dialog-resize";
import {
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { IconClose } from "./icons";
import { usePopupDismiss } from "./popup";
import { renderPortal, useBuiScope, useFloatingPosition, usePortalHost, usePresence } from "./provider";

function isFrontModal(element: HTMLElement) {
  if (element.closest("[inert], [hidden]")) return false;
  const doc = element.ownerDocument;
  const native = doc.querySelector("dialog[open]");
  if (native && !native.contains(element)) return false;
  const modals = Array.from(doc.querySelectorAll('[aria-modal="true"]')).filter((node) => !node.closest("[inert], [hidden]"));
  return modals.at(-1) === element;
}

function tabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, iframe, [tabindex], [contenteditable="true"]',
  )).filter((element) => element.tabIndex >= 0 && !element.matches(":disabled")
    && !element.closest("[inert], [hidden]") && element.getClientRects().length > 0
    && getComputedStyle(element).visibility !== "hidden");
}

const scrollLocks = new WeakMap<Document, { count: number; overflow: string }>();

function lockScroll(doc: Document) {
  const lock = scrollLocks.get(doc) ?? { count: 0, overflow: doc.body.style.overflow };
  if (lock.count++ === 0) doc.body.style.overflow = "hidden";
  scrollLocks.set(doc, lock);
  return () => {
    if (--lock.count) return;
    scrollLocks.delete(doc);
    doc.body.style.overflow = lock.overflow;
  };
}

export function useModalFocus<T extends HTMLElement>(open: boolean, returnFocusRef?: RefObject<HTMLElement | null>, host?: HTMLElement | null) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const doc = dialog.ownerDocument;
    const unlock = lockScroll(doc);
    const previous = doc.activeElement;
    const auto = dialog.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)") ?? dialog.querySelector<HTMLElement>(
      "input:not(:disabled):not([type='hidden']), textarea:not(:disabled)",
    );
    if (!dialog.contains(previous)) (auto ?? dialog).focus({ preventScroll: true });
    const tab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || !isFrontModal(dialog)) return;
      if (doc.querySelector('[role="menu"]:not([inert], [inert] *)')) return;
      const stops = tabStops(dialog);
      const first = stops[0] ?? dialog;
      const last = stops.at(-1) ?? dialog;
      const current = doc.activeElement;
      if (!stops.some((element) => element === current) || current === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    doc.addEventListener("keydown", tab);
    return () => {
      unlock();
      doc.removeEventListener("keydown", tab);
      const target = returnFocusRef?.current ?? (previous instanceof HTMLElement && previous !== doc.body
        && !dialog.contains(previous) ? previous : null);
      if (target?.isConnected && !target.closest("[inert]")) target.focus({ preventScroll: true });
    };
  }, [open, host, returnFocusRef]);
  return ref;
}

export function BuiDialogHeader({ id, title, closeLabel, onClose, disabled }: {
  id?: string;
  title?: ReactNode;
  closeLabel: string;
  onClose?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="bui-dialog-header" data-dialog-title="">
      <h3 id={id} className="bui-dialog-title">{title}</h3>
      {onClose && (
        <button type="button" className="bui-dialog-close" disabled={disabled} aria-label={closeLabel} onClick={onClose}>
          <IconClose size={16} />
        </button>
      )}
    </div>
  );
}

export function BuiDialogBody({ children, busy, resetKey }: { children: ReactNode; busy?: boolean; resetKey?: string }) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (body.current && resetKey !== undefined) body.current.scrollTop = 0;
  }, [resetKey]);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const update = () => {
      if (el.scrollHeight > el.clientHeight) el.tabIndex = 0;
      else el.removeAttribute("tabindex");
    };
    update();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [children]);
  return <div className="bui-dialog-body bui-scroll" ref={body} inert={busy || undefined}>{children}</div>;
}

export function BuiModal({
  open,
  title,
  ariaLabel,
  role = "dialog",
  onClose,
  footer,
  toolbar,
  layout = "form",
  width,
  closable = true,
  closeLabel = "Close",
  escToExit = true,
  onEscape,
  maskClosable = true,
  returnFocusRef,
  className = "",
  backdropLayer = "bui-dialog-layer",
  blur = true,
  animateResize = false,
  describedBy,
  labelledBy,
  dataAttributes,
  inline = false,
  composed = false,
  busy,
  allowCloseWhileBusy = false,
  children,
}: {
  open: boolean;
  title?: ReactNode;
  ariaLabel?: string;
  role?: "dialog" | "alertdialog";
  onClose: () => void;
  footer?: ReactNode;
  toolbar?: ReactNode;
  layout?: "confirm" | "form" | "directory" | "preview";
  width?: string | number;
  closable?: boolean;
  closeLabel?: string;
  escToExit?: boolean;
  onEscape?: () => void;
  maskClosable?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  backdropLayer?: string;
  blur?: boolean;
  animateResize?: boolean;
  describedBy?: string;
  labelledBy?: string;
  dataAttributes?: Record<`data-${string}`, string>;
  /** Keep within an existing top-level overlay so its exit and inert state are inherited. */
  inline?: boolean;
  /** Supply header, scroll region and footer via children for directories and split panes. */
  composed?: boolean;
  busy?: boolean;
  /** A background action may finish after the user dismisses the window. */
  allowCloseWhileBusy?: boolean;
  children: ReactNode;
}) {
  const portalHost = usePortalHost();
  const host = inline ? null : portalHost;
  const titleId = useId();
  const presence = usePresence(open, 180);
  const ref = useModalFocus<HTMLDivElement>(open, returnFocusRef, host);
  useDialogResize(ref, animateResize && open);

  useLayoutEffect(() => {
    if (open && busy && ref.current && isFrontModal(ref.current)) ref.current.focus({ preventScroll: true });
  }, [open, busy, ref]);

  const scope = useBuiScope(`bui-backdrop ${backdropLayer}${blur ? "" : " bui-backdrop-flat"}`);
  const dismiss = useEffectEvent(onEscape ?? onClose);
  const locked = busy && !allowCloseWhileBusy;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const dialog = ref.current;
      if (!dialog || !isFrontModal(dialog)) return;
      if (Array.from(doc.querySelectorAll('[role="menu"]')).some((node) => !node.closest("[inert]"))) return;
      event.preventDefault();
      if (escToExit && !locked) dismiss();
    };
    const doc = ref.current?.ownerDocument ?? document;
    const win = doc.defaultView;
    const windowKey = (event: globalThis.KeyboardEvent) => { if (!(event.target instanceof Node)) onKey(event); };
    doc.addEventListener("keydown", onKey);
    win?.addEventListener("keydown", windowKey);
    return () => {
      doc.removeEventListener("keydown", onKey);
      win?.removeEventListener("keydown", windowKey);
    };
  }, [open, locked, escToExit, ref]);

  if (!presence.mounted) return null;
  return renderPortal(
    <div
      data-state={presence.state}
      data-dialog-layout={layout}
      data-settings-dialog=""
      {...scope}
      {...presence.exitProps}
      onMouseDown={(e) => {
        if (open && !locked && maskClosable && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        {...dataAttributes}
        ref={ref}
        tabIndex={-1}
        role={role}
        onKeyDown={event => {
          // IME cancellation belongs to the focused editor, not a parent drawer or app shortcut.
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) event.stopPropagation();
        }}
        aria-modal="true"
        aria-busy={busy}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        aria-labelledby={labelledBy ?? (!ariaLabel && title ? titleId : undefined)}
        className={`bui-modal ${className}`.trim()}
        style={width ? { width } : undefined}
      >
        {(title !== undefined || closable) && (
          <BuiDialogHeader id={titleId} title={title} closeLabel={closeLabel} onClose={closable ? onClose : undefined} disabled={locked} />
        )}
        {toolbar && <div className="bui-dialog-toolbar" inert={busy || undefined}>{toolbar}</div>}
        {composed ? children : <BuiDialogBody busy={busy}>{children}</BuiDialogBody>}
        {footer !== undefined && footer !== null && <div className="bui-dialog-footer">{footer}</div>}
      </div>
    </div>,
    host,
  );
}

export function BuiDropdown({
  open,
  onOpenChange,
  menu,
  align = "right",
  placement = "bottom",
  block = false,
  menuLabel,
  menuWidth,
  estimatedHeight = 200,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: ReactNode;
  block?: boolean;
  menuLabel?: string;
  menuWidth?: number;
  estimatedHeight?: number;
  align?: "left" | "right";
  placement?: "top" | "bottom";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const host = usePortalHost();
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(ref, presence.mounted, {
    popupRef,
    align,
    placement,
    matchWidth: block,
    minWidth: menuWidth ?? 132,
    estimatedHeight,
  });

  const scope = useBuiScope(`bui-menu-popup ${floating.side === "top" ? "bui-menu-popup-top" : ""} ${align === "right" ? "bui-menu-popup-right" : ""}`);
  usePopupDismiss(open, ref, popupRef, () => onOpenChange(false), (event) => {
    if (event.key === "Tab") {
      event.preventDefault();
      ref.current?.querySelector("button")?.focus({ preventScroll: true });
      onOpenChange(false);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(popupRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled),button:not(:disabled)') ?? []);
    if (!items.length) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
      event.key === "ArrowDown" ? (at + 1) % items.length : (at > 0 ? at : items.length) - 1;
    items[index]?.focus();
  });

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex", width: block ? "100%" : undefined }}>
      {children}
      {presence.mounted &&
        renderPortal(
          <div
            ref={popupRef}
            role="menu"
            aria-label={menuLabel}
            data-state={presence.state}
            {...scope}
            {...presence.exitProps}
            style={menuWidth ? { ...floating.style, overflowY: "auto", ...(!block && { width: menuWidth }) } : floating.style}
          >
            {menu}
          </div>,
          host,
        )}
    </div>
  );
}
