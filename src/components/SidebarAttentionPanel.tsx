import { useId } from "react";
import { BuiCollapse, BuiIconButton, GlideMenu, useBuiScope } from "@/beautiful";
import { Activity, ChevronDown, ChevronRight, PinOff } from "lucide-react";
import { t } from "@/lib/i18n";
import { AttentionThreadRows, type AttentionThread } from "./SidebarBotActivity";

export function SidebarAttentionPanel({ entries, onUnpin, onJump, collapsed, onToggle }: {
  entries: AttentionThread[];
  onUnpin: () => void;
  onJump: (entry: AttentionThread) => void;
  collapsed: boolean;
  onToggle?: () => void;
}) {
  const id = useId();
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  const title = t("attention.title");
  return (
    <section {...useBuiScope("bui-sidebar-section")} data-testid="sidebar-attention-panel" aria-label={title}>
      <div className="bui-feed-label">
        <BuiIconButton size="xs" onClick={onToggle} disabled={!onToggle} aria-expanded={!collapsed} aria-controls={collapsed ? undefined : id}
          label={t(collapsed ? "sidebar.section.expand" : "sidebar.section.collapse", { name: title })}
          icon={<Chevron size={13} className={collapsed ? "rtl:rotate-180" : undefined} aria-hidden />} />
        <Activity size={13} aria-hidden /><h3>{title}</h3>
        {entries.length > 0 && <span className="bui-count">{entries.length}</span>}
        <BuiIconButton size="xs" onClick={onUnpin} label={t("attention.unpin")} icon={<PinOff size={13} aria-hidden />} />
      </div>
      <BuiCollapse id={id} open={!collapsed} lazy>
        <GlideMenu className="bui-sidebar-list bui-scroll">
          {entries.length === 0 ? <p className="bui-meta">{t("attention.empty")}</p> : <AttentionThreadRows entries={entries} onJump={onJump} />}
        </GlideMenu>
      </BuiCollapse>
    </section>
  );
}
