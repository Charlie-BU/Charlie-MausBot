import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import type { PreviewImage } from "./AttachmentPreview";

export function nextImageIndex(index: number, step: -1 | 1, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index + step));
}

export type PreviewKeyAction = "close" | "previous" | "next" | null;

export function previewKeyAction(key: string, count: number): PreviewKeyAction {
  if (key === "Escape") return "close";
  if (count > 1 && key === "ArrowLeft") return "previous";
  if (count > 1 && key === "ArrowRight") return "next";
  return null;
}

const transcriptImages = new WeakMap<Element, PreviewImage[]>();

export function registerPreviewThumbnail(element: HTMLElement | null, images: PreviewImage[]) {
  if (element) transcriptImages.set(element, images);
}

export function conversationImages(trigger: HTMLElement, localImages: PreviewImage[]): PreviewImage[] {
  const transcript = trigger.closest('[role="log"]');
  if (!transcript) return localImages;
  const groups = new Set<PreviewImage[]>();
  const images = new Map<string, PreviewImage>();
  for (const thumbnail of transcript.querySelectorAll("[data-preview-thumbnail]")) {
    if (thumbnail.closest('[role="log"]') !== transcript) continue;
    const group = transcriptImages.get(thumbnail);
    if (!group || groups.has(group)) continue;
    groups.add(group);
    for (const image of group) {
      if (!images.has(image.src)) images.set(image.src, image);
    }
  }
  return [...images.values()];
}

export function findPreviewThumbnailRect(src: string): DOMRect | null {
  if (typeof document === "undefined" || !src) return null;
  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;
  const selector = `[data-preview-thumbnail][data-preview-src="${CSS.escape(src)}"]`;
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (vw > 0 && vh > 0 && (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw)) continue;
    return rect;
  }
  return null;
}

export function computeFlipTransform(from: DOMRect, to: DOMRect): { dx: number; dy: number; scale: number } | null {
  if (from.width <= 0 || from.height <= 0 || to.width <= 0 || to.height <= 0) return null;
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
  const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  const scale = Math.max(0.08, Math.min(1.5, Math.min(from.width / to.width, from.height / to.height)));
  return { dx, dy, scale };
}

type Point = { x: number; y: number };
type Zoom = Point & { scale: number };
const FIT: Zoom = { x: 0, y: 0, scale: 1 };
const TAP_DELAY_MS = 280;
const SWIPE_SLOP = 10;
const SWIPE_THRESHOLD = 48;
const PULL_DISMISS_DISTANCE = 96;
const PULL_FLICK_DISTANCE = 40;
const PULL_FLICK_SPEED = 0.45;

function swipeAxis(dx: number, dy: number) {
  if (Math.hypot(dx, dy) <= SWIPE_SLOP) return null;
  return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}

type SafariPinchEvent = globalThis.MouseEvent & { scale: number };

function pinchBetween([first, second]: Point[]) {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(second.x - first.x, second.y - first.y),
  };
}

function boundedZoom(view: HTMLDivElement, zoom: Zoom): Zoom {
  const image = view.querySelector<HTMLImageElement>("[data-preview-active-image]");
  const limitX = Math.max(0, ((image?.offsetWidth || view.clientWidth) * zoom.scale - view.clientWidth) / 2);
  const limitY = Math.max(0, ((image?.offsetHeight || view.clientHeight) * zoom.scale - view.clientHeight) / 2);
  return {
    scale: zoom.scale,
    x: Math.max(-limitX, Math.min(limitX, zoom.x)),
    y: Math.max(-limitY, Math.min(limitY, zoom.y)),
  };
}

function zoomAt(view: HTMLDivElement, base: Zoom, from: Point, to: Point, scale: number): Zoom {
  const bounds = view.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  return boundedZoom(view, {
    scale,
    x: to.x - centerX - (from.x - centerX - base.x) * scale / base.scale,
    y: to.y - centerY - (from.y - centerY - base.y) * scale / base.scale,
  });
}

