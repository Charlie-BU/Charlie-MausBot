import { BuiButton, IconLoader } from "@/beautiful";
import { useEffect, useState } from "react";
import { Maximize2, Monitor } from "lucide-react";

import { t } from "@/lib/i18n";

export function CloudScreenPreview({ src, name, error, starting, opening, disabled, refreshing = false, retry = 0, onOpen, onRetry }: {
  src: string | null;
  name: string;
  error: string | null;
  starting: boolean;
  opening: boolean;
  disabled: boolean;
  refreshing?: boolean;
  retry?: number;
  onOpen: () => void;
  onRetry: (discardFrame: boolean) => void;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => { setFailed(null); }, [retry]);
  const visible = Boolean(src && loaded === src && failed !== src);
  const problem = error ?? (src && failed === src ? t("computer.preview.imageFailed") : null);

  return (
    <div className="relative h-full w-full" aria-busy={!problem && (!visible || opening || refreshing)}>
      {src && (
        <BuiButton variant="ghost"
          onClick={onOpen}
          disabled={disabled || starting || opening || !visible}
          className="group absolute p-0 gap-0 rounded-none disabled:opacity-100 inset-0 flex h-full w-full items-center justify-center disabled:cursor-wait"
          aria-label={t("computer.openLiveDesktopAria", { name })}
          data-bui-hint={t("computer.openLiveDesktop")}
        >
          <img
            key={retry}
            src={src}
            alt={t("computer.screenOf", { name })}
            onLoad={() => { setLoaded(src); setFailed(null); }}
            onError={() => setFailed(src)}
            className={`h-full w-full object-contain transition group-hover:brightness-75 ${visible ? "" : "invisible"}`}
          />
          {visible && (
            <span className="absolute right-2 top-2 flex items-center gap-1 rounded-bui-chip bg-bui-media/75 px-2 py-1 text-[11px] font-medium text-bui-paper">
              {opening ? <IconLoader size={12} /> : <Maximize2 size={12} />}
              {opening ? t("computer.preview.connecting") : t("computer.open")}
            </span>
          )}
        </BuiButton>
      )}
      {!visible && !problem && (
        <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-[12px] text-bui-muted">
          <IconLoader size={18} />
          {starting ? t("computer.phase.starting") : t("computer.preview.connectingScreen")}
        </div>
      )}
      {visible && refreshing && !problem && (
        <div role="status" className="absolute bottom-2 left-2 flex items-center gap-1 rounded-bui-chip bg-bui-media/75 px-2 py-1 text-[11px] text-bui-paper">
          <IconLoader size={12} />
          {t("computer.preview.connectingScreen")}
        </div>
      )}
      {problem && (
        <div role="alert" className={`absolute inset-x-0 flex max-h-full flex-col overflow-y-auto items-center justify-center gap-2 bg-bui-surface/95 p-4 text-center text-[12px] text-bui-muted ${visible ? "bottom-0" : "inset-y-0"}`}>
          {!visible && <Monitor size={22} />}
          <span>{visible ? t("computer.preview.paused") : t("computer.preview.cantConnect")} {problem}</span>
          <BuiButton size="sm" onClick={() => onRetry(!visible)}>
            {t("computer.preview.retry")}
          </BuiButton>
        </div>
      )}
    </div>
  );
}
