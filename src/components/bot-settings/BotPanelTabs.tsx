import { SegmentedControl } from "@/beautiful";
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
  const label = t("botSettings.simple.tabs");
  return (
    <SegmentedControl<BotPanelTabId> roleMode="tabs" label={label} value={value} onChange={onChange}
      className="bui-bot-filters" options={TABS.map(tab => ({
        value: tab.id, label: tab.label(), dataAttributes: { "aria-label": `${label}: ${tab.label()}` },
      }))} />
  );
}
