import { isReducedMotion } from "@/beautiful/provider";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";

/** Matches the `--animate-pop-out` exit duration in styles.css. */
export const MENU_MOTION_MS = 130;
/** Exit hold duration (ms) for desktop side panels and mobile drawers. */
export const SIDE_PANEL_EXIT_MS = 180;

export interface MenuMotion {
  shown: boolean;
  closing: boolean;
  className: string;
  exitProps: { inert?: boolean; "aria-hidden"?: boolean };
}

export function useMenuMotion(open: boolean, durationMs = MENU_MOTION_MS): MenuMotion {
  const [mounted, setMounted] = useState(open);

  useLayoutEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (isReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, durationMs]);

  // Read `open` itself, not only the trailing state, so the menu shows on the render its trigger flips and goes inert
  // on the render it closes.
  const closing = !open && mounted;
  return {
    shown: open || mounted,
    closing,
    className: closing ? "animate-pop-out pointer-events-none" : "animate-pop-in",
    exitProps: closing ? { inert: true, "aria-hidden": true } : {},
  };
}

export function useHeldMenuMotion<T>(value: T | null, durationMs = MENU_MOTION_MS): MenuMotion & { value: T | null } {
  const motion = useMenuMotion(value != null, durationMs);
  const held = useRef<T | null>(value);
  if (value != null) held.current = value;
  return { ...motion, value: value ?? held.current };
}

export function useDismissMotion(onDismiss: () => void, durationMs = MENU_MOTION_MS) {
  const [open, setOpen] = useState(true);
  const motion = useMenuMotion(open, durationMs);
  const finishDismiss = useEffectEvent(onDismiss);
  useEffect(() => {
    if (!motion.shown) finishDismiss();
  }, [motion.shown]);
  const dismiss = useCallback(() => setOpen(false), []);
  return { ...motion, open, dismiss };
}
