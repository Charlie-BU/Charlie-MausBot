import { BuiButton, BuiCheckbox, BuiDropdown, BuiModal, BuiProgress, BuiSkeleton, BuiSwitch } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Folder, FolderOpen, MoreHorizontal } from "lucide-react";
import type { CloudFilesBridge, CloudFilesDisk, CloudFilesState, FolderCheck, SharedFolder } from "../../electron/cloud-sync.mjs";
import { cn } from "@/lib/cn";
import { cloudFilesBridge, useCloudFiles } from "@/lib/cloud-files";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStore } from "@/state/store";
import { ConfirmDialog } from "./ConfirmDialog";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageHeader } from "./ToolPageShell";

const REFUSAL: Record<string, LocaleKey> = {
  "too-broad": "files.refusal.tooBroad", "app-data": "files.refusal.appData", "already-shared": "files.refusal.alreadyShared",
  "not-a-folder": "files.refusal.notAFolder", private: "files.refusal.private",
};
const SETTINGS = { type: "toggleAppSettings", open: true, section: "cloudAccount" } as const;
type Run = (action: () => Promise<CloudFilesState | void>) => Promise<void>;
type Ask = { kind: "share"; check: FolderCheck } | { kind: "stop"; folder: SharedFolder } | { kind: "suggest"; checks: FolderCheck[]; chosen: string[] };

const count = (value: number) => new Intl.NumberFormat(activeLocale()).format(value);
const formatBytes = (value: number) => {
  const power = value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : 1;
  return `${new Intl.NumberFormat(activeLocale(), { maximumFractionDigits: power === 3 ? 1 : 0 }).format(value / 1024 ** power)} ${["", "KB", "MB", "GB"][power]}`;
};

export function folderSize(check: FolderCheck): string {
  const files = check.partial ? t("files.countMore", { count: count(check.files) })
    : check.files === 1 ? t("files.countOne") : t("files.count", { count: count(check.files) });
  return `${files} · ${formatBytes(check.bytes)}`;
}

export function refusalText(refusal: string, listed = false): string {
  return t(listed && refusal === "not-a-folder" ? "files.refusal.notAFolderListed" : REFUSAL[refusal] ?? "files.refusal.other");
}

/** A bot's change that met one of the person's is said for a week: theirs kept, the bot's beside it. */
const KEPT_SHOWN_MS = 7 * 24 * 60 * 60_000;

export function folderStatus(folder: SharedFolder, now = Date.now()): string {
  const kept = folder.kept?.[0];
  if (kept && now - kept.at < KEPT_SHOWN_MS && (folder.status === "synced" || folder.status === "copying")) return t("files.status.keptBoth", { file: kept.path, copy: kept.beside });
  if (folder.status === "copying") return t("files.status.copying", { done: count(folder.done), files: count(folder.files) });
  if (folder.status === "confirm-deletes") return t(folder.pendingDeletes === 1 ? "files.status.deletesOne" : "files.status.deletes", { count: count(folder.pendingDeletes) });
  if (folder.status === "problem") return folder.problem || t("files.status.problem");
  return t(folder.status === "waiting" ? "files.status.waiting" : folder.status === "missing" ? "files.status.missing" : "files.status.synced");
}

// Electron wraps what main threw: "Error invoking remote method 'files:share': Error: …". One line of it, no stack.
export function failureText(error: unknown): string {
  const message = (error instanceof Error ? error.message : String(error ?? "")).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
  const line = message.split("\n")[0]!.trim();
  return line ? t("files.failedWith", { reason: line }) : t("files.failed");
}

/** Security: main decides every path; this page shows main's state and passes the person's choices (tokens, folder ids). */
export function FilesView() {
  const { dispatch } = useStore();
  const bridge = cloudFilesBridge();
  return <ToolPage label={t("files.title")}>
    <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })}>
      <h1 className={TOOL_PAGE_TITLE}>{t("files.title")}</h1>
    </ToolPageHeader>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-7 px-4 py-6 sm:px-6">
        {bridge ? <FilesPage bridge={bridge} /> : <Unavailable />}
      </div>
    </div>
  </ToolPage>;
}

function Unavailable() {
  const { dispatch } = useStore();
  return <div className="flex flex-col items-start gap-3">
    <p className="text-[14px] text-bui-ink">{t("files.unavailable")}</p>
    <BuiButton onClick={() => dispatch(SETTINGS)}>{t("files.openSettings")}</BuiButton>
  </div>;
}

