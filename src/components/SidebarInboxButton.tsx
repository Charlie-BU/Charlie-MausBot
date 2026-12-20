import { BuiIconButton, useBuiScope } from "@/beautiful";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox, openInbox, useInboxPanel, useInboxSupport, useInboxView } from "@/state/inbox";
import { useInboxActivity } from "./inbox/InboxActive";

export function SidebarInboxButton({ className, onOpened, rail = false }: { className?: string; onOpened?: () => void; rail?: boolean }) {
  const support = useInboxSupport();
  const view = useInboxView();
  const { count } = useInboxActivity(view);
  const { open } = useInboxPanel();
  const scope = useBuiScope(cn("bui-inbox-button", rail && "is-rail", className));
  if (support === "no") return null;
  const label = count > 0 ? t("inbox.row.count", { count }) : t("inbox.panel.title");
  const toggle = () => {
    if (open) closeInbox();
    else { openInbox(); onOpened?.(); }
  };
  return (
    <BuiIconButton {...scope} data-sidebar-inbox="" label={label} aria-pressed={open} onClick={toggle}
      icon={<><Inbox size={18} strokeWidth={1.75} aria-hidden />{count > 0 && <span aria-hidden className="bui-inbox-dot" />}</>} />
  );
}
