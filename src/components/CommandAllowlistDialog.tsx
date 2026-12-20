import { BuiAlert, BuiButton, BuiDialogBody, BuiInput, BuiModal, BuiTextArea, IconLoader } from "@/beautiful";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useOverlayPhase } from "@/components/ModalPresence";
import { Trash2, X } from "lucide-react";
import type { CommandAllowRule, CommandAllowlistResponse } from "../../shared/command-allowlist";
import { api, useStore } from "@/state/store";
import { t } from "@/lib/i18n";

// Electron collects -webkit-app-region from layout boxes and ignores z-index, so the chat header's drag strip swallows
// clicks on top of it.
const overlayStyle = { WebkitAppRegion: "no-drag" } as CSSProperties;

/**
 * Mounted for one captured bot and thread, so switching conversations cannot redirect an in-flight save or reuse
 * another bot's folder.
 */
export function CommandAllowlistDialog({ botId, botName, threadId, onClose }: {
  botId: string;
  botName: string;
  threadId?: string;
  onClose: () => void;
}) {
  const { state } = useStore();
  const [data, setData] = useState<CommandAllowlistResponse | null>(null);
  const [command, setCommand] = useState("");
  const [cwd, setCwd] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const mounted = useRef(false);
  const open = useOverlayPhase() !== "out";
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const scopeId = useId();
  const exactId = useId();
  const basePath = `/api/bots/${encodeURIComponent(botId)}/command-allowlist`;
  const query = threadId ? `?threadId=${encodeURIComponent(threadId)}` : "";
  const providerName = (id: string) => state.instances.find((instance) => instance.instanceId === id)?.displayName ?? id;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void api<CommandAllowlistResponse>(basePath + query, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setCwd(result.context.cwd ?? "");
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [basePath, query, revision]);

  const save = async (rule?: CommandAllowRule) => {
    if (saving || !data || (!rule && (!command.trim() || !cwd.trim() || !data.supported))) return;
    setSaving(rule?.id ?? "add");
    setError(null);
    try {
      const result = await api<CommandAllowlistResponse>(
        basePath + (rule ? `/${encodeURIComponent(rule.id)}` : "") + query,
        rule ? { method: "DELETE" } : {
          method: "POST",
          body: JSON.stringify({ command, cwd: cwd.trim(), providerInstanceId: data.context.providerInstanceId }),
        },
      );
      if (!mounted.current) return;
      setData(result);
      if (!rule) setCommand("");
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (mounted.current) {
        setSaving(null);
        closeRef.current?.focus();
      }
    }
  };

  return (
    <BuiModal open={open} composed closable={false} onClose={onClose} labelledBy={titleId} describedBy={scopeId}
      busy={loading || Boolean(saving)} allowCloseWhileBusy
      backdropProps={{ "data-thread-overlay": "", style: overlayStyle, onMouseDown: event => event.stopPropagation() }}>
      <div className="bui-dialog-header">
        <div className="min-w-0">
          <h2 id={titleId} className="bui-dialog-title">{t("commandAllowlist.title")}</h2>
          <p className="mt-1 truncate text-[12px] text-bui-muted">{t("commandAllowlist.forBot", { name: botName })}</p>
        </div>
        <BuiButton variant="ghost" size="sm" ref={closeRef} data-autofocus="" onMouseDown={(event) => event.stopPropagation()} onClick={onClose} aria-label={t("commandAllowlist.close")} icon={<X size={17} className="pointer-events-none" />} />
      </div>
      <BuiDialogBody>
        <p id={scopeId} className="text-[12px] leading-relaxed text-bui-muted">{t("commandAllowlist.scope")}</p>
        {loading && <p role="status" className="mt-5 flex items-center gap-2 text-[13px] text-bui-muted">
          <IconLoader size={15} aria-hidden="true" />{t("commandAllowlist.loading")}
        </p>}
        {error && <BuiAlert type="error" className="mt-4"
          content={<p>{error}</p>}
          action={!data && !loading && <BuiButton variant="text" onClick={() => setRevision((value) => value + 1)}>{t("commandAllowlist.retry")}</BuiButton>} />}
        {data && !loading && <>
          {data.rules.length ? <ul className="mt-4 divide-y divide-bui-soft rounded-bui-card border border-bui-line">
            {data.rules.map((rule) => <li key={rule.id} className="flex items-start gap-3 p-3">
              <div className="min-w-0 flex-1">
                <pre tabIndex={0} className="max-h-28 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-bui-ink">{rule.command}</pre>
                <p className="mt-1.5 break-words text-[11px] text-bui-muted">{providerName(rule.providerInstanceId)}</p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-bui-muted">{rule.cwd}</p>
              </div>
              <BuiButton loading={saving === rule.id} variant="ghost" size="sm" disabled={Boolean(saving)} onClick={() => void save(rule)}
                aria-label={t("commandAllowlist.removeAria", { command: rule.command })}
                data-bui-hint={t(saving === rule.id ? "commandAllowlist.removing" : "commandAllowlist.remove")}
                className="hover:text-bui-danger" icon={<Trash2 size={15} />} />
            </li>)}
          </ul> : <p className="mt-4 rounded-bui-card bg-bui-inset px-3 py-4 text-[13px] text-bui-muted">{t("commandAllowlist.empty")}</p>}
          {data.supported ? <form className="mt-5 border-t border-dashed border-bui-line pt-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <p className="text-[12px] text-bui-muted">{t("commandAllowlist.provider")}: <span className="text-bui-ink">{providerName(data.context.providerInstanceId)}</span></p>
            <label className="mt-3 block text-[12px] text-bui-muted">{t("commandAllowlist.command")}
              <BuiTextArea value={command} onChange={setCommand} disabled={Boolean(saving)} required rows={2} spellCheck={false}
                aria-describedby={exactId}
                className="mt-1.5 w-full resize-y font-mono" />
            </label>
            <p id={exactId} className="mt-1 text-[11px] leading-relaxed text-bui-muted">{t("commandAllowlist.exact")}</p>
            <label className="mt-3 block text-[12px] text-bui-muted">{t("commandAllowlist.folder")}
              <BuiInput value={cwd} onChange={setCwd} disabled={Boolean(saving)} required spellCheck={false}
                className="mt-1.5 w-full font-mono" />
            </label>
            <div className="mt-4 flex justify-end">
              <BuiButton variant="primary" htmlType="submit" disabled={Boolean(saving) || !command.trim() || !cwd.trim()}>
                {t(saving === "add" ? "commandAllowlist.adding" : "commandAllowlist.add")}
              </BuiButton>
            </div>
          </form> : <p className="mt-4 text-[12px] leading-relaxed text-bui-muted">{t("commandAllowlist.unsupported")}</p>}
        </>}
      </BuiDialogBody>
    </BuiModal>
  );
}