function FilesPage({ bridge }: { bridge: CloudFilesBridge }) {
  const { state: app, dispatch } = useStore();
  const [state, setState] = useCloudFiles(bridge);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const suggest = app.filesSuggest;
  const ready = state !== null && state.phase !== "unavailable";
  useEffect(() => {
    if (!ready || !suggest) return;
    let live = true;
    void bridge.checkFolders(suggest).then((checks) => {
      if (live && checks.length) setAsk({ kind: "suggest", checks, chosen: checks.filter((check) => !check.refusal).map((check) => check.token) });
    }).catch((error: unknown) => { if (live) setFailed(failureText(error)); });
    return () => { live = false; };
  }, [bridge, suggest, ready]);
  const run: Run = async (action) => {
    setBusy(true);
    setFailed(null);
    try { const next = await action(); if (next) setState(next); }
    catch (error) { setFailed(failureText(error)); }
    finally { setBusy(false); }
  };
  const close = () => setAsk(null);
  const share = (tokens: string[]) => { close(); void run(async () => { let next: CloudFilesState | undefined; for (const token of tokens) next = await bridge.share(token); return next; }); };
  const moreSpace = () => void run(() => bridge.moreSpace());
  if (!state) return <BuiSkeleton label={t("files.loading")} />;
  if (state.phase === "unavailable") return <Unavailable />;
  return <>
    {(state.phase === "offline" || state.phase === "asleep") && <p role="status" data-files-phase={state.phase} className="rounded-bui-card border border-bui-line bg-bui-surface px-4 py-3 text-[13px] text-bui-muted">{t(state.phase === "asleep" ? "files.asleep" : "files.offline")}</p>}
    {state.phase === "signed-out" && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-bui-card border border-bui-line bg-bui-surface px-4 py-3">
      <p className="text-[13px] text-bui-ink">{t("files.signedOut")}</p>
      <BuiButton onClick={() => dispatch(SETTINGS)}>{t("files.openSettings")}</BuiButton>
    </div>}
    {failed && <p role="alert" className="text-[13px] text-bui-danger">{failed}</p>}
    <section aria-labelledby="files-shared" className="flex flex-col gap-3">
      <div>
        <h2 id="files-shared" className="text-[15px] font-medium text-bui-ink">{t("files.shared.title")}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-bui-muted">{t("files.shared.help")}</p>
      </div>
      {state.shared.length > 0
        ? <ul className="flex flex-col divide-y divide-bui-soft rounded-bui-card border border-bui-line bg-bui-surface">
          {state.shared.map((folder) => <FolderRow key={folder.id} folder={folder} bridge={bridge} busy={busy} run={run} onStop={() => setAsk({ kind: "stop", folder })} />)}
        </ul>
        : <p className="rounded-bui-card border border-dashed border-bui-line px-4 py-6 text-center text-[13px] text-bui-muted">{t("files.empty")}</p>}
      <BuiButton variant="primary" disabled={busy} className="self-start"
        onClick={() => void run(async () => { const check = await bridge.pickFolder(); if (check) setAsk({ kind: "share", check }); })}>{t("files.add")}</BuiButton>
      {state.disk && <Storage disk={state.disk} busy={busy} onMore={moreSpace} />}
    </section>
    <section aria-labelledby="files-outputs" className="flex flex-col gap-3">
      <h2 id="files-outputs" className="text-[15px] font-medium text-bui-ink">{t("files.outputs.title")}</h2>
      <div className="flex flex-col items-start gap-3 rounded-bui-card border border-bui-line bg-bui-surface p-4">
        <div className="flex w-full items-start justify-between gap-4">
          <div className="min-w-0">
            <p id="files-outputs-switch" className="text-[14px] text-bui-ink">{t("files.outputs.switch")}</p>
            <p className="mt-1 text-[12px] text-bui-muted">{t("files.outputs.help")}</p>
          </div>
          <BuiSwitch checked={state.outputs.enabled} disabled={busy} aria-labelledby="files-outputs-switch"
            onClick={() => void run(() => bridge.setOutputs(!state.outputs.enabled))} />
        </div>
        {state.outputs.problem && <p className="text-[12px] text-bui-danger">{state.outputs.problem}</p>}
        {state.outputs.enabled && <BuiButton onClick={() => void run(() => bridge.open({ outputs: true }))}>{t("files.outputs.open")}</BuiButton>}
      </div>
    </section>
    {ask?.kind === "share" && (ask.check.refusal
      ? <FilesDialog label={refusalText(ask.check.refusal)} onClose={close}
        actions={<BuiButton variant="primary" data-autofocus="" onClick={close}>{t("files.ok")}</BuiButton>} />
      : <ConfirmDialog open tone="neutral" icon={<FolderOpen size={18} />} title={t("files.share.title", { name: ask.check.name })}
        body={t("files.share.body", { size: folderSize(ask.check) })} confirmLabel={t("files.share.confirm")}
        onCancel={close} onConfirm={() => share([ask.check.token])} />)}
    <OverlayPresence>{ask?.kind === "stop" && <ConfirmDialog open title={t("files.stop.title", { name: ask.folder.name })} body={t("files.stop.body")}
      confirmLabel={t("files.stop")} onCancel={close} onConfirm={() => { close(); void run(() => bridge.stopSharing(ask.folder.id)); }} />}</OverlayPresence>
    {ask?.kind === "suggest" && <FilesDialog label={t("files.suggest.title")} onClose={close} actions={<>
      <BuiButton data-autofocus="" onClick={close}>{t("files.cancel")}</BuiButton>
      <BuiButton variant="primary" disabled={!ask.chosen.length} onClick={() => share(ask.chosen)}>{t("files.share.confirm")}</BuiButton>
    </>}>
      <p className="mt-1.5 text-[13px] leading-relaxed text-bui-muted">{t("files.suggest.body")}</p>
      <ul className="mt-3 flex max-h-72 flex-col gap-1 overflow-y-auto">
        {ask.checks.map((check, index) => <li key={`${index}:${check.pcPath}`}>
          <label className={cn("flex items-start gap-3 rounded-bui-control px-2 py-2", check.refusal && "opacity-50")}>
            <BuiCheckbox className="mt-1" disabled={Boolean(check.refusal)} checked={!check.refusal && ask.chosen.includes(check.token)}
              onChange={(event) => setAsk({ ...ask, chosen: event.target.checked ? [...ask.chosen, check.token] : ask.chosen.filter((token) => token !== check.token) })} />
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[14px] text-bui-ink" data-hint-truncated="" data-bui-hint={check.pcPath}>{check.name}</span>
              <span className="text-[12px] text-bui-muted">{check.refusal ? refusalText(check.refusal, true) : folderSize(check)}</span>
            </span>
          </label>
        </li>)}
      </ul>
    </FilesDialog>}
  </>;
}

