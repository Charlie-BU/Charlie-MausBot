import { t } from "@/lib/i18n";
import { engineName, resetTime, timesEngineReset, useEngineLimits } from "@/lib/limit-resets";
import { Select } from "../Select";

export function LimitResetFields({ value, botEngine, onChange }: { value: string; botEngine?: string; onChange: (next: string) => void }) {
  const limits = useEngineLimits().filter(timesEngineReset);
  const engine = value || botEngine || limits[0]?.engine || "";
  const choices = [...new Set([...(botEngine ? [botEngine] : []), ...limits.map((limit) => limit.engine), ...(engine ? [engine] : [])])];
  const reset = limits.find((limit) => limit.engine === engine)?.resetsAt ?? null;
  return (
    <div className="space-y-2 text-[13px] text-bui-ink" data-testid="limit-reset-fields">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t("routines.limitReset.engine")}</span>
        <Select aria-label={t("routines.limitReset.engine")} value={engine} onChange={(event) => onChange(event.target.value)}>
          {choices.map((id) => <option key={id} value={id}>{engineName(id)}</option>)}
        </Select>
        <span>{t("routines.limitReset.every")}</span>
      </div>
      <div className="text-[12px] text-bui-muted">
        {reset !== null && reset > Date.now() ? t("routines.limitReset.next", { time: resetTime(reset) }) : t("routines.limitReset.unknown")}
      </div>
    </div>
  );
}
