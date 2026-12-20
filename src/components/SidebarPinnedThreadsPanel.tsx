import { useId } from "react";
import { BuiCollapse, BuiIconButton, GlideMenu, useBuiScope } from "@/beautiful";
import { ChevronDown, ChevronRight, Pin } from "lucide-react";
import { t } from "@/lib/i18n";
import { PinnedThreadRows, type AttentionThread } from "./SidebarBotActivity";

export function SidebarPinnedThreadsPanel({ entries, now, onJump, onUnpin, collapsed, onToggle }: {
  entries: AttentionThread[];
  now: number;
  onJump: (entry: AttentionThread) => void;
  onUnpin: (entry: AttentionThread) => void;
  collapsed: boolean;
  onToggle?: () => void;
}) {
  const id = useId();
  const scope = useBuiScope("bui-sidebar-section");
  if (entries.length === 0) return null;
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  const title = t("sidebar.pinnedThreads.title");
  return (
    <section {...scope} data-testid="sidebar-pinned-threads-panel" aria-label={title}>
      <div className="bui-feed-label">
        <BuiIconButton size="xs" onClick={onToggle} disabled={!onToggle} aria-expanded={!collapsed} aria-controls={collapsed ? undefined : id}
          label={t(collapsed ? "sidebar.section.expand" : "sidebar.section.collapse", { name: title })}
          icon={<Chevron size={13} className={collapsed ? "rtl:rotate-180" : undefined} aria-hidden />} />
        <Pin size={13} aria-hidden /><h3>{title}</h3>
        {entries.length > 0 && <span className="bui-count">{entries.length}</span>}
      </div>
      <BuiCollapse id={id} open={!collapsed} lazy>
        <GlideMenu className="bui-sidebar-list bui-scroll">
          <PinnedThreadRows entries={entries} now={now} onJump={onJump} onUnpin={onUnpin} />
        </GlideMenu>
      </BuiCollapse>
    </section>
  );
}