function FolderRow({ folder, bridge, busy, run, onStop }: { folder: SharedFolder; bridge: CloudFilesBridge; busy: boolean; run: Run; onStop: () => void }) {
  const button = (label: string, action: () => void, primary = false) =>
    <BuiButton variant={primary ? "primary" : "default"} size="sm" disabled={busy} onClick={action}>{label}</BuiButton>;
  const actions = folder.status === "waiting" ? button(t("files.moreSpace"), () => void run(() => bridge.moreSpace()))
    : folder.status === "confirm-deletes" ? <>
      {button(t("files.deletes.remove"), () => void run(() => bridge.answerDeletes(folder.id, true)))}
      {button(t("files.deletes.keep"), () => void run(() => bridge.answerDeletes(folder.id, false)))}
    </>
    : folder.status === "missing" ? <>
      {button(t("files.locate"), () => void run(() => bridge.locate(folder.id)), true)}
      {button(t("files.stop"), onStop)}
    </> : null;
  return <li data-files-folder={folder.status} className="flex items-start gap-3 px-4 py-3">
    <Folder size={18} className="mt-0.5 shrink-0 text-bui-muted" />
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-[14px] text-bui-ink" data-hint-truncated="" data-bui-hint={folder.pcPath}>{folder.name}</span>
      <span className={cn("text-[12px]", folder.status === "problem" || folder.status === "missing" ? "text-bui-danger" : "text-bui-muted")}>{folderStatus(folder)}</span>
      {actions && <div className="mt-1.5 flex flex-wrap gap-2">{actions}</div>}
    </div>
    <FolderMenu name={folder.name} busy={busy} onOpen={() => void run(() => bridge.open({ folderId: folder.id }))} onStop={onStop} />
  </li>;
}

function FolderMenu({ name, busy, onOpen, onStop }: { name: string; busy: boolean; onOpen: () => void; onStop: () => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = t("files.more", { name });
  const item = (label: string, action: () => void, danger = false) => <BuiButton data-glide-row="" variant="ghost" role="menuitem" disabled={busy}
    className={danger ? "bui-menu-item text-bui-danger" : "bui-menu-item"} onClick={() => { setOpen(false); trigger.current?.focus({ preventScroll: true }); action(); }}>{label}</BuiButton>;
  return (
    <BuiDropdown open={open} onOpenChange={setOpen} menuWidth={220} menuLabel={label} menu={<>
      {item(t("files.openHere"), onOpen)}
      {item(t("files.stop"), onStop, true)}
    </>}>
      <BuiButton variant="ghost" size="sm" ref={trigger} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} icon={<MoreHorizontal size={16} />} />
    </BuiDropdown>
  );
}

function Storage({ disk, busy, onMore }: { disk: CloudFilesDisk; busy: boolean; onMore: () => void }) {
  const percent = disk.totalBytes > 0 ? Math.min(100, Math.round((disk.usedBytes / disk.totalBytes) * 100)) : 0;
  const label = t("files.storage", { used: formatBytes(disk.usedBytes), total: formatBytes(disk.totalBytes) });
  return <div className="bui-storage" data-warn={disk.warn || undefined}>
    <span className="text-[12px] text-bui-muted">{label}</span>
    <BuiProgress value={percent} label={label} />
    {disk.warn && <div className="flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-bui-warning">{t("files.almostFull")}</span>
      <BuiButton size="sm" disabled={busy} onClick={onMore}>{t("files.moreSpace")}</BuiButton>
    </div>}
  </div>;
}

function FilesDialog({ label, children, actions, onClose }: { label: string; children?: ReactNode; actions: ReactNode; onClose: () => void }) {
  return (
    <BuiModal open title={label} closable={false} onClose={onClose} layout="confirm" footer={actions}>
      {children}
    </BuiModal>
  );
}
