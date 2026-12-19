import { BuiAction, BuiButton, BuiModal, BuiProgress, BuiSkeleton, BuiTextField } from "@/beautiful";
import { useConfirmation } from "../useConfirmation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { Download, FileText, Folder, FolderPlus, Image as ImageIcon, Pencil, Trash2, Upload } from "lucide-react";

import type { TeamFileView, TeamFilesListing, TeamFilesRefusal } from "../../../shared/team-files";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { relativeTime } from "@/lib/memory";
import type { LocaleKey } from "@/locales";
import { api, ApiError } from "@/state/api";
import { useStore } from "@/state/store";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageActions, ToolPageHeader } from "../ToolPageShell";

// Team files: the Team Cloud's one shared folder (server/routes/team-files.ts), for every teammate and bot. A folder list
// with breadcrumbs, upload by button or drop, new folder, download, rename, delete (an admin anything, a member what they
// uploaded), a preview of text and pictures, who changed each file last, and the space used.

const BASE = "/api/team-files";
const PREVIEW_MAX_BYTES = 1024 * 1024;
const TEXT = new Set(["txt", "md", "markdown", "csv", "tsv", "json", "log"]);
const PICTURE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const REFUSALS: Partial<Record<TeamFilesRefusal, LocaleKey>> = {
  exists: "teamFiles.error.exists", forbidden: "teamFiles.error.forbidden", not_found: "teamFiles.error.notFound",
  bad_path: "teamFiles.error.badName", link: "teamFiles.error.badName",
};

const extension = (name: string) => (name.includes(".") ? name.split(".").at(-1)!.toLowerCase() : "");
export const previewKind = (name: string): "text" | "picture" | null => (TEXT.has(extension(name)) ? "text" : PICTURE.has(extension(name)) ? "picture" : null);
export const fileUrl = (path: string, download = false) => `${BASE}/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;
const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

export function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${unit === 0 ? value : value < 10 ? Number(value.toFixed(1)) : Math.round(value)} ${units[unit]}`;
}

/** "Changed by Mira with Payroll · 2 hr ago", from the last recorded change. */
export function changedLine(entry: Pick<TeamFileView, "last">, now = Date.now()): string | null {
  const last = entry.last;
  if (!last) return null;
  const person = last.person || t("teamFiles.someone"), when = relativeTime(last.at, now);
  if (last.action === "uploaded") return t("teamFiles.uploaded", { person, when });
  if (last.action === "folder") return t("teamFiles.made", { person, when });
  if (last.bot) return last.person ? t("teamFiles.changedWith", { person, bot: last.bot, when }) : t("teamFiles.changedBy", { person: last.bot, when });
  return t("teamFiles.changedBy", { person, when });
}

/** The words for a refusal the routes answered with, in the person's language. */
export function refusalText(error: unknown, limits: { uploadMax: number; cap: number }): string {
  const body = error instanceof ApiError ? error.body : (error as { body?: Record<string, unknown> } | null)?.body;
  const code = typeof body?.code === "string" ? body.code as TeamFilesRefusal : null;
  if (code === "too_large") return t("teamFiles.error.tooLarge", { mb: Math.round(limits.uploadMax / 1024 ** 2) });
  if (code === "full") return t("teamFiles.error.full", { gb: Math.round(limits.cap / 1024 ** 3) });
  return t((code && REFUSALS[code]) || "teamFiles.error.failed");
}

/** One file up, the bytes as the request body. */
async function uploadFile(folder: string, file: File): Promise<void> {
  const res = await fetch(`${BASE}/file?path=${encodeURIComponent(folder)}&name=${encodeURIComponent(file.name)}`, {
    method: "PUT", body: file, headers: { "content-type": "application/octet-stream" },
  });
  if (!res.ok) throw new ApiError(`${res.status}`, res.status, await res.json().catch(() => ({})));
}

