import { GlideMenu } from "./GlideMenu";
import { useDialogResize } from "@/hooks/use-dialog-resize";
import { glassPopupFrameStyle } from "@/lib/glass-popup";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
  type RefObject,
  type Ref,
  type HTMLAttributes,
} from "react";
import { IconClose } from "./icons";
import { isImeComposing, useMenuNavigation, usePopupDismiss } from "./popup";
import { BuiPortalContext, renderPortal, useBuiScope, useFloatingPosition, usePortalHost, usePresence } from "./provider";

const keepInside = (event: SyntheticEvent) => event.stopPropagation();

export function BuiHoverPopover({
  children, content, disabled, width = 272, label, ...props
}: Omit<HTMLAttributes<HTMLSpanElement>, "content"> & {
  content: ReactNode;
  disabled?: boolean;
  width?: number;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const host = usePortalHost();
  const presence = usePresence(open && !disabled, 140);
  const { style } = useFloatingPosition(triggerRef, presence.mounted, { popupRef, minWidth: width, align: "center" });
  const scope = useBuiScope("bui-flyout bui-scroll bui-popover-card");
  const cancel = () => clearTimeout(timer.current);
  const close = () => { cancel(); setOpen(false); };
  const show = () => {
    cancel();
    if (disabled || open) return;
    timer.current = setTimeout(() => {
      if (!triggerRef.current?.closest('[aria-expanded="true"]')) setOpen(true);
    }, 250);
  };
  const hide = () => {
    cancel();
    timer.current = setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => {
    if (disabled) setOpen(false);
    return cancel;
  }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isImeComposing(event)) return;
      event.stopPropagation();
      event.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);
  return (
    <span {...props} ref={triggerRef} data-bui-hint=""
      onPointerEnter={event => { if (event.pointerType !== "touch") show(); }}
      onPointerLeave={hide} onPointerDown={close} onFocusCapture={show} onBlurCapture={hide}>
      {children}
      {presence.mounted && renderPortal(
        <div ref={popupRef} role="group" aria-label={label} {...scope}
          data-state={presence.state} {...presence.exitProps} style={{ ...style, width }}
          onPointerEnter={cancel} onPointerLeave={hide}
          onPointerDown={keepInside} onMouseDown={keepInside} onClick={keepInside} onKeyDown={keepInside}>
          {content}
        </div>, host)}
    </span>
  );
}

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

export function useModalFocus<T extends HTMLElement>(open: boolean, returnFocusRef?: RefObject<HTMLElement | null>, host?: HTMLElement | null, initialFocus: "auto" | "dialog" = "auto") {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const doc = dialog.ownerDocument;
    const unlock = lockScroll(doc);
    const previous = doc.activeElement;
    const auto = initialFocus === "dialog" ? dialog : dialog.querySelector<HTMLElement>("[data-autofocus]:not(:disabled, [inert] *, [hidden] *)") ?? dialog.querySelector<HTMLElement>(
      "input:not(:disabled, [type='hidden'], [inert] *, [hidden] *), textarea:not(:disabled, [inert] *, [hidden] *)",
    );
    if (!dialog.contains(previous)) (auto ?? dialog).focus({ preventScroll: true });
    const tab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || !isFrontModal(dialog)) return;
      if (event.target instanceof Node && dialog.contains(event.target)) event.stopPropagation();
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
      if (doc.activeElement && doc.activeElement !== doc.body && !dialog.contains(doc.activeElement)) return;
      const target = returnFocusRef?.current ?? (previous instanceof HTMLElement && previous !== doc.body
        && !dialog.contains(previous) ? previous : null);
      if (target?.isConnected && !target.closest("[inert]")) target.focus({ preventScroll: true });
    };
  }, [open, host, returnFocusRef, initialFocus]);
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

export interface BuiModalProps {
  ref?: Ref<HTMLDivElement>;
  id?: string;
  /** Retain the browser top layer when a panel can open above another native dialog. */
  topLayer?: boolean;
  keepMounted?: boolean;
  singleton?: string;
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
  initialFocus?: "auto" | "dialog";
  isolateKeys?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  backdropLayer?: string;
  backdropProps?: Pick<HTMLAttributes<HTMLDivElement>, "style" | "onMouseDown"> & Record<`data-${string}`, string>;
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
}

type DrawerSide = "left" | "right" | "bottom";

export function BuiDrawer({ side = "right", ...props }: BuiModalProps & { side?: DrawerSide }) {
  return <DialogSurface {...props} drawerSide={side} />;
}

export function BuiModal(props: BuiModalProps) {
  return <DialogSurface {...props} />;
}