export function usePreviewGestures(
  dialogRef: RefObject<HTMLDivElement | null>,
  index: number,
  count: number,
  navigate: (step: -1 | 1) => void,
  dismiss: () => void,
  cancelPress: () => void,
) {
  const points = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const sample = useRef<{ y: number; at: number; vy: number }>({ y: 0, at: 0, vy: 0 });
  const mode = useRef<"horizontal" | "vertical" | "pan" | "pinch" | null>(null);
  const origin = useRef(FIT);
  const pinch = useRef<ReturnType<typeof pinchBetween> | null>(null);
  const ignoreClick = useRef(false);
  const tap = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomRef = useRef(FIT);
  const [zoom, setZoom] = useState(FIT);
  const [animateZoom, setAnimateZoom] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const setDrag = useCallback((offset: Point | null) => {
    const track = trackRef.current;
    const dialog = dialogRef.current;
    if (!track) return;
    track.toggleAttribute("data-preview-dragging", offset !== null);
    if (offset) {
      track.style.setProperty("--preview-drag-x", `${offset.x}px`);
      track.style.setProperty("--preview-drag-y", `${offset.y}px`);
      if (offset.y > 0) {
        const pull = Math.min(1, offset.y / 420);
        track.style.setProperty("--preview-drag-scale", String(Math.max(0.82, 1 - pull * 0.18)));
        dialog?.style.setProperty("--preview-backdrop-opacity", String(Math.max(0.2, 1 - Math.min(1, offset.y / 360) * 0.72)));
      } else {
        track.style.removeProperty("--preview-drag-scale");
        dialog?.style.removeProperty("--preview-backdrop-opacity");
      }
    } else {
      track.style.removeProperty("--preview-drag-x");
      track.style.removeProperty("--preview-drag-y");
      track.style.removeProperty("--preview-drag-scale");
      dialog?.style.removeProperty("--preview-backdrop-opacity");
    }
  }, [dialogRef]);
  const moveHorizontal = useCallback((dx: number) => {
    const atEdge = dx > 0 ? index === 0 : index === count - 1;
    setDrag({ x: atEdge ? dx * 0.2 : dx, y: 0 });
  }, [count, index, setDrag]);
  const endHorizontal = useCallback((dx: number, cancelled: boolean) => {
    setDrag(null);
    if (!cancelled && Math.abs(dx) >= SWIPE_THRESHOLD) navigate(dx < 0 ? 1 : -1);
  }, [navigate, setDrag]);
  const updateZoom = useCallback((next: Zoom, animate = false) => {
    zoomRef.current = next;
    setZoom(next);
    setAnimateZoom(animate);
  }, []);
  const clearTap = useCallback(() => {
    if (tap.current !== null) clearTimeout(tap.current);
    tap.current = null;
  }, []);

  useEffect(() => clearTap, [clearTap]);
  useEffect(() => { clearTap(); updateZoom(FIT); }, [index, clearTap, updateZoom]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const view = dialog;
    let safariPinch: { zoom: Zoom; point: Point } | null = null;

    function zoomWith(base: Zoom, point: Point, factor: number) {
      const scale = Math.max(1, Math.min(4, base.scale * factor));
      updateZoom(scale === 1 ? FIT : zoomAt(view, base, point, point, scale));
    }

    function wheel(event: WheelEvent) {
      if (event.target instanceof Element && event.target.closest("[role=group], [role=menu]")) return;
      const { deltaMode, ctrlKey, clientX, clientY } = event;
      const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? view.clientHeight : 1;
      const x = event.deltaX * unit, y = event.deltaY * unit;
      if (ctrlKey) {
        event.preventDefault();
        clearTap();
        if (!safariPinch && points.current.size === 0) {
          zoomWith(zoomRef.current, { x: clientX, y: clientY }, Math.exp(-y / 100));
        }
        return;
      }
      const current = zoomRef.current;
      if (current.scale > 1) {
        event.preventDefault();
        updateZoom(boundedZoom(view, { ...current, x: current.x - x, y: current.y - y }));
        return;
      }

    }

    function gesture(event: Event) {
      event.preventDefault();
      if (event.type === "gestureend") { safariPinch = null; return; }
      if (points.current.size > 0) return;
      const { clientX: x, clientY: y, scale } = event as SafariPinchEvent;
      if (event.type === "gesturestart") {
        clearTap();
        safariPinch = { zoom: zoomRef.current, point: { x, y } };
      } else if (safariPinch) {
        zoomWith(safariPinch.zoom, safariPinch.point, scale);
      }
    }

    view.addEventListener("wheel", wheel, { passive: false });
    const gestures = ["gesturestart", "gesturechange", "gestureend"];
    for (const name of gestures) view.addEventListener(name, gesture, { passive: false });
    return () => {
      view.removeEventListener("wheel", wheel);
      for (const name of gestures) view.removeEventListener(name, gesture);
    };
  }, [dialogRef, clearTap, updateZoom]);

  const finish = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!points.current.delete(event.pointerId) || points.current.size > 0) return;
    const initial = start.current;
    const gesture = mode.current;
    start.current = null;
    mode.current = null;
    pinch.current = null;
    cancelPress();
    if (!cancelled && initial && gesture === "vertical") {
      const dy = event.clientY - initial.y;
      const flick = dy >= PULL_FLICK_DISTANCE && event.timeStamp - sample.current.at <= 100 && sample.current.vy >= PULL_FLICK_SPEED;
      if (dy >= PULL_DISMISS_DISTANCE || flick) {
        dismiss();
        return;
      }
    }
    if (initial && gesture === "horizontal") endHorizontal(event.clientX - initial.x, cancelled);
    else setDrag(null);
  };

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button, a, [role=group], [role=menu]"))) return;
      const point = { x: event.clientX, y: event.clientY };
      points.current.set(event.pointerId, point);
      if (points.current.size === 1) {
        ignoreClick.current = false;
        start.current = point;
        sample.current = { y: point.y, at: event.timeStamp, vy: 0 };
        origin.current = zoomRef.current;
      } else if (points.current.size === 2) {
        ignoreClick.current = true;
        clearTap();
        cancelPress();
        setDrag(null);
        mode.current = "pinch";
        pinch.current = pinchBetween([...points.current.values()]);
        origin.current = zoomRef.current;
        for (const id of points.current.keys()) event.currentTarget.setPointerCapture(id);
      }
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (!points.current.has(event.pointerId)) return;
      const point = { x: event.clientX, y: event.clientY };
      points.current.set(event.pointerId, point);
      const initial = start.current;
      if (!initial) return;
      if (mode.current === "pinch") {
        if (points.current.size === 2 && pinch.current) {
          const next = pinchBetween([...points.current.values()]);
          const scale = Math.min(4, Math.max(1, origin.current.scale * next.distance / Math.max(1, pinch.current.distance)));
          updateZoom(zoomAt(event.currentTarget, origin.current, pinch.current, next, scale));
        }
        return;
      }
      const dx = point.x - initial.x;
      const dy = point.y - initial.y;
      if (!mode.current) {
        const axis = swipeAxis(dx, dy);
        if (!axis) return;
        mode.current = origin.current.scale > 1 ? "pan" : axis;
        ignoreClick.current = true;
        clearTap();
        cancelPress();
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      if (mode.current === "pan") {
        updateZoom(boundedZoom(event.currentTarget, { scale: origin.current.scale, x: origin.current.x + dx, y: origin.current.y + dy }));
      } else if (mode.current === "horizontal") {
        moveHorizontal(dx);
      } else {
        if (point.y !== sample.current.y && event.timeStamp > sample.current.at) {
          sample.current = {
            y: point.y,
            at: event.timeStamp,
            vy: (point.y - sample.current.y) / (event.timeStamp - sample.current.at),
          };
        }
        setDrag({ x: 0, y: Math.max(0, dy) });
      }
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => finish(event),
    onPointerCancel: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
    onPointerLeave(event: PointerEvent<HTMLDivElement>) {
      if (!mode.current) finish(event, true);
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (event.target === event.currentTarget) finish(event, true);
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (!ignoreClick.current || event.detail === 0) return;
      ignoreClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };

  function tapSurface(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("button, a, [role=group], [role=menu]")) return;
    if (event.detail === 0) { clearTap(); dismiss(); return; }
    if (tap.current !== null) {
      clearTap();
      const point = { x: event.clientX, y: event.clientY };
      updateZoom(zoomRef.current.scale > 1 ? FIT : zoomAt(event.currentTarget, FIT, point, point, 2.5), true);
      return;
    }
    tap.current = setTimeout(() => { tap.current = null; dismiss(); }, TAP_DELAY_MS);
  }

  return { trackRef, zoom, animateZoom, handlers, tapSurface, clearTap };
}
