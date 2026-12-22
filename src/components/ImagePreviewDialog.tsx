import { BuiButton, BuiContextMenu, useBuiScope } from "@/beautiful";
import { CachedChatImage } from "./CachedChatImage";
import { useCallback, useEffect, useRef, useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { Download, ImageOff, LoaderCircle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { canonicalDownloadFilename } from "@/lib/download-filename";
import { t } from "@/lib/i18n";
import { canCopyImage, copyImage } from "@/lib/copy-image";
import { useCopyFeedback } from "@/lib/copy-text";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { imeComposing } from "@/lib/send-key";
import type { PreviewImage } from "./AttachmentPreview";
import { previewKeyAction, usePreviewGestures, nextImageIndex } from "./AttachmentPreviewNavigation";
import { CopyImageButton } from "./CopyImageButton";
import { useDismissMotion } from "./MenuMotion";

export function AttachmentPreviewDialog({
  image,
  images,
  initialIndex = 0,
  onClose,
}: {
  image: PreviewImage;
  images?: PreviewImage[];
  initialIndex?: number;
  onClose: () => void;
}) {
  const scope = useBuiScope("fixed inset-0 z-[70] flex touch-none items-center justify-center overflow-hidden overscroll-none bg-bui-media outline-none");
  const items = images?.length ? images : [image];
  const [index, setIndex] = useState(() => Math.min(Math.max(initialIndex, 0), items.length - 1));
  const current = items[index] ?? image;
  const mac = isMacPlatform();
  const copySupported = canCopyImage();
  const { state: copyState, copy } = useCopyFeedback(current.src, copyImage);
  const downloadHref = current.downloadUrl ?? current.src;
  const downloadName = current.downloadName ?? canonicalDownloadFilename({ fallback: current.name, source: current.src });
  const downloadRef = useRef<HTMLAnchorElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const motion = useDismissMotion(onClose);
  const [loadedSources, setLoadedSources] = useState<Set<string>>(() => new Set());
  const [failedSources, setFailedSources] = useState<Set<string>>(() => new Set());
  const [attempt, setAttempt] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const suppressTap = useRef(false);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const cancelPress = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);

  useEffect(() => cancelPress, [cancelPress]);

  const navigate = useCallback((step: -1 | 1) => {
    cancelPress();
    if (menuRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
    setMenu(null);
    setIndex((value) => nextImageIndex(value, step, items.length));
  }, [items.length, cancelPress]);
  const { trackRef, zoom, animateZoom, handlers, tapSurface, clearTap } = usePreviewGestures(dialogRef, index, items.length, navigate, motion.dismiss, cancelPress);

  useEffect(() => {
    if (!motion.open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || imeComposing(event)) return;
      if (event.key === "Escape" && menuRef.current && !menuRef.current.hasAttribute("inert")) {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
        dialogRef.current?.focus();
        return;
      }
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        setMenu({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
        return;
      }
      const action = previewKeyAction(event.key, items.length);
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        if (action === "close") motion.dismiss();
        else navigate(action === "previous" ? -1 : 1);
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      )].filter(element => !element.closest("[inert]"));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === dialog || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [items.length, navigate, motion.open, motion.dismiss]);

  useEffect(() => {
    if (!motion.open) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || imeComposing(event) || event.altKey || event.shiftKey ||
        (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "c" && key !== "s") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (key === "c") {
        if (copySupported) copy();
      } else {
        const link = downloadRef.current ?? Object.assign(document.createElement("a"), {
          href: downloadHref, download: downloadName, target: "_blank", rel: "noreferrer",
        });
        link.click();
      }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [motion.open, mac, copySupported, copy, downloadHref, downloadName]);

  if (!motion.shown) return null;

  const loaded = loadedSources.has(current.src);
  const failed = failedSources.has(current.src);
  const retry = () => {
    setFailedSources((sources) => {
      const next = new Set(sources);
      next.delete(current.src);
      return next;
    });
    setLoadedSources((sources) => {
      const next = new Set(sources);
      next.delete(current.src);
      return next;
    });
    setAttempt((value) => value + 1);
  };

  return createPortal(
    <div
      ref={dialogRef}
      {...motion.exitProps}
      data-overlay-fade={motion.open ? "in" : "out"}
      role="dialog"
      aria-modal="true"
      aria-label={t("attach.previewAria", { name: current.name })}
      tabIndex={-1}
      {...scope}
      {...handlers}
      onPointerDown={event => {
        if (!menu) suppressTap.current = false;
        handlers.onPointerDown(event);
      }}
      onClick={event => {
        if (suppressTap.current) {
          suppressTap.current = false;
          return;
        }
        if (menu && !menuRef.current?.contains(event.target as Node)) {
          if (menuRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
          setMenu(null);
        } else if (!menu) {
          tapSurface(event);
        }
      }}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        cancelPress();
        clearTap();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {items.length > 1 && (
        <span className="sr-only" role="status" aria-atomic="true">
          {t("attach.position", { index: index + 1, count: items.length })} · <bdi>{current.name}</bdi>
        </span>
      )}
      <div ref={trackRef} data-preview-track="" className="pointer-events-none absolute inset-0"
        style={{ transform: `translateX(calc(${-100 * index}% + var(--preview-drag-x, 0px))) translateY(var(--preview-drag-y, 0px))` }}>
        {items.slice(Math.max(0, index - 1), index + 2).map((item, offset) => {
          const position = Math.max(0, index - 1) + offset;
          const active = position === index;
          return (
            <div key={position} inert={!active} aria-hidden={!active} className="absolute inset-y-0 flex w-full items-center justify-center"
              style={{ left: `${position * 100}%` }}>
              {active && !loaded && !failed && (
                <div className="absolute inset-0 flex animate-pulse items-center justify-center bg-bui-surface/[0.055]" role="status">
                  <span className="flex items-center gap-2 text-[13px] text-bui-paper/55">
                    <LoaderCircle size={17} className="animate-spin" /> {t("attach.imageLoading")}
                  </span>
                </div>
              )}
              {active && failed ? (
                <div className="pointer-events-auto flex flex-col items-center gap-3 text-bui-paper/60" role="alert">
                  <ImageOff size={34} />
                  <span className="text-[13px]">{t("attach.imageFailed")}</span>
                  <BuiButton variant="ghost"
                    onClick={retry}
                    className="h-auto p-0 whitespace-normal flex items-center gap-1.5 rounded-bui-control border border-bui-paper/15 bg-bui-paper/10 px-3 py-1.5 text-[12px] text-bui-paper hover:bg-bui-paper/15"
                  >
                    <RotateCcw size={13} /> {t("chat.retry")}
                  </BuiButton>
                </div>
              ) : (
                <CachedChatImage
                  key={attempt}
                  src={item.src}
                  version={item.version}
                  alt={active ? item.name : ""}
                  draggable={false}
                  decoding="async"
                  data-preview-active-image={active ? "" : undefined}
                  style={active ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` } : undefined}
                  onPointerDown={event => {
                    if (event.pointerType !== "touch") return;
                    cancelPress();
                    if (!event.isPrimary) return;
                    const { clientX: x, clientY: y } = event;
                    press.current = { x, y, timer: setTimeout(() => setMenu({ x, y }), 500) };
                  }}
                  onPointerMove={event => {
                    const start = press.current;
                    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancelPress();
                  }}
                  onPointerUp={cancelPress}
                  onPointerCancel={cancelPress}
                  onLoad={() => setLoadedSources((sources) => sources.has(item.src) ? sources : new Set(sources).add(item.src))}
                  onError={() => setFailedSources((sources) => sources.has(item.src) ? sources : new Set(sources).add(item.src))}
                  className={cn(
                    "pointer-events-auto block max-h-full max-w-full select-none object-contain [-webkit-touch-callout:none]",
                    active && !loaded && "opacity-0",
                    active && animateZoom && "preview-zoom-transition",
                  )}
                />
              )}
            </div>
          );
        })}
      </div>
      <BuiContextMenu
        anchor={menu}
        onClose={(reason) => {
          if (reason === "outside") suppressTap.current = true;
          setMenu(null);
        }}
        ariaLabel={current.name}
        width={216}
        returnFocusRef={dialogRef}
        menuRef={menuRef}
        closeOnScroll={false}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
      >
        <CopyImageButton name={current.name} state={copyState} copy={copy} supported={copySupported} mac={mac} />
        <a ref={downloadRef} href={downloadHref} download={downloadName}
          role="menuitem"
          data-glide-row=""
          target="_blank" rel="noreferrer"
          aria-keyshortcuts={mac ? "Meta+S" : "Control+S"}
          aria-label={t("attach.downloadAria", { name: current.name })}
          className="bui-menu-item">
          <Download size={15} className="shrink-0 text-bui-muted" />
          <span className="min-w-0 flex-1 truncate">{t("attach.download")}</span>
          <kbd aria-hidden="true" className="bui-kbd ms-auto">{mac ? "⌘S" : "Ctrl+S"}</kbd>
        </a>
      </BuiContextMenu>
    </div>,
    document.body,
  );
}
