import { BuiAlert, BuiButton, BuiModal, IconLoader } from "@/beautiful";
import { useCallback, useEffect, useRef, useState } from "react";
import { Hand, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCaptionChrome, useDesktopCapabilities } from "./DesktopCapabilities";

/**
 * Full screen under the bot's screen. Without control it only watches: the bot keeps working and the picture fills
 * the window, with Take control as its own button. With control held it goes on into the live desktop, as before.
 */
export function FullScreenButton({ held, frame, name, disabled, takeDisabled, error, onTakeControl }: {
  held: boolean;
  /** The latest watched frame of the bot's screen. */
  frame: string | null;
  name: string;
  disabled: boolean;
  /** The overlay's Take control is off for the same reasons as the panel's own Take control. */
  takeDisabled: boolean;
  /** Why the last control request failed, shown over the picture so a refused Take control keeps watching. */
  error: string | null;
  /** Take control; `true` opens the live desktop full screen. */
  onTakeControl: (expand: boolean) => void;
}) {
  const [watching, setWatching] = useState(false);
  const stopWatching = useCallback(() => setWatching(false), []);

  // Once control is held the live desktop takes over; handing it back returns to the panel, not to this view.
  useEffect(() => {
    if (held) setWatching(false);
  }, [held]);

  return (
    <>
      <BuiButton size="sm"
        onClick={() => (held ? onTakeControl(true) : setWatching(true))}
        disabled={disabled}
        className="flex-auto"
        data-bui-hint={t(held ? "computer.openLiveDesktop" : "computer.watchFullScreenTitle")}
      >
        <Maximize2 size={14} />
        {t("computer.fullScreen")}
      </BuiButton>
      <WatchFullScreen
        open={watching && !held}
        frame={frame} name={name} takeDisabled={takeDisabled} error={error}
        onClose={stopWatching} onTakeControl={() => onTakeControl(true)}
      />
    </>
  );
}

/** The watch-only view: Tab stays inside it, and focus goes back to Full screen when it closes. */
function WatchFullScreen({ open, frame, name, takeDisabled, error, onClose, onTakeControl }: {
  open: boolean;
  frame: string | null;
  name: string;
  takeDisabled: boolean;
  error: string | null;
  onClose: () => void;
  onTakeControl: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const { dragProps, noDragStyle } = useCaptionChrome();
  const macInset = useDesktopCapabilities().capabilities.windowChrome === "mac-inset";
  const takeRef = useRef<HTMLButtonElement>(null);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (!open) setTried(false);
  }, [open]);

  // A disabled button loses focus to the page, where Escape would no longer reach this view.
  useEffect(() => {
    const active = document.activeElement;
    if (open && takeDisabled && (active === takeRef.current || active === document.body)) dialogRef.current?.focus();
  }, [open, takeDisabled]);

  const label = t("computer.screenOf", { name });
  return (
    <BuiModal
      ref={dialogRef}
      open={open}
      layout="preview"
      composed
      closable={false}
      blur={false}
      ariaLabel={label}
      backdropLayer="z-[65]"
      dataAttributes={{ "data-watch-full-screen": "" }}
      className="bg-bui-page"
      onClose={onClose}
    >
      <header {...dragProps} className={cn("flex shrink-0 flex-wrap items-center gap-2 border-b border-bui-line bg-bui-surface px-3 py-2", macInset && "pl-[86px]")}>
        <span className="min-w-0 truncate text-[13px] font-medium text-bui-ink">{label}</span>
        <span className="pointer-events-none rounded-full bg-bui-inset px-2.5 py-1 text-[11px] font-medium text-bui-muted">
          {t("computer.watchingBotWorks")}
        </span>
        <BuiButton size="sm" data-autofocus="" style={noDragStyle} onClick={onClose} aria-label={t("desktopViewer.exitFullscreen")} className="ms-auto">
          <Minimize2 size={14} aria-hidden="true" />
          <span className="max-sm:hidden">{t("desktopViewer.exitFullscreen")}</span>
        </BuiButton>
        <BuiButton variant="primary" size="sm"
          ref={takeRef}
          style={noDragStyle}
          onClick={() => { setTried(true); onTakeControl(); }}
          disabled={takeDisabled}
          data-bui-hint={t("computer.takeControlTitle")}
        >
          <Hand size={14} aria-hidden="true" />
          {t("computer.takeControl")}
        </BuiButton>
      </header>
      {tried && error && (
        <BuiAlert type="error" className="shrink-0 rounded-none" content={error} />
      )}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-bui-inset">
        {frame ? (
          <img src={frame} alt={label} className="h-full w-full object-contain" />
        ) : (
          <span role="status" className="flex items-center gap-2 text-[12px] text-bui-muted">
            <IconLoader size={16} aria-hidden="true" />
            {t("computer.waitingFrame")}
          </span>
        )}
      </div>
    </BuiModal>
  );
}
