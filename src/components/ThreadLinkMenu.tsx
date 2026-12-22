import { createContext, useContext, useState, type MouseEvent } from "react";
import { BuiButton, BuiContextMenu } from "@/beautiful";
import { Link2, Link2Off, Pin } from "lucide-react";
import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { threadLinkUrl } from "../../shared/thread-link";

export const ThreadLinkContext = createContext<{ link?: string; assign: (link: string | null) => void } | null>(null);

export function useThreadLinkMenu(href: string | undefined) {
  const thread = useContext(ThreadLinkContext);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const url = threadLinkUrl(href);
  if (!thread || !url) return { onContextMenu: undefined, menu: null };
  const assigned = thread.link === url;
  const run = (action: () => void) => () => { setAt(null); action(); };
  return {
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
      setAt({ left: event.clientX, top: event.clientY });
    },
    menu: (
      <BuiContextMenu
        anchor={at ? { x: at.left, y: at.top } : null}
        onClose={() => setAt(null)}
        role="group"
        ariaLabel={url}
        width={220}
      >
        <BuiButton variant="ghost" data-glide-row="" onClick={run(() => thread.assign(assigned ? null : url))} className="bui-menu-item">
          {assigned ? <Link2Off size={15} className="shrink-0 text-bui-muted" /> : <Pin size={15} className="shrink-0 text-bui-muted" />}
          {t(assigned ? "task.unassignLink" : "task.assignLink")}
        </BuiButton>
        <BuiButton variant="ghost" data-glide-row="" onClick={run(() => void copyText(url))} className="bui-menu-item">
          <Link2 size={15} className="shrink-0 text-bui-muted" />{t("task.copyLink")}
        </BuiButton>
      </BuiContextMenu>
    ),
  };
}
