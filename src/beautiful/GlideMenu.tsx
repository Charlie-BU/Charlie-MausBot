import { useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps } from "react";

type Box = { top: number; height: number; left: number; width: number; glide: boolean };

export function GlideMenu({
  children,
  className = "",
  rowSelector = "[data-glide-row]",
  activeId,
  firstScroll = "nearest",
  onMouseMoveCapture,
  ref: outerRef,
  onMouseOver,
  onMouseLeave,
  onFocusCapture,
  onBlurCapture,
  ...props
}: ComponentProps<"div"> & { rowSelector?: string; activeId?: string; firstScroll?: "center" | "nearest" }) {
  const ref = useRef<HTMLDivElement>(null);
  useImperativeHandle(outerRef, () => ref.current!, []);
  const [row, setRow] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  const hovered = useRef<string | null>(null);
  const revealed = useRef(false);

  // A combobox keeps DOM focus on its trigger while arrows move the active option.
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container || !activeId) {
      revealed.current = false;
      hovered.current = null;
      return;
    }
    const item = container.ownerDocument.getElementById(activeId);
    if (!item || !container.contains(item)) {
      setRow(null);
      return;
    }
    setRow(item);
    // Only keyboard navigation should scroll a clipped option out from under the pointer.
    if (hovered.current !== activeId) item.scrollIntoView?.({ block: revealed.current ? "nearest" : firstScroll });
    hovered.current = null;
    revealed.current = true;
  }, [activeId, firstScroll]);

  const moveTo = (target: EventTarget | null) => {
    const container = ref.current;
    if (!(target instanceof Element) || !container) return;
    const item = target.closest<HTMLElement>(rowSelector);
    if (target.closest(".bui-glide") !== container || !item || !container.contains(item)
      || item.matches(":disabled, [aria-disabled=true]") || item.closest("[inert]")) {
      setRow(null);
      return;
    }
    setRow(item);
  };

  // The menu may itself scroll. Track both axes for tabs, indented rows and RTL scroll offsets.
  const measure = useCallback(() => {
    const container = ref.current;
    if (!container || !row) return;
    if (!container.contains(row) || row.matches(":disabled, [aria-disabled=true]") || row.closest("[inert]")) {
      setRow(null);
      setBox(null);
      return;
    }
    const outer = container.getBoundingClientRect();
    const inner = row.getBoundingClientRect();
    const top = inner.top - outer.top - container.clientTop + container.scrollTop;
    const left = inner.left - outer.left - container.clientLeft + container.scrollLeft;
    const { height, width } = inner;
    setBox(prev => prev && prev.top === top && prev.left === left && prev.height === height && prev.width === width
      ? prev : { top, left, height, width, glide: prev !== null });
  }, [row]);

  useLayoutEffect(measure, [measure, children]);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container || !row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row, measure]);

  return (
    <div
      {...props}
      ref={ref}
      onMouseMoveCapture={event => {
        onMouseMoveCapture?.(event);
        if (!activeId || !(event.target instanceof Element)) return;
        const option = event.target.closest<HTMLElement>(rowSelector);
        hovered.current = option && option.id !== activeId ? option.id : null;
      }}
      onMouseOver={event => { onMouseOver?.(event); if (!activeId) moveTo(event.target); }}
      onMouseLeave={event => { onMouseLeave?.(event); if (!activeId) setRow(null); }}
      onFocusCapture={event => { onFocusCapture?.(event); if (!activeId) moveTo(event.target); }}
      onBlurCapture={event => {
        onBlurCapture?.(event);
        if (!activeId && !ref.current?.contains(event.relatedTarget as Node | null)) setRow(null);
      }}
      className={`bui-glide ${className}`.trim()}
    >
      <span aria-hidden="true" className="bui-glide-highlight"
        onTransitionEnd={event => { if (!row && event.propertyName === "opacity") setBox(null); }}
        style={{
          transitionProperty: box?.glide ? undefined : "opacity",
          transform: box ? `translate3d(${box.left}px, ${box.top}px, 0)` : undefined,
          height: box?.height,
          width: box?.width,
          opacity: box && row ? 1 : 0,
        }} />
      {children}
    </div>
  );
}