function DialogSurface({
  drawerSide,
  ref: outerRef,
  id,
  topLayer = false,
  keepMounted = false,
  singleton,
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
  initialFocus,
  isolateKeys = false,
  returnFocusRef,
  className = "",
  backdropLayer = "bui-dialog-layer",
  backdropProps,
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
}: BuiModalProps & { drawerSide?: DrawerSide }) {
  const portalHost = usePortalHost();
  const host = inline ? null : portalHost;
  const titleId = useId();
  const presence = usePresence(open, 180);
  const ref = useModalFocus<HTMLDivElement>(open && !topLayer, returnFocusRef, host, initialFocus);
  const nativeRef = useRef<HTMLDialogElement>(null);
  const imeEscapeAt = useRef(-Infinity);
  const [nativeHost, setNativeHost] = useState<HTMLDialogElement | null>(null);
  const attachNative = useCallback((node: HTMLDialogElement | null) => {
    nativeRef.current = node;
    setNativeHost(node);
  }, []);
  const nativeScope = useBuiScope(`fading-dialog ${drawerSide ? `bui-drawer is-${drawerSide}` : "bui-modal"} ${className}`.trim());
  const restore = useEffectEvent(() => {
    const target = returnFocusRef?.current;
    if (target?.isConnected && !target.closest("[inert]")) target.focus({ preventScroll: true });
  });
  useLayoutEffect(() => {
    const dialog = nativeRef.current;
    if (!dialog || !topLayer || !open) return;
    const doc = dialog.ownerDocument;
    if (singleton && [...doc.querySelectorAll<HTMLDialogElement>("dialog[open]")].some(el => el.dataset.singleton === singleton)) return;
    const unlock = lockScroll(doc);
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)")?.focus({ preventScroll: true });
    return () => {
      unlock();
      dialog.close();
      restore();
    };
  }, [topLayer, singleton, host, open]);
  useImperativeHandle(outerRef, () => ref.current!, [ref, presence.mounted, host]);
  useDialogResize(topLayer ? nativeRef : ref, animateResize && open);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog || !isFrontModal(dialog)) return;
    if (busy) {
      dialog.focus({ preventScroll: true });
    } else if (dialog.ownerDocument.activeElement === dialog) {
      // A failed request re-enables the controls. Resume on the safe action
      // only if the pending dialog itself still holds focus.
      dialog.querySelector<HTMLElement>("[data-autofocus]:not(:disabled)")?.focus({ preventScroll: true });
    }
  }, [open, busy, ref]);

  const scope = useBuiScope(drawerSide ? `bui-drawer-backdrop is-${drawerSide} ${backdropLayer}` : `bui-backdrop ${backdropLayer}${blur ? "" : " bui-backdrop-flat"}`);
  const dismiss = useEffectEvent(onEscape ?? onClose);
  const locked = busy && !allowCloseWhileBusy;

  useEffect(() => {
    if (!open || topLayer) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isImeComposing(event)) return;
      const dialog = ref.current;
      if (!dialog || !isFrontModal(dialog)) return;
      if (Array.from(doc.querySelectorAll('[role="menu"]')).some((node) => !node.closest("[inert]"))) return;
      event.preventDefault();
      event.stopPropagation();
      if (escToExit && !locked) dismiss();
    };
    const doc = ref.current?.ownerDocument ?? document;
    const win = doc.defaultView;
    const windowKey = (event: globalThis.KeyboardEvent) => { if (!(event.target instanceof Node)) onKey(event); };
    doc.addEventListener("keydown", onKey);
    win?.addEventListener("keydown", windowKey, true);
    return () => {
      doc.removeEventListener("keydown", onKey);
      win?.removeEventListener("keydown", windowKey, true);
    };
  }, [open, locked, escToExit, ref, topLayer]);

  if (!presence.mounted && !(topLayer && keepMounted)) return null;
  const labelId = labelledBy ?? (!ariaLabel && title ? titleId : undefined);
  const content = (
    <>
      {(title !== undefined || closable) && (
        <BuiDialogHeader id={topLayer && title ? labelId : titleId} title={title} closeLabel={closeLabel} onClose={closable ? onClose : undefined} disabled={locked} />
      )}
      {toolbar && <div className="bui-dialog-toolbar" inert={busy || undefined}>{toolbar}</div>}
      {composed ? children : <BuiDialogBody busy={busy}>{children}</BuiDialogBody>}
      {footer !== undefined && footer !== null && <footer className="bui-dialog-footer">{footer}</footer>}
    </>
  );
  if (topLayer) return renderPortal(
    <dialog
      aria-labelledby={labelId}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      aria-busy={busy}
      role={role === "alertdialog" ? role : undefined}
      ref={attachNative}
      data-look="dialog"
      id={id}
      {...dataAttributes}
      {...nativeScope}
      data-state={presence.state}
      data-singleton={singleton}
      {...presence.exitProps}
      style={width ? { width } : undefined}
      onKeyDown={event => {
        if (isolateKeys || event.key === "Escape") event.stopPropagation();
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (isImeComposing(event.nativeEvent ?? event)) {
          imeEscapeAt.current = performance.now();
          return;
        }
        imeEscapeAt.current = -Infinity;
        // Search inputs otherwise consume Escape before the native cancel event.
        event.preventDefault();
        if (open && escToExit && !locked) (onEscape ?? onClose)();
      }}
      onCancel={event => {
        event.preventDefault();
        if (performance.now() - imeEscapeAt.current < 100) {
          imeEscapeAt.current = -Infinity;
          return;
        }
        if (open && escToExit && !locked) (onEscape ?? onClose)();
      }}
      onClick={event => {
        if (!open || locked || !maskClosable || event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) onClose();
      }}
    >
      <BuiPortalContext.Provider value={nativeHost}>{content}</BuiPortalContext.Provider>
    </dialog>, host,
  );
  return renderPortal(
    <div
      {...backdropProps}
      data-state={presence.state}
      data-dialog-layout={layout}
      style={layout === "directory" ? { ...glassPopupFrameStyle(), ...backdropProps?.style } : backdropProps?.style}
      data-settings-dialog={drawerSide ? undefined : ""}
      {...scope}
      {...presence.exitProps}
      onMouseDown={(e) => {
        backdropProps?.onMouseDown?.(e);
        if (!e.defaultPrevented && open && !locked && maskClosable && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        {...dataAttributes}
        data-look="dialog"
        id={id}
        ref={ref}
        tabIndex={-1}
        role={role}
        onKeyDown={event => {
          // IME cancellation belongs to the focused editor, not a parent drawer or app shortcut.
          const local = isolateKeys && event.key !== "Tab" && event.key !== "Escape";
          if (local || event.defaultPrevented || isImeComposing(event.nativeEvent)) event.stopPropagation();
        }}
        aria-modal="true"
        aria-busy={busy}
        aria-describedby={describedBy}
        aria-label={ariaLabel}
        aria-labelledby={labelId}
        className={`${drawerSide ? "bui-drawer" : "bui-modal"} ${className}`.trim()}
        style={width ? { width } : undefined}
      >
        {content}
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
  menuId,
  menuClassName = "",
  menuWidth,
  estimatedHeight = 200,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: ReactNode;
  block?: boolean;
  menuLabel?: string;
  menuId?: string;
  menuClassName?: string;
  menuWidth?: number;
  estimatedHeight?: number;
  align?: "left" | "right";
  placement?: "top" | "bottom";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const navigate = useMenuNavigation();
  const focusEdge = useRef<"first" | "last" | null>(null);
  const portalHost = usePortalHost();
  const host = ref.current?.closest<HTMLElement>("dialog[open]") ?? portalHost;
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(ref, presence.mounted, {
    popupRef,
    align,
    placement,
    matchWidth: block,
    minWidth: menuWidth ?? 132,
    estimatedHeight,
  });

  const scope = useBuiScope(`bui-menu-popup ${floating.side === "top" ? "bui-menu-popup-top" : ""} ${align === "right" ? "bui-menu-popup-right" : ""} ${menuClassName}`);
  const enabled = () => Array.from(popupRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled),button:not(:disabled)') ?? [])
    .filter(item => !item.closest('[inert], [hidden], [aria-disabled="true"]'));
  useLayoutEffect(() => {
    if (!open || !focusEdge.current) return;
    enabled().at(focusEdge.current === "first" ? 0 : -1)?.focus();
    focusEdge.current = null;
  }, [open]);
  usePopupDismiss(open, ref, popupRef, () => onOpenChange(false), (event) => {
    if (event.key === "Tab") {
      event.preventDefault();
      ref.current?.querySelector("button")?.focus({ preventScroll: true });
      onOpenChange(false);
      return;
    }
    if (!(event.target instanceof Element && event.target.closest("input, textarea, [contenteditable=true]"))) {
      navigate(event, enabled());
    }
  });

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex", maxWidth: "100%", width: block ? "100%" : undefined }}
      onClickCapture={event => {
        if (!open) focusEdge.current = event.detail === 0 ? "first" : null;
      }}
      onKeyDown={event => {
        if (open || event.defaultPrevented || event.nativeEvent.isComposing || event.target !== ref.current?.querySelector("button:not(:disabled)")) return;
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        event.stopPropagation();
        focusEdge.current = event.key === "ArrowDown" ? "first" : "last";
        onOpenChange(true);
      }}
    >
      {children}
      {presence.mounted &&
        renderPortal(
          <GlideMenu rowSelector="[role^=menuitem],button"
            ref={popupRef}
            id={menuId}
            role="menu"
            aria-label={menuLabel}
            data-state={presence.state}
            {...scope}
            {...presence.exitProps}
            style={menuWidth ? { ...floating.style, overflowY: "auto", ...(!block && { width: menuWidth }) } : floating.style}
          >
            {menu}
          </GlideMenu>,
          host,
        )}
    </div>
  );
}
