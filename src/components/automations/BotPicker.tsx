import { useState } from "react";
import { Check } from "lucide-react";
import { BuiAction, BuiEmpty, BuiSearch } from "@/beautiful";
import { BotAvatar } from "@/components/Avatar";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

export function BotPicker({
  bots,
  selected,
  multiple,
  locked,
  onChange,
}: {
  bots: Bot[];
  selected: string[];
  multiple: boolean;
  locked?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = bots.filter((bot) => `${bot.name} ${bot.title}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="space-y-2">
      {!locked && bots.length > 5 && (
        <BuiSearch label={t("routines.findBot")} value={query} onChange={setQuery} />
      )}
      <div className="bui-scroll grid max-h-44 grid-cols-[repeat(auto-fit,minmax(min(165px,100%),1fr))] gap-1.5 overflow-y-auto overscroll-contain rounded-bui-card bg-bui-inset p-1.5">
        {filtered.map((bot) => {
          const active = selected.includes(bot.id);
          return (
            <BuiAction kind="tab" key={bot.id} aria-pressed={active} disabled={locked} aria-label={bot.name} title={bot.name}
              onClick={() => onChange(multiple ? (active ? selected.filter((id) => id !== bot.id) : [...selected, bot.id]) : [bot.id])}
              className="min-w-0 justify-start gap-2 px-2 py-1.5 text-start disabled:opacity-100">
              <BotAvatar bot={bot} state={active ? "happy" : "idle"} size={26} animated={false} />
              <span className="min-w-0 flex-1 truncate text-[13px]">{bot.name}</span>
              {active && <Check size={14} aria-hidden className="shrink-0" />}
            </BuiAction>
          );
        })}
        {!filtered.length && query && <BuiEmpty description={t("sidebar.newChat.noMatch", { query })} />}
      </div>
    </div>
  );
}
