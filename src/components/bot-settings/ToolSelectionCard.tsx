import { BuiAlert, BuiButton, BuiCard, BuiCheckbox, BuiTextArea, SegmentedControl } from "@/beautiful";
import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { narrowsNativeTools, parseToolScope } from "../../../shared/tool-scope";
import { TOOL_SCOPE_SUPPORT } from "../../../shared/tool-scope-support";
import { useBotEditor } from "./BotEditorContext";

type Draft = { custom: boolean; onlyListed: boolean; allow: string; deny: string };
const lines = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

/** Direct, acknowledged saves: a rejected restriction must never appear saved in the optimistic queue. */
export function ToolSelectionCard({ bot, engineKind }: { bot: Bot; engineKind?: string }) {
  const { request } = useBotEditor();
  // PATCH can resolve before the bot stream catches up. Keep the confirmed selection
  // on screen across that gap, then defer to the next change from the server.
  const snapshot = JSON.stringify([bot.id, bot.toolScope]);
  const [confirmed, setConfirmed] = useState<{ before: string; scope: Bot["toolScope"] } | null>(null);
  if (confirmed && confirmed.before !== snapshot) setConfirmed(null);
  const current = confirmed?.before === snapshot ? confirmed.scope : bot.toolScope;
  const saved = parseToolScope(current);
  const scope = saved.ok ? saved.scope : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const pending = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const fields = draft ?? {
    custom: current !== undefined, onlyListed: scope?.allow !== undefined,
    allow: scope?.allow?.join("\n") ?? "", deny: scope?.deny?.join("\n") ?? "",
  };
  const proposed = fields.custom ? {
    ...(fields.onlyListed ? { allow: lines(fields.allow) } : {}), deny: lines(fields.deny),
  } : undefined;
  const parsed = parseToolScope(proposed);
  const support = TOOL_SCOPE_SUPPORT[engineKind as keyof typeof TOOL_SCOPE_SUPPORT];
  const restricted = fields.custom && (fields.onlyListed || lines(fields.deny).length > 0);
  const unavailable = restricted && support !== "native-and-mcp"
    && (support !== "mcp" || narrowsNativeTools(proposed));
  const change = (patch: Partial<Draft>) => { setDraft({ ...fields, ...patch }); setError(null); };
  const save = async () => {
    if (!draft || pending.current || !parsed.ok) return;
    pending.current = true; setSaving(true); setError(null);
    try {
      await request(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ toolScope: parsed.scope ?? null }) });
      if (alive.current) {
        setConfirmed({ before: snapshot, scope: parsed.scope });
        setDraft(null);
      }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (alive.current) setSaving(false);
    }
  };
  const example = engineKind === "piAgent" ? "native:read\nnative:edit\nnative:write"
    : engineKind === "grokAgent" ? "native:read_file\nnative:search_replace\nnative:write"
      : support === "mcp" ? "native:*\nmcp:mail:read_notes" : "native:ask_user\nmcp:mail:read_notes";

  return <BuiCard title={t("botAccess.tools.title")} className="min-w-0" data-tool-selection="">
    <p className="text-[13px] text-bui-muted">{t("botAccess.tools.description")}</p>
    <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-[12px]">
      <span className="font-medium text-bui-ink">{t("botAccess.tools.mode")}</span>
      <span role={saved.ok ? "status" : "alert"} className={saved.ok ? "text-bui-muted" : "text-bui-danger"}>
        {!saved.ok ? t("botAccess.tools.corrupt") : scope?.allow?.length === 0 ? t("botAccess.tools.none")
          : scope === undefined ? t("botAccess.tools.all") : t("botAccess.tools.customSaved")}
      </span>
    </div>
    <SegmentedControl<"all" | "custom"> className="bui-segments-fill" label={t("botAccess.tools.title")}
      disabled={saving} value={fields.custom ? "custom" : "all"}
      options={[
        { value: "all", label: t("botAccess.tools.all") },
        { value: "custom", label: t("botAccess.tools.custom") },
      ]}
      onChange={value => change({ custom: value === "custom", onlyListed: fields.custom ? fields.onlyListed : true })} />
    {fields.custom && <fieldset disabled={saving} className="mt-3 flex flex-col gap-3">
      <label className="flex items-center gap-2 text-[13px] text-bui-ink">
        <BuiCheckbox checked={fields.onlyListed} onChange={event => change({ onlyListed: event.target.checked })} />
        {t("botAccess.tools.onlyListed")}
      </label>
      <label className="text-[13px] text-bui-muted">{t("botAccess.tools.allow")}
        <BuiTextArea aria-label={t("botAccess.tools.allow")} disabled={!fields.onlyListed} rows={3} spellCheck={false}
          className="mt-1 font-mono text-[12px] disabled:opacity-50" placeholder={example} value={fields.allow} onChange={(value) => change({ allow: value })} />
      </label>
      {fields.onlyListed && lines(fields.allow).length === 0 && <p className="text-[12px] text-bui-muted">{t("botAccess.tools.emptyHint")}</p>}
      <label className="text-[13px] text-bui-muted">{t("botAccess.tools.exclude")}
        <BuiTextArea aria-label={t("botAccess.tools.exclude")} rows={2} spellCheck={false} className="mt-1 font-mono text-[12px]"
          placeholder="mcp:mail:send" value={fields.deny} onChange={(value) => change({ deny: value })} />
      </label>
      <p className="text-[12px] text-bui-muted">{t("botAccess.tools.syntax")}</p>
      {engineKind === "grokAgent" && <p className="text-[12px] text-bui-muted">{t("botAccess.tools.grok")}</p>}
    </fieldset>}
    {unavailable && <BuiAlert type="warning" className="mt-2" content={t(support === "mcp" ? "botAccess.tools.nativeUnsupported" : "botAccess.tools.unsupported")} />}
    {!parsed.ok && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{parsed.error}</p>}
    {error && <BuiAlert type="error" className="mt-2" content={error} />}
    {bot.busy && <p className="mt-2 text-[12px] text-bui-muted">{t("botAccess.nextTurn")}</p>}
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <BuiButton variant="primary" loading={saving} disabled={!draft || !parsed.ok} onClick={() => void save()}>
        {t(saving ? "botAccess.tools.saving" : "botAccess.tools.save")}
      </BuiButton>
      <a href="https://github.com/milind-soni/OpenMausBot/blob/main/docs/tool-selection.md" target="_blank" rel="noreferrer" className="text-[12px] text-bui-muted underline">{t("botAccess.tools.examples")}</a>
    </div>
  </BuiCard>;
}
