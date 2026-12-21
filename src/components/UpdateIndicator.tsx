import { BuiButton, BuiIconButton, useBuiScope } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { useEffect, useRef, useState } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { ArrowDown, ArrowDownToLine, Loader2, PackageOpen, RefreshCw, X } from "lucide-react";

import { updaterMessage, useUpdaterState, type UpdaterState } from "@/lib/updater";
import { releaseHighlights } from "@/lib/release-highlights";
import { RELEASES_URL, desktopAppVersion, openExternalLink } from "@/lib/app-links";
import { productName } from "../lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities, windowFramed } from "./DesktopCapabilities";

export function updateIndicatorShown(state: UpdaterState | null): boolean {
  return Boolean(state && ["available", "downloading", "preparing", "downloaded", "installing"].includes(state.status));
}

export function updateIndicatorLabel(state: UpdaterState): string {
  const app = productName();
  const version = state.version ?? "";
  if (state.status === "available") {
    return t("update.button.available", { app, version }).replace("  ", " ").trim();
  }
  if (state.status === "downloaded" || state.status === "installing") {
    return t("update.button.ready", { app, version }).replace("  ", " ").trim();
  }
  if (state.status === "preparing") return t("update.button.preparing");
  return state.percent == null
    ? t("update.button.downloadingStart")
    : t("update.button.downloading", { percent: Math.round(state.percent) });
}

/** `bar`: in the window frame's top bar, a download arrow in that bar's button look (the class given). In a framed
 * window that arrow is the only one, so the sidebar's round buttons draw nothing. */
export function UpdateIndicator({ className, bar }: { className?: string; bar?: string }) {
  const state = useUpdaterState();
  const framed = windowFramed(useDesktopCapabilities().capabilities);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const settled = !state || state.status === "idle" || state.status === "checking" || state.status === "handed-off";
  useEffect(() => {
    if (settled) setOpen(false);
  }, [settled]);
  if (framed && bar === undefined) return null;
  if (!state || !updateIndicatorShown(state)) {
    return <OverlayPresence>{open && !settled ? <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} /> : null}</OverlayPresence>;
  }
  const label = updateIndicatorLabel(state);
  const activeTransfer = state.status === "downloading" || state.status === "preparing";
  if (bar !== undefined) return (
    <>
      <BuiButton
        ref={buttonRef}
        variant="ghost"
        size="xs"
        data-update-indicator={state.status}
        aria-label={label}
        aria-haspopup="dialog"
        title={label}
        onClick={() => setOpen(true)}
        className={cn(bar, "text-bui-brand hover:text-bui-brand", className)}
      >
        <ArrowDownToLine size={15} strokeWidth={2} aria-hidden className={cn(activeTransfer && "animate-pulse motion-reduce:animate-none")} />
      </BuiButton>
      <OverlayPresence>{open && <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} />}</OverlayPresence>
    </>
  );
  return (
    <div
      className={cn("flex size-[46px] shrink-0 items-center justify-center", className)}
    >
      <BuiButton
        ref={buttonRef}
        variant="primary"
        size="xs"
        data-update-indicator={state.status}
        aria-label={label}
        aria-haspopup="dialog"
        title={label}
        onClick={() => setOpen(true)}
        className="relative flex size-7 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-full bg-bui-ink p-0 text-bui-contrast"
      >
        <ArrowDown size={15} strokeWidth={2.25} aria-hidden className={cn(activeTransfer && "animate-pulse")} />
      </BuiButton>
      <OverlayPresence>{open && <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} />}</OverlayPresence>
    </div>
  );
}

