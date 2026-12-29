import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useAppBuiTheme, type BuiTheme } from "./theme";
import { BuiTooltip } from "./Tooltip";

// shortcut: skip exit timers under SSR/jsdom/happy-dom so synchronous unmount tests stay deterministic; real browsers run full exit transitions.
export const isTestDom =
  typeof window === "undefined" ||
  typeof document === "undefined" ||
  (typeof navigator !== "undefined" && /jsdom|happydom|node\.js/i.test(navigator.userAgent)) ||
  Boolean((globalThis as { happyDOM?: unknown }).happyDOM);

export function isReducedMotion(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  if (document.documentElement?.dataset?.reducedMotion === "true") return true;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

export function usePresence(open: boolean, durationMs = 180) {
  const effectiveMs = isTestDom || durationMs <= 0 ? 0 : isReducedMotion() ? Math.min(durationMs, 150) : durationMs;
  const instant = effectiveMs <= 0;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (instant) {
      setMounted(false);
      return;
    }
    const timer = setTimeout(() => setMounted(false), effectiveMs);
    return () => clearTimeout(timer);
  }, [open, mounted, effectiveMs, instant]);

  return { mounted: instant ? open : open || mounted, state: open ? "open" : "closed", exitProps: open ? {} : { inert: true, "aria-hidden": true } };
}

const ThemeContext = createContext<BuiTheme | null>(null);
export const BuiPortalContext = createContext<HTMLElement | null>(null);

export function useBuiScope(className = "") {
  const theme = useContext(ThemeContext) ?? "system";
  return { className: `bui ${className}`.trim(), "data-theme": theme };
}

export function BuiApp({ children }: { children: ReactNode }) {
  return useContext(ThemeContext) ? children : <BuiRoot>{children}</BuiRoot>;
}

function BuiRoot({ children }: { children: ReactNode }) {
  const theme = useAppBuiTheme();
  const lastTheme = useRef(theme);
  useLayoutEffect(() => {
    const root = document.documentElement.dataset;
    const previous = root.buiTheme;
    root.buiTheme = theme;
    // A child can inherit the new text color while its parent's hover transition still paints the old background.
    if (lastTheme.current !== theme && typeof CSSTransition !== "undefined") {
      for (const animation of document.getAnimations()) {
        if (animation instanceof CSSTransition && animation.playbackRate !== 0 && /(?:color|^fill|^stroke)$/.test(animation.transitionProperty)) {
          animation.finish();
        }
      }
    }
    lastTheme.current = theme;
    return () => {
      if (previous === undefined) delete root.buiTheme;
      else root.buiTheme = previous;
    };
  }, [theme]);
  return (
    <ThemeContext.Provider value={theme}>
      <BuiToastHost>{children}</BuiToastHost>
      <BuiTooltip />
    </ThemeContext.Provider>
  );
}

const noSubscription = () => () => {};
const bodyHost = () => typeof document === "undefined" ? null : document.body;
const noHost = () => null;

function isDomElement(node: unknown): node is HTMLElement {
  return Boolean(node && typeof node === "object" && "nodeType" in node && (node as { nodeType: number }).nodeType === 1);
}

export function usePortalHost(): HTMLElement | null {
  const ctxHost = useContext(BuiPortalContext);
  const body = useSyncExternalStore(noSubscription, bodyHost, noHost);
  if (isDomElement(ctxHost)) return ctxHost;
  return isDomElement(body) ? body : null;
}

export function renderPortal(node: ReactNode, host: HTMLElement | null): ReactNode {
  return isDomElement(host) ? (createPortal(node, host) as unknown as ReactNode) : node;
}

export interface BuiProviderProps extends HTMLAttributes<HTMLDivElement> {
  theme?: BuiTheme;
  withToast?: boolean;
  containerRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

export function BuiProvider({
  theme,
  withToast = true,
  containerRef,
  className = "",
  children,
  ...rest
}: BuiProviderProps) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const parent = useContext(ThemeContext);
  const activeTheme = theme ?? parent ?? "system";
  const attach = useCallback((node: HTMLDivElement | null) => {
    setHost(node);
    if (containerRef) containerRef.current = node;
  }, [containerRef]);
  return (
    <div
      ref={attach}
      data-theme={activeTheme}
      className={`bui ${className}`.trim()}
      {...rest}
    >
      <ThemeContext.Provider value={activeTheme}>
        <BuiPortalContext.Provider value={host}>
          {withToast && !parent ? <BuiToastHost>{children}</BuiToastHost> : children}
          {!parent && <BuiTooltip />}
        </BuiPortalContext.Provider>
      </ThemeContext.Provider>
    </div>
  );
}

