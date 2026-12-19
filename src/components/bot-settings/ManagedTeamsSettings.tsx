import { BuiButton, BuiCheckbox } from "@/beautiful";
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
  const [selected, setSelected] = useState(allowed);
  const choices = [...new Set([...teams, ...allowed])].filter(team => team !== ownTeam).sort();
  const changed = JSON.stringify([...selected].sort()) !== JSON.stringify([...allowed].sort());
  return (
    <details className="mt-3 border-t border-bui-line pt-3">
      <summary className="cursor-pointer text-[13px] font-medium text-bui-ink">{t("botAccess.teams.title")}</summary>
      <p className="mt-2 text-[13px] leading-relaxed text-bui-muted">
        {t("botAccess.teams.description", { name })}
      </p>
      <fieldset className="mt-3 flex max-h-52 flex-col gap-2 overflow-y-auto">
        <legend className="sr-only">{t("botAccess.teams.legend", { name })}</legend>
        {choices.map(team => (
          <label key={team} className="flex items-center gap-2 text-[13px] text-bui-ink">
            <BuiCheckbox checked={selected.includes(team)}
              onChange={event => setSelected(current => event.target.checked
                ? [...current, team] : current.filter(value => value !== team))} />
            {team === "General" || !team ? t("botAccess.teams.general") : team}
          </label>
        ))}
        {!choices.length && <p className="text-[13px] text-bui-muted">{t("botAccess.teams.empty")}</p>}
      </fieldset>
      <BuiButton variant="primary" size="sm" disabled={!changed} onClick={() => onSave(selected)}
        className="mt-3">
        {t("botAccess.teams.save")}
      </BuiButton>
    </details>
  );
}
