import { BuiBadge, BuiButton, BuiCheckbox, BuiDisclosure, GlideMenu } from "@/beautiful";
import { useState } from "react";
import { t } from "@/lib/i18n";

export function ManagedTeamsSettings({
  name, ownTeam, teams, allowed, onSave,
}: {
  name: string;
  ownTeam: string;
  teams: string[];
  allowed: string[];
  onSave: (teams: string[]) => void;
}) {
  const choices = [...new Set([...teams, ...allowed])].filter(team => team !== ownTeam).sort();
  const saved = JSON.stringify([...allowed].sort());
  const [draft, setDraft] = useState({ saved, selected: allowed });
  // A change to server grants resets the draft without closing the disclosure or stealing focus.
  if (draft.saved !== saved) setDraft({ saved, selected: allowed });
  const selected = draft.selected.filter(team => choices.includes(team));
  const changed = JSON.stringify([...selected].sort()) !== saved;
  return (
    <BuiDisclosure className="mt-3 border-t border-bui-line pt-3" summary={
      <span className="flex items-center gap-2">
        {t("botAccess.teams.title")}
        {allowed.length > 0 && <BuiBadge aria-hidden>{allowed.length}</BuiBadge>}
      </span>
    }>
      <p className="mt-2 text-[13px] leading-relaxed text-bui-muted">
        {t("botAccess.teams.description", { name })}
      </p>
      <fieldset className="mt-3 min-w-0">
        <legend className="sr-only">{t("botAccess.teams.legend", { name })}</legend>
        <GlideMenu className="bui-scroll max-h-52 overflow-y-auto p-0.5">
          {choices.map(team => (
            <label key={team} data-glide-row="" className="flex min-h-9 cursor-pointer items-center gap-2 px-2 py-1 text-[13px] text-bui-ink">
              <BuiCheckbox checked={selected.includes(team)}
                onChange={event => setDraft({ saved, selected: event.currentTarget.checked
                  ? [...selected, team] : selected.filter(value => value !== team) })} />
              <span className="min-w-0 wrap-anywhere">{team === "General" || !team ? t("botAccess.teams.general") : team}</span>
            </label>
          ))}
        </GlideMenu>
        {!choices.length && <p className="text-[13px] text-bui-muted">{t("botAccess.teams.empty")}</p>}
      </fieldset>
      <BuiButton variant="primary" size="sm" disabled={!changed} onClick={() => onSave(selected)}
        className="mt-3">
        {t("botAccess.teams.save")}
      </BuiButton>
    </BuiDisclosure>
  );
}