type Editing = { kind: "folder" } | { kind: "rename"; entry: TeamFileView } | null;
function TeamFilePreview({ entry, close }: { entry: TeamFileView; close: () => void }) {
  const kind = previewKind(entry.name);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const tooLarge = entry.size > PREVIEW_MAX_BYTES;
  useEffect(() => {
    if (kind !== "text" || tooLarge) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const response = await fetch(fileUrl(entry.path), { signal });
        if (!response.ok) { if (!signal.aborted) setFailed(true); return; }
        const raw = await response.text();
        if (!signal.aborted) setText(raw);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [kind, tooLarge, entry.path, attempt]);

  return (
    <BuiModal open title={<span title={entry.name} className="block truncate">{entry.name}</span>} className="bui-team-file"
      closeLabel={t("teamFiles.closePreview")} onClose={close} width="min(780px, 100%)"
      footer={<a className="bui-press bui-press-link inline-flex items-center gap-2" href={fileUrl(entry.path, true)} download={entry.name}>
        <Download size={15} aria-hidden="true" />{t("teamFiles.download")}
      </a>}>
      {failed ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center text-[13px] text-bui-muted">
          {t("teamFiles.previewFailed")}
          <BuiButton size="sm" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{t("common.tryAgain")}</BuiButton>
        </div>
      ) : kind === "picture" ? (
        <img key={attempt} src={fileUrl(entry.path)} onError={() => setFailed(true)} alt={entry.name} className="mx-auto max-h-[60dvh] max-w-full rounded-bui-control" />
      ) : !kind || tooLarge ? (
        <p className="text-[13px] text-bui-muted">{t(!kind ? "teamFiles.noPreview" : "teamFiles.previewTooLarge")}</p>
      ) : text === null ? (
        <BuiSkeleton label={t("files.loading")} />
      ) : (
        <pre data-team-file-preview="" className="whitespace-pre-wrap break-words rounded-bui-control bg-bui-inset p-3 font-mono text-[13px] leading-relaxed text-bui-ink">{text}</pre>
      )}
    </BuiModal>
  );
}

