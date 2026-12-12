import { cn } from "@/lib/cn";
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
  return (
    <div
      role="tablist"
      aria-label={t("botSettings.simple.tabs")}
      className="mx-4 mb-3 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {TABS.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors touch:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
              active ? "bg-raised text-ink ring-1 ring-inset ring-hairline/50" : "text-ink-secondary hover:text-ink interaction:bg-raised/40",
            )}
          >
            {tab.label()}
          </button>
        );
      })}
    </div>
  );
}
