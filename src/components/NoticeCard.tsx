import { BuiAction, BuiButton, BuiIconButton } from "@/beautiful";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";

export function NoticeCard({ titleId, icon: Icon, title, onDismiss, dismissLabel = t("notice.dismiss"), notice, layer = "z-40", children }: {
  titleId: string; icon: ComponentType<{ size?: number; className?: string }>; title: string; onDismiss: () => void;
  dismissLabel?: string;
  notice?: string;
  layer?: string;
  children: ReactNode;
}) {
  return <aside aria-labelledby={titleId} data-notice={notice} onKeyDown={event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDismiss(); }
  }} className={`bui-flyout bui-scroll fixed bottom-4 left-[calc(var(--rail-beside,0px)_+_1rem)] ${layer} max-h-[calc(100dvh-32px)] w-[312px] max-w-[calc(100vw_-_var(--rail-beside,0px)_-_32px)] overflow-y-auto p-4`}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Icon size={16} className="mt-0.5 shrink-0 text-bui-muted" aria-hidden="true" />
        <h2 id={titleId} className="text-[14px] font-semibold">{title}</h2>
      </div>
      <BuiIconButton label={dismissLabel} onClick={onDismiss} size="xs" icon={<X size={15} />} />
    </div>
    {children}
    <p role="status" className="sr-only">{title}</p>
  </aside>;
}

export const PRIMARY_BUTTON = "bui-btn bui-btn-primary";

export function LinkButton({ url, label, onOpened, className = PRIMARY_BUTTON }: { url: string; label: string; onOpened?: () => void; className?: string }) {
  const [failed, setFailed] = useState(false);
  return <div>
    <BuiAction kind="custom" className={className} onClick={() => {
      setFailed(false);
      void openExternalLink(url).then(onOpened).catch(() => setFailed(true));
    }}>
      {label}<ArrowUpRight size={14} aria-hidden="true" />
    </BuiAction>
    {failed && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{t("notice.openFailed")}</p>}
  </div>;
}

export function NotNowButton({ onClick, label = t("notice.notNow") }: { onClick: () => void; label?: string }) {
  return <BuiButton variant="ghost" onClick={onClick}>{label}</BuiButton>;
}

export function NoticeToast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 5_000);
    return () => clearTimeout(timer);
  }, [text]);
  return <p role="status" data-notice-toast className="bui-flyout fixed bottom-4 left-[calc(var(--rail-beside,0px)_+_1rem)] z-[60] w-[300px] max-w-[calc(100vw_-_var(--rail-beside,0px)_-_32px)] px-3.5 py-2.5 text-[13px]">{text}</p>;
}