export function TeamFilesPage() {
  const { state, dispatch } = useStore();
  const [folder, setFolder] = useState("");
  const [listing, setListing] = useState<TeamFilesListing | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<TeamFileView | null>(null);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const { ask, confirmation } = useConfirmation();
  const back = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const loading = useRef<AbortController | null>(null);
  const limits = { uploadMax: listing?.uploadMax ?? 100 * 1024 ** 2, cap: listing?.cap ?? 5 * 1024 ** 3 };

  const navigate = (path: string) => {
    setPreview(null);
    setEditing(null);
    if (folder === path) return;
    loading.current?.abort();
    setFailed(false);
    setProblem(null);
    setListing(null);
    setFolder(path);
  };

  const load = useCallback(async (path: string) => {
    loading.current?.abort();
    const controller = new AbortController();
    loading.current = controller;
    try {
      const answer = await api<TeamFilesListing>(`${BASE}?path=${encodeURIComponent(path)}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setListing(answer);
      setFailed(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      // A folder someone removed meanwhile: back to the top.
      if (path && error instanceof ApiError && error.status === 404) { setListing(null); setEditing(null); setPreview(null); setFolder(""); return; }
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(folder); }, [folder, load, revision]);
  useEffect(() => () => loading.current?.abort(), []);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);

  const act = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
      return true;
    } catch (error) {
      setProblem(refusalText(error, limits));
      return false;
    } finally {
      setRevision(n => n + 1);
    }
  };
  const upload = (files: readonly File[]) => act(async () => {
    try {
      for (const file of files) {
        setUploading(file.name);
        await uploadFile(folder, file);
      }
    } finally {
      setUploading(null);
    }
  });
  const submitName = async () => {
    const wanted = name.trim();
    if (!wanted || !editing || saving) return;
    setSaving(true);
    const success = await act(() => editing.kind === "folder"
      ? api(`${BASE}/folder`, { method: "POST", body: JSON.stringify({ path: join(folder, wanted) }) })
      : api(`${BASE}/rename`, { method: "POST", body: JSON.stringify({ from: editing.entry.path, to: join(folder, wanted) }) }));
    if (success) setEditing(current => current === editing ? null : current);
    setSaving(false);
  };
  const remove = async (entry: TeamFileView) => {
    if (!await ask({ title: t("teamFiles.delete"), body: t("teamFiles.deleteConfirm", { name: entry.name }), confirmLabel: t("teamFiles.delete") })) return;
    await act(() => api(`${BASE}/delete`, { method: "POST", body: JSON.stringify({ path: entry.path }) }));
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length && uploading === null) void upload(files);
  };
  const usage = listing ? t("teamFiles.used", { used: formatSize(listing.used), cap: formatSize(listing.cap) }) : "";
  const crumbs = folder ? folder.split("/") : [];
  const team = state.config?.team?.name ?? "";

  return (
    <ToolPage label={t("teamFiles.title")}>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })} backRef={back}>
        <h1 className={TOOL_PAGE_TITLE}>{t("teamFiles.title")}</h1>
        <ToolPageActions>
          <BuiButton size="sm" disabled={saving} onClick={() => { setProblem(null); setName(""); setEditing({ kind: "folder" }); }}><FolderPlus size={15} />{t("teamFiles.newFolder")}</BuiButton>
          <BuiButton variant="primary" size="sm" disabled={uploading !== null} onClick={() => picker.current?.click()}><Upload size={15} />{t("teamFiles.upload")}</BuiButton>
          <input ref={picker} type="file" multiple hidden data-testid="team-files-picker" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; if (files.length && uploading === null) void upload(files); }} />
        </ToolPageActions>
      </ToolPageHeader>
      <div
        className={cn("relative min-h-0 flex-1 overflow-y-auto", dragging && "bg-bui-tint")}
        data-team-files={listing ? listing.entries.length : "loading"}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
          {team && <p className="mb-3 text-[13px] text-bui-muted">{t("teamFiles.intro", { team })}</p>}
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <nav aria-label={t("teamFiles.title")} className="flex max-w-full flex-wrap items-center gap-1 text-[13px] font-medium">
              <BuiAction kind="inline" className="px-1" aria-current={!folder ? "page" : undefined} onClick={() => navigate("")}>{t("teamFiles.title")}</BuiAction>
              {crumbs.map((part, index) => (
                <span key={index} className="flex min-w-0 max-w-full items-center gap-1">
                  <span className="text-bui-muted">/</span>
                  <BuiAction kind="inline" aria-current={index === crumbs.length - 1 ? "page" : undefined} className="min-w-0 truncate px-1" title={part}
                    onClick={() => navigate(crumbs.slice(0, index + 1).join("/"))}>{part}</BuiAction>
                </span>
              ))}
            </nav>
            {listing && (
              <div data-team-files-used={`${listing.used}/${listing.cap}`} className="flex flex-wrap items-center gap-3 text-[12px] text-bui-muted">
                <span className="w-24 max-w-full"><BuiProgress label={usage} value={listing.used} max={Math.max(1, listing.cap)} /></span>
                {usage}
              </div>
            )}
          </div>
          {uploading && <p role="status" className="mb-2 text-[13px] text-bui-muted">{t("teamFiles.uploading", { name: uploading })}</p>}
          {problem && <p role="alert" className="mb-2 text-[13px] text-bui-danger">{problem}</p>}
          {editing && (
            <form className="mb-3 flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void submitName(); }}>
              <BuiTextField key={editing.kind === "folder" ? "" : editing.entry.path} disabled={saving} autoFocus aria-label={t(editing.kind === "folder" ? "teamFiles.folderName" : "teamFiles.newName")} className="min-w-36 flex-1" value={name} onChange={(event) => setName(event.target.value)} />
              <BuiButton variant="primary" size="sm" htmlType="submit" loading={saving} disabled={!name.trim()}>{t(editing.kind === "folder" ? "teamFiles.create" : "teamFiles.save")}</BuiButton>
              <BuiButton size="sm" disabled={saving} onClick={() => { setProblem(null); setEditing(null); }}>{t("common.cancel")}</BuiButton>
            </form>
          )}
          {dragging && <p className="mb-2 text-center text-[13px] text-bui-link">{t("teamFiles.drop")}</p>}
          {failed ? (
            <section role="alert" className="px-6 py-16 text-center">
              <p className="text-[14px] text-bui-muted">{t("teamFiles.loadFailed")}</p>
              <BuiButton size="sm" className="mt-4" onClick={() => void load(folder)}>{t("common.tryAgain")}</BuiButton>
            </section>
          ) : listing && listing.entries.length === 0 ? (
            <section aria-label={t("teamFiles.empty.title")} className="rounded-bui-card border border-dashed border-bui-line px-6 py-12 text-center">
              <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-bui-window bg-bui-tint text-bui-link"><Folder size={20} /></div>
              <h2 className="text-[16px] font-semibold text-bui-ink">{t("teamFiles.empty.title")}</h2>
              <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-bui-muted">{t("teamFiles.empty.body")}</p>
            </section>
          ) : listing ? (
            <ul aria-label={t("teamFiles.title")} className="divide-y divide-bui-soft overflow-hidden rounded-bui-card border border-bui-line bg-bui-surface">
              {listing.entries.map((entry) => {
                const line = changedLine(entry);
                const Icon = entry.kind === "folder" ? Folder : previewKind(entry.name) === "picture" ? ImageIcon : FileText;
                return (
                  <li key={entry.path} data-team-file={entry.path} className="flex items-center gap-1 px-2 py-2 transition-colors hover:bg-bui-hover sm:gap-2 sm:px-3">
                    <Icon size={18} className={cn("me-1 shrink-0", entry.kind === "folder" ? "text-bui-link" : "text-bui-muted")} aria-hidden />
                    <BuiAction kind="custom" className="min-w-0 flex-1 text-start" title={entry.name} aria-label={t("teamFiles.open", { name: entry.name })} onClick={() => entry.kind === "folder" ? navigate(entry.path) : setPreview(entry)}>
                      <span className="block truncate text-[13px] font-medium text-bui-ink">{entry.name}</span>
                      <span className="block truncate text-[12px] text-bui-muted">{[entry.kind === "file" ? formatSize(entry.size) : "", line].filter(Boolean).join(" · ")}</span>
                    </BuiAction>
                    {entry.kind === "file" && <a className="bui-press bui-press-icon hover:bg-bui-inset hover:text-bui-ink" href={fileUrl(entry.path, true)} download={entry.name} aria-label={t("teamFiles.download")} title={t("teamFiles.download")}><Download size={15} /></a>}
                    {entry.canDelete && <BuiAction kind="icon" aria-label={t("teamFiles.rename")} title={t("teamFiles.rename")} disabled={saving} onClick={() => { setProblem(null); setName(entry.name); setEditing({ kind: "rename", entry }); }}><Pencil size={15} /></BuiAction>}
                    {entry.canDelete && <BuiAction kind="icon" className="hover:text-bui-danger" aria-label={t("teamFiles.delete")} title={t("teamFiles.delete")} onClick={() => void remove(entry)}><Trash2 size={15} /></BuiAction>}
                  </li>
                );
              })}
            </ul>
          ) : <BuiSkeleton label={t("files.loading")} />}
        </div>
      </div>
      {preview && <TeamFilePreview key={preview.path} entry={preview} close={() => setPreview(null)} />}
      {confirmation}
    </ToolPage>
  );
}