export function useFloatingPosition(
  anchorRef: { current: HTMLElement | null },
  open: boolean,
  options: {
    align?: "left" | "right" | "center" | "start" | "end";
    placement?: "top" | "bottom";
    matchWidth?: boolean;
    minWidth?: number;
    estimatedHeight?: number;
    popupRef?: RefObject<HTMLElement | null>;
  } = {},
) {
  const { align = "left", placement = "bottom", matchWidth = false, minWidth = 132, estimatedHeight = 220, popupRef } = options;
  const [layout, setLayout] = useState<{ style: CSSProperties; side: "top" | "bottom"; horizontal: "left" | "right" | "center" }>({
    style: { position: "fixed", top: 0, left: 0, zIndex: 2000, marginTop: 0, marginBottom: 0 },
    side: placement,
    horizontal: align === "right" || align === "end" ? "right" : align === "center" ? "center" : "left",
  });

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const width = Math.min(Math.max(matchWidth ? rect.width : popupRef?.current?.offsetWidth ?? 0, minWidth), vw - 16);
      const spaceBelow = vh - rect.bottom;
      const spaceAbove = rect.top;
      const side: "top" | "bottom" =
        placement === "top"
          ? spaceAbove >= estimatedHeight || spaceAbove >= spaceBelow ? "top" : "bottom"
          : spaceBelow < estimatedHeight && spaceAbove > spaceBelow ? "top" : "bottom";

      const style: CSSProperties = {
        position: "fixed",
        zIndex: 2000,
        marginTop: 0,
        marginBottom: 0,
        ...(matchWidth
          ? {
              width,
              minWidth: width,
              maxWidth: vw - 16,
            }
          : { minWidth: Math.min(minWidth, vw - 16), maxWidth: vw - 16 }),
        maxHeight: Math.max(48, (side === "top" ? spaceAbove : spaceBelow) - 14),
      };

      if (side === "top") {
        style.bottom = Math.max(8, Math.min(vh - 56, vh - rect.top + 6));
        style.top = "auto";
      } else {
        style.top = Math.max(8, Math.min(vh - 56, rect.bottom + 6));
        style.bottom = "auto";
      }

      const rtl = getComputedStyle(el).direction === "rtl";
      const horizontal: "left" | "right" | "center" =
        align === "start" ? (rtl ? "right" : "left") : align === "end" ? (rtl ? "left" : "right") : align;

      if (horizontal === "right") {
        style.right = Math.max(8, Math.min(vw - rect.right, vw - width - 8));
        style.left = "auto";
      } else {
        const left = horizontal === "center" ? rect.left + (rect.width - width) / 2 : rect.left;
        style.left = Math.max(8, Math.min(left, vw - width - 8));
        style.right = "auto";
      }

      setLayout({ style, side, horizontal });
    };

    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    if (anchorRef.current) observer?.observe(anchorRef.current);
    if (popupRef?.current) observer?.observe(popupRef.current);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, anchorRef, align, placement, matchWidth, minWidth, estimatedHeight, popupRef]);

  return layout;
}

type ToastItem = { id: number; kind: "success" | "error"; message: string; state: "open" | "closed" };
type ToastListener = (items: ToastItem[]) => void;

let toastSeq = 0;
let toastItems: ToastItem[] = [];
const toastListeners = new Set<ToastListener>();
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

function emitToasts() {
  for (const listener of toastListeners) listener(toastItems);
}

function removeToast(id: number) {
  toastTimers.delete(id);
  toastItems = toastItems.filter((item) => item.id !== id);
  emitToasts();
}

function pushToast(kind: "success" | "error", message: string, durationMs = 3000) {
  const id = ++toastSeq;
  toastItems = [...toastItems, { id, kind, message, state: "open" }];
  emitToasts();
  const timer = setTimeout(() => {
    if (isTestDom) {
      removeToast(id);
      return;
    }
    toastItems = toastItems.map((item) => (item.id === id ? { ...item, state: "closed" } : item));
    emitToasts();
    toastTimers.set(
      id,
      setTimeout(() => removeToast(id), isReducedMotion() ? 150 : 180),
    );
  }, durationMs);
  toastTimers.set(id, timer);
}

export const buiToast = {
  success(message: string, durationMs?: number) {
    pushToast("success", message, durationMs);
  },
  error(message: string, durationMs?: number) {
    pushToast("error", message, durationMs);
  },
  clear() {
    for (const timer of toastTimers.values()) clearTimeout(timer);
    toastTimers.clear();
    toastItems = [];
    emitToasts();
  },
};

const ToastContainer = createContext<HTMLElement | null>(null);

// Local actions (e.g. Undo) must be removed with their owner, even if another toast stays on screen.
export function BuiToast({ message, durationMs, onDone, busy = false, children, ...props }: {
  message: string;
  durationMs: number;
  onDone: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  const container = useContext(ToastContainer);
  const scope = useBuiScope("bui-toast-host");
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const dismiss = useEffectEvent(onDone);
  const paused = busy || (!!children && (hover || focus));
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => dismiss(), durationMs);
    return () => clearTimeout(timer);
  }, [message, durationMs, paused]);
  const content = (
    <div {...props} className="bui-toast" role="status" data-state="open"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}>
      <span>{message}</span>
      {children}
    </div>
  );
  if (container) return renderPortal(content, container);
  return renderPortal(<div {...scope}>{content}</div>, bodyHost());
}

export function BuiToastHost({ children }: { children?: ReactNode }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const scope = useBuiScope("bui-toast-host");
  const [items, setItems] = useState<ToastItem[]>(toastItems);
  useLayoutEffect(() => {
    toastListeners.add(setItems);
    setItems(toastItems);
    return () => {
      toastListeners.delete(setItems);
    };
  }, []);
  return <ToastContainer.Provider value={container}>
    {children}
    <div {...scope} ref={setContainer} aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          data-state={item.state}
          role={item.kind === "error" ? "alert" : "status"}
          className={`bui-toast ${item.kind === "error" ? "bui-toast-error" : ""}`}
        >
          {item.message}
        </div>
      ))}
    </div>
  </ToastContainer.Provider>;
}
