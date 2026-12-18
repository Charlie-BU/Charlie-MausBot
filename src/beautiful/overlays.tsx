import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { IconClose } from "./icons";
import { renderPortal, useFloatingPosition, usePortalHost, usePresence } from "./provider";

function useDialogFocus(open: boolean, mounted: boolean, returnFocusRef?: RefObject<HTMLElement | null>) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const previous = dialog.ownerDocument.activeElement;
    const auto = dialog.querySelector<HTMLElement>(
      "input:not([disabled]):not([type='hidden']), textarea:not([disabled]), button[data-autofocus]:not([disabled])",
    );
    if (auto) auto.focus();
    else if (!dialog.contains(previous)) dialog.focus();
    return () => {
      const target =
        previous instanceof HTMLElement &&
        previous.isConnected &&
        previous !== dialog.ownerDocument.body &&
        !dialog.contains(previous)
          ? previous
          : returnFocusRef?.current;
      target?.focus();
    };
  }, [open, mounted, returnFocusRef]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "Tab" ||
      !(event.target instanceof Element) ||
      event.target.closest('[role="dialog"], [role="alertdialog"]') !== event.currentTarget
    ) {
      return;
    }
    const dialog = event.currentTarget;
    const stops = Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]',
      ),
    ).filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.matches(":disabled") &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== "hidden",
    );
    const first = stops[0] ?? dialog;
    const last = stops.at(-1) ?? dialog;
    if (event.target === dialog || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  return { ref, onKeyDown };
}

export function BuiModal({
  open,
  title,
  ariaLabel,
  role = "dialog",
  onClose,
  footer,
  width,
  closable = true,
  closeLabel = "Close",
  escToExit = true,
  maskClosable = true,
  returnFocusRef,
  className = "",
  children,
}: {
  open: boolean;
  title?: ReactNode;
  ariaLabel?: string;
  role?: "dialog" | "alertdialog";
  onClose: () => void;
  footer?: ReactNode;
  width?: string | number;
  closable?: boolean;
  closeLabel?: string;
  escToExit?: boolean;
  maskClosable?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
  className?: string;
  children: ReactNode;
}) {
  const host = usePortalHost();
  const titleId = useId();
  const presence = usePresence(open, 180);
  const focus = useDialogFocus(open, presence.mounted, returnFocusRef);

  useEffect(() => {
    if (!open || !escToExit) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, escToExit, onClose]);

  if (!presence.mounted) return null;
  return renderPortal(
    <div
      data-state={presence.state}
      data-settings-dialog=""
      className="bui bui-backdrop"
      onMouseDown={(e) => {
        if (maskClosable && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        {...focus}
        tabIndex={-1}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && title ? titleId : undefined}
        className={`bui-modal ${className}`.trim()}
        style={width ? { width } : undefined}
      >
        {(title !== undefined || closable) && (
          <div className="bui-dialog-header" data-dialog-title="">
            <h3 id={titleId} className="bui-dialog-title">
              {title}
            </h3>
            {closable && (
              <button type="button" className="bui-dialog-close" aria-label={closeLabel} onClick={onClose}>
                <IconClose size={16} />
              </button>
            )}
          </div>
        )}
        <div className="bui-dialog-body bui-scroll">{children}</div>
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
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  menu: ReactNode;
  align?: "left" | "right";
  placement?: "top" | "bottom";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const host = usePortalHost();
  const presence = usePresence(open, 150);
  const floating = useFloatingPosition(ref, presence.mounted, {
    align,
    placement,
    minWidth: 132,
    estimatedHeight: 200,
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !popupRef.current?.contains(target)) onOpenChange(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-flex" }}>
      {children}
      {presence.mounted &&
        renderPortal(
          <div
            ref={popupRef}
            role="menu"
            data-state={presence.state}
            className={`bui bui-menu-popup ${floating.side === "top" ? "bui-menu-popup-top" : ""} ${align === "right" ? "bui-menu-popup-right" : ""}`}
            style={floating.style}
          >
            {menu}
          </div>,
          host,
        )}
    </div>
  );
}
