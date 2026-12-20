import { BuiAlert, BuiButton, BuiDisclosure, BuiInput, BuiModal, IconLoader } from "@/beautiful";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { imeComposing } from "@/lib/send-key";
import { useConfirmation } from "./useConfirmation";
import { Check, Pin, Plus, Trash2 } from "lucide-react";


import { api } from "@/state/store";
import { intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { Select } from "./Select";

type Kind = "person" | "place" | "decision" | "term";

interface Entry {
  id: string;
  kind: Kind;
  name: string;
  detail: string;
  aliases: string[];
  status: "accepted" | "proposed";
  source: { botId: string; botName: string; threadId: string; at: number; quote?: string; messageId?: string };
  updatedAt: number;
  revision: string;
  pinned?: boolean;
  key?: string;
  history?: Array<{ name: string; detail: string; at: number }>;
}

const KINDS: Array<{ kind: Kind; titleKey: LocaleKey; hintKey: LocaleKey }> = [
  { kind: "person", titleKey: "teamMemory.kind.people", hintKey: "teamMemory.kind.peopleHint" },
  { kind: "place", titleKey: "teamMemory.kind.places", hintKey: "teamMemory.kind.placesHint" },
  { kind: "decision", titleKey: "teamMemory.kind.decisions", hintKey: "teamMemory.kind.decisionsHint" },
  { kind: "term", titleKey: "teamMemory.kind.terms", hintKey: "teamMemory.kind.termsHint" },
];

export function TeamMemoryDialog({ section, label, onClose, onBackgroundError, open = true }: {
  section: string;
  label: string;
  onClose: () => void;
  onBackgroundError?: (message: string) => void;
  open?: boolean;
}) {
  const { ask, confirmation } = useConfirmation();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loadedIds, setLoadedIds] = useState<string[]>([]);
  const [unsaved, setUnsaved] = useState<Record<string, { name: string; text: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busy = useRef<number | null>(null);
  const generation = useRef(0);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<{ kind: Kind; name: string; detail: string }>({ kind: "term", name: "", detail: "" });
  const query = `section=${encodeURIComponent(section)}`;

  const load = useCallback(async () => {
    const requestGeneration = ++generation.current;
    try {
      const result: { entries: Entry[]; loadedIds: string[] } = await api(`/api/team-memory?${query}`);
      if (generation.current !== requestGeneration) return;
      setEntries(result.entries);
      setLoadedIds(result.loadedIds);
      setError(null);
    } catch (cause) {
      if (generation.current !== requestGeneration) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [query]);

  useLayoutEffect(() => {
    if (!open) return;
    // A department can reopen before the previous dialog has finished fading.
    // Each opening owns its data and draft, even when React reuses the component.
    setEntries(null);
    setError(null);
    setUnsaved({});
    setAdding(false);
    setDraft({ kind: "term", name: "", detail: "" });
    setBusyId(null);
    void load();
    return () => {
      generation.current++;
      busy.current = null;
    };
  }, [load, open]);

  const run = async (id: string | null, request: () => Promise<{ entries: Entry[]; loadedIds?: string[] }>) => {
    if (busy.current !== null) return;
    const requestGeneration = ++generation.current;
    busy.current = requestGeneration;
    setBusyId(id ?? "new");
    setError(null);
    try {
      const result = await request();
      if (generation.current !== requestGeneration) return;
      setEntries(result.entries);
      if (result.loadedIds) setLoadedIds(result.loadedIds); else void load();
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (generation.current !== requestGeneration) {
        onBackgroundError?.(message);
        return;
      }
      setError(message);
      return false;
    } finally {
      if (busy.current === requestGeneration) {
        busy.current = null;
        setBusyId(null);
      }
    }
  };

  const accept = (entry: Entry) =>
    run(entry.id, () => api(`/api/team-memory/${entry.id}?${query}`, { method: "PATCH", body: JSON.stringify({ accept: true, expectedRevision: entry.revision }) }));
  const remove = (entry: Entry) => run(entry.id, () => api(`/api/team-memory/${entry.id}?${query}&revision=${entry.revision}`, { method: "DELETE" }));
  const editDetail = (entry: Entry, detail: string, name?: string) => {
    if (detail.trim() === entry.detail && (name === undefined || name === entry.name)) return;
    void run(entry.id, () => api(`/api/team-memory/${entry.id}?${query}`, {
      method: "PATCH", body: JSON.stringify({ detail, ...(name === undefined ? {} : { name }), expectedRevision: entry.revision }),
    })).then(saved => {
      if (saved === undefined) return;
      setUnsaved(current => {
        const next = { ...current };
        if (saved) delete next[entry.id]; else next[entry.id] = { name: name ?? entry.name, text: detail };
        return next;
      });
    });
  };
  const add = () => {
    if (!draft.name.trim() || !draft.detail.trim()) return;
    void run(null, () => api(`/api/team-memory?${query}`, { method: "POST", body: JSON.stringify(draft) })).then((saved) => {
      if (!saved) return;
      setDraft({ kind: draft.kind, name: "", detail: "" });
      setAdding(false);
    });
  };

  const proposed = (entries ?? []).filter((entry) => entry.status === "proposed");

  const requestClose = async () => {
    // Flush an active field. Submitted edits continue in the background, but
    // an unsubmitted draft or a failed edit still needs an explicit discard.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.hasAttribute("data-team-memory-detail")) active.blur();
    const newDraft = busyId !== "new" && (draft.name.trim() || draft.detail.trim());
    if ((newDraft || Object.keys(unsaved).length) &&
      !await ask({ title: t("memory.discard"), body: t("teamMemory.title", { name: label }), confirmLabel: t("memory.discard") })) return;
    onClose();
  };

  return <>
    <BuiModal open={open} title={t("teamMemory.title", { name: label })} closeLabel={t("teamMemory.close")}
      onClose={() => void requestClose()} animateResize width="min(680px, 100%)" blur={false}>
      <p className="mb-3 text-[13px] leading-relaxed text-bui-muted">{t("teamMemory.description")}</p>
      {entries === null && !error && (
        <div className="flex min-h-[200px] items-center justify-center text-bui-muted">
          <IconLoader size={20} aria-label={t("teamMemory.loading")} />
        </div>
      )}
      {entries && <p className="mb-3 text-[12px] text-bui-muted">{t("teamMemory.loadedSummary", { loaded: loadedIds.length, total: entries.filter(entry => entry.status === "accepted").length })}</p>}
      {error && <BuiAlert type="error" className="mb-3"
        content={error}
        action={<BuiButton variant="text" onClick={() => void load()}>{t("teamMemory.reload")}</BuiButton>} />}
      {Object.entries(unsaved).map(([id, draft]) => <p key={id} className="mb-3 text-[12px] text-bui-muted"><strong>{draft.name}</strong> · {t("teamMemory.unsaved", { text: draft.text })}</p>)}

      {proposed.length > 0 && (
        <section className="mb-5 rounded-bui-card border border-bui-brand/30 bg-bui-tint p-3">
          <h3 className="text-[12px] font-semibold text-bui-link">{t("teamMemory.waiting")}</h3>
          <ul className="mt-2 space-y-2">
            {proposed.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 text-[13px] max-sm:flex-wrap">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere] max-sm:basis-full">
                  <span className="text-bui-muted">{t(`teamMemory.kind.${entry.kind}`)}: </span>
                  <span className="font-medium text-bui-ink">{entry.name}</span>
                  {entry.aliases.length > 0 && <span className="text-bui-muted"> ({t("teamMemory.also")} {entry.aliases.join(", ")})</span>}
                  <span className="text-bui-ink"> — {entry.detail}</span>
                  <span className="block text-[11px] text-bui-muted">{t("teamMemory.source", { name: entry.source.botName })}{entry.source.quote && ` · ${t("teamMemory.sourceQuote", { quote: entry.source.quote })}`}</span>
                </span>
                <BuiButton variant="primary" size="sm"
                  onClick={() => void accept(entry)}
                  disabled={busyId !== null}
                  className="shrink-0"
                >
                  <Check size={12} /> {t("teamMemory.remember")}
                </BuiButton>
                <BuiButton variant="ghost" size="sm"
                  onClick={() => void remove(entry)}
                  disabled={busyId !== null}
                  className="shrink-0"
                >
                  {t("teamMemory.skip")}
                </BuiButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      {entries !== null && entries.filter((entry) => entry.status === "accepted").length === 0 && proposed.length === 0 && (
        <div className="rounded-bui-card bg-bui-inset px-4 py-6 text-center text-[13px] text-bui-muted">
          {t("teamMemory.empty")}
        </div>
      )}

      {KINDS.map(({ kind, titleKey, hintKey }) => {
        const rows = (entries ?? []).filter((entry) => entry.status === "accepted" && entry.kind === kind);
        if (rows.length === 0) return null;
        return (
          <section key={kind} className="mb-5">
            <h3 className="text-[12px] font-semibold text-bui-muted" title={t(hintKey)}>
              {t(titleKey)}
            </h3>
            <ul className="mt-2 divide-y divide-bui-soft rounded-bui-card bg-bui-inset">
              {rows.map((entry) => (
                <li key={entry.id} className="flex items-start gap-2 px-3 py-3 text-[13px] [overflow-wrap:anywhere]">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-bui-ink">{entry.name}</span>
                    {entry.aliases.length > 0 && <span className="text-bui-muted"> ({t("teamMemory.also")} {entry.aliases.join(", ")})</span>}
                    <BuiInput
                      data-team-memory-detail=""
                      key={entry.revision}
                      defaultValue={entry.detail}
                      disabled={busyId !== null}
                      onBlur={(event) => editDetail(entry, event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !imeComposing(event.nativeEvent)) event.currentTarget.blur();
                      }}
                      aria-label={t("teamMemory.entryDetailLabel", { name: entry.name })}
                      className="my-1 block w-full"
                    />
                    <span className="block px-1 text-[11px] text-bui-muted">
                      {entry.source.botName || t("teamMemory.you")} · {new Date(entry.updatedAt).toLocaleDateString(intlLocale())} · {loadedIds.includes(entry.id) ? t("teamMemory.loaded") : t("teamMemory.searchable")}
                    </span>
                    {!!entry.history?.length && <BuiDisclosure className="mt-1 text-[11px] text-bui-muted" summary={t("teamMemory.history")}>{entry.history.map((version, index) => <div key={index} className="mt-1">{new Date(version.at).toLocaleDateString(intlLocale())}: {version.name} — {version.detail} <BuiButton variant="text" disabled={busyId !== null} onClick={() => editDetail(entry, version.detail, version.name)}>{t("teamMemory.restore")}</BuiButton></div>)}</BuiDisclosure>}
                  </span>
                  <BuiButton variant="ghost" size="sm" aria-label={t(entry.pinned ? "teamMemory.unpin" : "teamMemory.pin", { name: entry.name })} aria-pressed={entry.pinned ?? false} disabled={busyId !== null} className="p-1 text-bui-muted hover:text-bui-link" onClick={() => void run(entry.id, () => api(`/api/team-memory/${entry.id}?${query}`, { method: "PATCH", body: JSON.stringify({ pinned: !entry.pinned, expectedRevision: entry.revision }) }))} icon={<Pin size={13} />} />
                  <BuiButton variant="ghost" size="sm"
                    onClick={() => void remove(entry)}
                    disabled={busyId !== null}
                    aria-label={t("teamMemory.remove", { name: entry.name })}
                    className="shrink-0 rounded-bui-chip p-1 text-bui-muted hover:text-bui-danger disabled:opacity-50" icon={<Trash2 size={13} />} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {adding ? (
        <div className="rounded-bui-card border border-bui-line bg-bui-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select size="sm"
              disabled={busyId === "new"}
              value={draft.kind}
              onChange={(event) => setDraft({ ...draft, kind: event.target.value as Kind })}
              aria-label={t("teamMemory.kindLabel")}
            >
              {KINDS.map(({ kind }) => (
                <option key={kind} value={kind}>
                  {t(`teamMemory.kind.${kind}`)}
                </option>
              ))}
            </Select>
            <BuiInput
              disabled={busyId === "new"}
              value={draft.name}
              onChange={(value) => setDraft({ ...draft, name: value })}
              placeholder={t("teamMemory.namePlaceholder")}
              aria-label={t("teamMemory.nameLabel")}
              className="min-w-[min(140px,100%)] flex-1"
            />
          </div>
          <BuiInput
            disabled={busyId === "new"}
            value={draft.detail}
            onChange={(value) => setDraft({ ...draft, detail: value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !imeComposing(event.nativeEvent)) add();
            }}
            placeholder={t("teamMemory.detailPlaceholder")}
            aria-label={t("teamMemory.detailLabel")}
            className="mt-2 w-full"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <BuiButton variant="primary" size="sm"
              onClick={add}
              disabled={busyId !== null || !draft.name.trim() || !draft.detail.trim()}
            >
              {busyId === "new" ? t("teamMemory.adding") : t("teamMemory.add")}
            </BuiButton>
            <BuiButton size="sm" disabled={busyId === "new"} onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </BuiButton>
          </div>
        </div>
      ) : (
        <BuiButton size="sm"
          onClick={() => setAdding(true)}
        >
          <Plus size={13} /> {t("teamMemory.addEntry")}
        </BuiButton>
      )}
    </BuiModal>
    {confirmation}
  </>;
}