export function UpdateCard({
  state,
  onClose,
  returnFocusRef,
}: {
  state: UpdaterState;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const status = state.status;
  const scope = useBuiScope("fixed inset-0 z-50 flex items-center justify-center bg-bui-scrim p-4");
  useEffect(() => setPending(false), [status]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (primaryRef.current && !primaryRef.current.disabled ? primaryRef.current : laterRef.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
      if (!controls.length) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const target = returnFocusRef?.current?.isConnected ? returnFocusRef.current : opener;
      target?.focus();
    };
  }, [returnFocusRef]);

  const updater = window.ogb?.updater;
  const handoff = state.installMode === "handoff";
  const dmg = state.installMode === "dmg";
  const highlights = releaseHighlights(state.releaseNotes);
  const available = status === "available";
  const downloading = status === "downloading" || status === "preparing";
  const canCancel = status === "downloading" && Boolean(updater?.cancel);
  const percent = status === "downloading" && state.percent != null ? Math.max(0, Math.min(100, Math.round(state.percent))) : null;
  const installing = status === "installing" || pending;
  const failed = status === "error";
  const notesUrl = state.releaseUrl || RELEASES_URL;

  const action = () => {
    if (!updater) return;
    if (available) {
      setPending(true);
      void updater.download?.();
    } else if (status === "downloaded") {
      setPending(true);
      void updater.install();
    } else if (failed && state.retryable !== false) {
      setPending(true);
      void updater.check();
    }
  };

  const primaryLabel = installing
    ? dmg ? t("settings.updates.openingInstaller") : handoff ? t("settings.updates.opening") : t("settings.updates.restartingShort")
    : status === "preparing"
      ? t("settings.updates.preparingShort")
      : downloading
        ? percent == null ? t("update.card.downloadingStart") : t("update.card.downloading", { percent })
        : available
          ? t("settings.updates.download")
          : failed
            ? t("update.card.tryAgain")
            : dmg ? t("settings.updates.openInstaller") : handoff ? t("settings.updates.install") : t("update.card.restart");
  const primaryIcon = installing || (downloading && percent == null) || status === "preparing"
    ? <Loader2 size={14} className="animate-spin" aria-hidden />
    : downloading || available
      ? <ArrowDown size={14} aria-hidden />
      : dmg || handoff ? <PackageOpen size={14} aria-hidden /> : <RefreshCw size={14} aria-hidden />;

  const note = failed
    ? updaterMessage(state)?.split("\n")[0]?.slice(0, 160) || t("update.card.failed")
    : available
      ? t("update.card.availableNote")
      : downloading
        ? t("update.card.downloadingNote")
        : dmg
          ? t("update.card.dmgNote", { app: productName() })
          : handoff
            ? t("update.card.handoffNote")
            : status === "downloaded" && state.installsByItself
              ? t("update.card.idleNote", { app: productName() })
              : t("update.card.restartNote", { app: productName() });

  return createPortal(
    <div
      {...scope}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-card-title"
        aria-describedby="update-card-note"
        data-update-card
        className="animate-pop-in relative w-full max-w-[420px] rounded-bui-window bg-bui-surface p-6 shadow-bui-overlay"
      >
        <BuiIconButton
          size="sm"
          onClick={onClose}
          label={t("update.card.close")}
          icon={<X size={16} aria-hidden />}
          className="absolute end-3 top-3"
        />
        <div className="flex items-center gap-3 pe-8">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-bui-control bg-bui-inset text-bui-ink shadow-bui-hairline">
            <ArrowDown size={18} strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="update-card-title" className="text-[16px] font-semibold leading-6 text-bui-ink">
              {t("update.card.title")}
            </h2>
            <p className="text-[13px] leading-5 text-bui-muted tabular-nums">
              {[state.version ? `${productName()} ${state.version}` : productName(), t("update.card.current", { version: desktopAppVersion() })].join(" · ")}
            </p>
          </div>
        </div>

        {highlights.length > 0 && (
          <div className="mt-5">
            <h3 className="text-[12px] font-medium text-bui-faint">{t("update.card.whatsNew")}</h3>
            <ul className="mt-2 space-y-2">
              {highlights.map((line) => (
                <li key={line} className="flex gap-2.5 text-[13.5px] leading-5 text-bui-ink">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-bui-ink" />
                  <span className="min-w-0">{line}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <BuiButton
          variant="link"
          onClick={() => void openExternalLink(notesUrl)}
          className={cn(highlights.length > 0 ? "mt-3" : "mt-5", "block text-[13px] font-medium leading-5")}
        >
          {t("update.card.allNotes")}
        </BuiButton>

        {percent != null && (
          <div
            className="mt-5 h-1.5 overflow-hidden rounded-full bg-bui-inset shadow-bui-hairline"
            role="progressbar"
            aria-label={t("update.card.progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-bui-ink transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
        )}

        <p id="update-card-note" className="mt-4 text-[13px] leading-5 text-bui-muted">{note}</p>

        <div className="mt-5 flex items-center justify-end gap-2">
          {canCancel ? (
            <BuiButton
              ref={laterRef}
              variant="ghost"
              size="sm"
              onClick={() => void updater?.cancel?.()}
            >
              {t("settings.updates.cancel")}
            </BuiButton>
          ) : (
            <BuiButton
              ref={laterRef}
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={status === "installing"}
            >
              {t("update.card.later")}
            </BuiButton>
          )}
          <BuiButton
            ref={primaryRef}
            variant="primary"
            size="sm"
            onClick={action}
            disabled={!updater || installing || downloading || (failed && state.retryable === false)}
            icon={primaryIcon}
          >
            <span className="truncate">{primaryLabel}</span>
          </BuiButton>
        </div>
      </div>
    </div>,
    document.body,
  );
}
