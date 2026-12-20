import { BuiMultiSelect, BuiSelect } from "@/beautiful";
import { BotAvatar } from "@/components/Avatar";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

export function BotPicker({
  bots,
  selected,
  multiple,
  locked,
  label = t(multiple ? "routines.event.addGuests" : "routines.event.assignBot"),
  allowEmpty = false,
  onChange,
}: {
  bots: Bot[];
  selected: string[];
  multiple: boolean;
  locked?: boolean;
  label?: string;
  allowEmpty?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const bot = bots.find(candidate => candidate.id === selected[0]);
  if (locked && !multiple) {
    return (
      <div data-assigned-bot="" className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
        {bot && <BotAvatar bot={bot} state="idle" size={22} animated={false} />}
        <span className="min-w-0 truncate" dir="auto">{bot?.name ?? t("routines.unavailableBot")}</span>
      </div>
    );
  }
  const options = bots.map(item => ({
    value: item.id,
    label: item.name,
    searchText: `${item.name} ${item.title ?? ""}`,
    icon: <BotAvatar bot={item} state="idle" size={20} animated={false} />,
  }));
  const common = {
    className: "w-full",
    "aria-label": label,
    disabled: locked || !bots.length,
    emptyText: t("routines.sidebar.noMatch"),
  };
  return multiple ? (
    <BuiMultiSelect {...common} options={options} placeholder={t("routines.findBot")}
      removeLabel={name => `${t("people.remove")} ${name}`} value={selected} onChange={onChange} />
  ) : (
    <BuiSelect {...common} value={bot?.id ?? ""} placeholder={label}
      options={allowEmpty ? [{ value: "", label }, ...options] : options}
      showSearch={bots.length > 5} searchPlaceholder={t("routines.findBot")}
      onChange={id => onChange(id ? [id] : [])} />
  );
}
