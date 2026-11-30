import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "@/state/store";
import { t } from "@/lib/i18n";
import { ConfirmDialog } from "../ConfirmDialog";

interface Followup { id: string; title: string; updatedAt: number }

export function ProactiveSection({ botId }: { botId: string }) {
  const path = `/api/bots/${encodeURIComponent(botId)}/followups`;
  const [items, setItems] = useState<Followup[]>();
  const [selected, select] = useState<Followup | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read(background = false) {
      try {
        const result = await api<{ items: Followup[] }>(path, { signal: controller.signal, background });
        if (!controller.signal.aborted) { setItems(result.items); setError(""); }
      } catch {
        if (!controller.signal.aborted) setError(t("followups.loadError"));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void read(true), 15000);
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, revision]);

  async function remove() {
    if (!selected || pending) return;
    setPending(true);
    try {
      await api(path + "/" + selected.id, { method: "DELETE" });
      setItems(rows => rows?.filter(row => row.id !== selected.id));
      reload(value => value + 1);
      select(null);
    } catch {
      select(null);
      setError(t("followups.deleteError"));
    } finally { setPending(false); }
  }

  return <div className="rounded-2xl border border-hairline/50 bg-card p-3">
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    {!items && !error && <p role="status">{t("followups.loading")}</p>}
    {items?.length === 0 && <p className="p-2 text-sm text-ink-secondary">{t("followups.empty")}</p>}
    <ul className="divide-y divide-hairline/50">{items?.map(item => <li key={item.id} className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1"><p className="break-words text-sm text-ink">{item.title}</p>
        <time className="text-xs text-ink-secondary" dateTime={new Date(item.updatedAt).toISOString()}>{new Date(item.updatedAt).toLocaleString()}</time></div>
      <button type="button" className="ui-button h-11 w-11 shrink-0" aria-label={t("common.delete") + " " + item.title} onClick={() => select(item)}><Trash2 size={16} /></button>
    </li>)}</ul>
    <ConfirmDialog open={Boolean(selected)} title={t("followups.deleteTitle")} body={t("followups.deleteBody", { title: selected?.title ?? "" })}
      confirmLabel={t("common.delete")} tone="danger" pending={pending} onCancel={() => { if (!pending) select(null); }} onConfirm={() => void remove()} />
  </div>;
}
