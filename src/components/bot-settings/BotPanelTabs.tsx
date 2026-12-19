import { BuiAction } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { BotSettingsSection } from "@/state/store";

export type BotPanelTabId = "all" | "general" | "knowledge" | "automation" | "access";

const TAB_SECTIONS: Record<Exclude<BotPanelTabId, "all">, readonly BotSettingsSection[]> = {
  general: ["overview", "identity", "soul", "visibility"],
  knowledge: ["skills", "memory", "library"],
  automation: ["routines", "followups", "slack", "voice"],
  access: ["access", "model", "permissions", "history", "usage"],
};

const TABS: Array<{ id: BotPanelTabId; label: () => string }> = [
  { id: "all", label: () => t("apps.filter.all") },
  { id: "general", label: () => t("settings.section.general") },
  { id: "knowledge", label: () => t("botSettings.sections.skills") },
  { id: "automation", label: () => t("automations.panel.label") },
  { id: "access", label: () => t("botSettings.sections.access") },
];

export function tabIncludesSection(tab: BotPanelTabId, section: BotSettingsSection): boolean {
  if (tab === "all") return true;
  return TAB_SECTIONS[tab].includes(section);
}

export function tabForSection(section: BotSettingsSection): BotPanelTabId {
  for (const [tab, sections] of Object.entries(TAB_SECTIONS) as Array<[Exclude<BotPanelTabId, "all">, readonly BotSettingsSection[]]>) {
    if (sections.includes(section)) return tab;
  }
  return "all";
}

export function BotPanelTabs({ value, onChange }: { value: BotPanelTabId; onChange: (tab: BotPanelTabId) => void }) {
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.id === value);
    const direction = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
    let next = -1;
    if (event.key === "ArrowRight") next = (index + direction + TABS.length) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - direction + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = TABS[next]!.id;
    onChange(target);
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={t("botSettings.simple.tabs")}
      onKeyDown={onKeyDown}
      className="bui-bot-filters"
    >
      {TABS.map((tab) => {
        const active = value === tab.id;
        const label = tab.label();
        return (
          <BuiAction kind="tab"
            key={tab.id}
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-label={`${t("botSettings.simple.tabs")}: ${label}`}
            onClick={event => { onChange(tab.id); event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" }); }}
          >
            {label}
          </BuiAction>
        );
      })}
    </div>
  );
}
