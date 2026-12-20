import { SegmentedControl } from "@/beautiful";
import { Box, Check, Cloud, Globe, Monitor, Power, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Bot, ConfigStatus } from "@/state/store";
import type { PlaceView } from "../../shared/place-view";
import { t } from "@/lib/i18n";
import { pageOnRemoteServer } from "@/lib/local-computer";
import { placeOffered, type Place } from "@/lib/place";
import type { LocaleKey } from "@/locales";

export type WorksOnMode = Place | "off" | null;

const WORKS_ON_CHOICES = [
  [null, "vm.dest.auto", "computer.dest.autoDesc", Sparkles],
  ["cloud", "place.cloud", "computer.dest.cloudDesc", Cloud],
  ["vm", "vm.dest.vm", "computer.dest.vmDesc", Box],
  ["local", "vm.dest.local", "computer.dest.localDesc", Monitor],
  ["browser", "vm.dest.browser", "computer.dest.browserDesc", Globe],
  ["off", "vm.dest.off", "computer.dest.offDesc", Power],
] as const satisfies ReadonlyArray<readonly [WorksOnMode, LocaleKey, LocaleKey, LucideIcon]>;

export function worksOnChoices(config: Parameters<typeof placeOffered>[1], capabilities: DesktopCapabilities) {
  return WORKS_ON_CHOICES.filter(([mode]) => mode === null || mode === "off" || (placeOffered(mode, config) && !(mode === "local" && pageOnRemoteServer(capabilities))));
}

export function worksOnSelected(mode: WorksOnMode, computer: Bot["computer"], capabilities: DesktopCapabilities): boolean {
  return mode === null ? !computer || (computer === "local" && pageOnRemoteServer(capabilities)) : computer === mode;
}

export function placeManagedBy(mode: WorksOnMode, cloudBackend: Bot["cloudBackend"], policy: ConfigStatus["managedPolicy"]): string | undefined {
  const kind = mode === "local" ? "thisComputer" : mode === "vm" ? "localVm" : mode === "cloud" ? (cloudBackend === "vps" ? "vps" : "box") : null;
  return policy && kind && !policy.computers[kind] ? t("policy.managedBy", { organization: policy.organizationName }) : undefined;
}

export interface WorksOnOption {
  mode: WorksOnMode;
  labelKey: LocaleKey;
  descriptionKey: LocaleKey;
  Icon: LucideIcon;
  selected: boolean;
  managedBy?: string;
  disabled: boolean;
  unavailableTitle?: string;
  note?: string;
  issue: boolean;
  view: PlaceView;
}

export function WorksOnGrid({ options, onSelect }: { options: readonly WorksOnOption[]; onSelect: (mode: WorksOnMode) => void }) {
  return (
    <SegmentedControl<NonNullable<WorksOnMode> | "auto">
      className="bui-segments-grid bui-places mt-3"
      roleMode="buttons"
      label={t("computer.destinationAria")}
      value={options.find(option => option.selected)?.mode ?? "auto"}
      onChange={mode => onSelect(mode === "auto" ? null : mode)}
      options={options.map(({ mode, labelKey, descriptionKey, Icon, selected, managedBy, disabled, unavailableTitle, note, issue, view }) => ({
        value: mode ?? "auto",
        disabled,
        dataAttributes: { "data-bui-hint": unavailableTitle },
        label: <>
          <span className="flex items-center gap-2 text-[13px] font-medium leading-4 [overflow-wrap:anywhere]">
            {selected ? <Check size={14} className="shrink-0 text-bui-ink" /> : <Icon size={14} className="shrink-0 text-bui-muted" />}
            <span>{t(labelKey)}</span>
          </span>
          <span className="block text-[12px] font-normal leading-4 text-bui-muted">
            {managedBy ?? note ?? (disabled ? view.line : issue ? view.short : t(descriptionKey))}
          </span>
        </>,
      }))}
    />
  );
}
