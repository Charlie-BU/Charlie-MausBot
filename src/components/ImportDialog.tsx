import { BuiAlert, BuiBadge, BuiButton, BuiField, BuiFileUpload, BuiIconButton, BuiInput, BuiListRow, BuiModal, GlideMenu } from "@/beautiful";
import { useOverlayPhase } from "@/components/ModalPresence";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FolderOpen, Trash2 } from "lucide-react";

import type { TeamTemplate, TemplateDetails } from "../../shared/share-card";
import { t } from "@/lib/i18n";
import { relativeTime } from "@/lib/memory";
import { addImport, addedLine, folderFiles, previewImport, removeTeamTemplate, teamTemplates, type ImportSource } from "@/lib/template-share";
import { useStore } from "@/state/store";
import { TemplateDetailsBody, useTeamTemplatesOwner } from "./TemplateCard";

/** "From Acme's templates": each one's name, kind, who added it and when; opening one previews it, and its owner or an
 * admin can remove it. */
function TeamTemplateList({ team, onOpen, disabled }: { team: string; onOpen: (slug: string) => void; disabled: boolean }) {
  const [templates, setTemplates] = useState<TeamTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const headingId = useId();
  useEffect(() => {
    let live = true;
    teamTemplates().then((answer) => { if (live) setTemplates(answer.templates); }, () => { if (live) setTemplates([]); });
    return () => { live = false; };
  }, []);
  const remove = async (slug: string) => {
    setRemoving(slug);
    setError("");
    try {
      await removeTeamTemplate(slug);
      setTemplates((current) => (current ?? []).filter((one) => one.slug !== slug));
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      setRemoving(null);
    }
  };
  if (!templates?.length) return null;
  return (
    <section aria-labelledby={headingId} data-team-templates className="mt-4">
      <h3 id={headingId} dir="auto" className="text-[13px] font-medium text-bui-ink">{t("templateImport.fromTeam", { team })}</h3>
      <GlideMenu role="list" aria-labelledby={headingId} className="mt-1.5 flex flex-col">
        {templates.map((one) => (
          <div role="listitem" key={one.slug} data-team-template={one.slug} className="flex min-w-0 items-center gap-1">
            <BuiListRow className="min-w-0 flex-1" onClick={() => onOpen(one.slug)} disabled={disabled || removing !== null}
              title={one.name} tooltip={one.name} trailing={<BuiBadge>{t(one.scope === "bot" ? "templateImport.kindBot" : "templateImport.kindDepartment")}</BuiBadge>}
              description={one.addedBy ? t("templateImport.addedBy", { name: one.addedBy, when: relativeTime(one.addedAt) }) : t("templateImport.addedAt", { when: relativeTime(one.addedAt) })} />
            <BuiIconButton onClick={() => void remove(one.slug)} disabled={disabled || removing !== null}
              loading={removing === one.slug} label={t("templateImport.remove", { name: one.name })}
              icon={<Trash2 size={14} aria-hidden />} className="shrink-0 text-bui-muted hover:text-bui-danger" />
          </div>
        ))}
      </GlideMenu>
      {error && <BuiAlert type="error" content={error} className="mt-1.5" />}
    </section>
  );
}

/** Import: paste a GitHub link or choose a folder, see what it brings, then Add. `onAdded` gets the line to show. */
export function ImportDialog({ initialUrl, onClose, onAdded }: { initialUrl?: string; onClose: () => void; onAdded: (line: string) => void }) {
  const open = useOverlayPhase() !== "out";
  const { dispatch } = useStore();
  const [url, setUrl] = useState(initialUrl ?? "");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [details, setDetails] = useState<TemplateDetails | null>(null);
  const [busy, setBusy] = useState<"link" | "folder" | "team" | "add" | null>(null);
  const [error, setError] = useState("");
  const request = useRef(0);
  const pick = window.ogb?.remoteClient?.active ? undefined : window.ogb?.pickFolder;
  const team = useTeamTemplatesOwner();

  const preview = useCallback(async (kind: "link" | "folder" | "team", resolve: () => ImportSource | Promise<ImportSource | null>) => {
    const id = ++request.current;
    setBusy(kind);
    setError("");
    try {
      const next = await resolve();
      if (!next || request.current !== id) return;
      const result = await previewImport(next);
      if (request.current !== id) return;
      setDetails(result);
      setSource(next);
    } catch (cause) {
      if (request.current === id) setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      if (request.current === id) setBusy(null);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setBusy(null);
    setDetails(null);
    setSource(null);
    setUrl(initialUrl ?? "");
    setError("");
    const link = initialUrl?.trim();
    if (link) void preview("link", () => ({ url: link }));
    return () => { request.current++; };
  }, [initialUrl, open, preview]);

  const add = async () => {
    if (!source || busy) return;
    setBusy("add");
    setError("");
    try {
      onAdded(addedLine(await addImport(source, dispatch)));
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      setBusy(null);
    }
  };

  const back = () => { setDetails(null); setSource(null); setError(""); };
  const folderLabel = t("templateImport.chooseFolder");

  return (
    <BuiModal open={open} animateResize closeLabel={t("common.close")} title={details ? details.name : t("templateImport.title")} onClose={() => { if (busy !== "add") onClose(); }}
      footer={details ? <>
        <BuiButton onClick={back} disabled={busy !== null}>{t("templateImport.back")}</BuiButton>
        <BuiButton data-import-add variant="primary" loading={busy === "add"} onClick={() => void add()} disabled={busy !== null}>
          {t(busy === "add" ? "templateImport.adding" : "templateImport.add")}
        </BuiButton>
      </> : <BuiButton onClick={onClose}>{t("common.cancel")}</BuiButton>}>
      {details ? <TemplateDetailsBody details={details} /> : (
        <form data-import-form onSubmit={(event) => {
          event.preventDefault();
          if (!busy && url.trim()) void preview("link", () => ({ url: url.trim() }));
        }}>
          <BuiField label={t("templateImport.linkLabel")}>{(field) => (
            <div className="flex min-w-0 items-center gap-2">
              <BuiInput {...field} dir="auto" autoFocus value={url} onChange={setUrl}
                readOnly={busy !== null} inputMode="url" spellCheck={false} className="min-w-0 flex-1" />
              <BuiButton htmlType="submit" variant="primary" disabled={!url.trim() || busy !== null} loading={busy === "link"}>
                {t("templateImport.open")}
              </BuiButton>
            </div>
          )}</BuiField>
          <div data-import-folder className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-bui-muted">
            <span>{t("templateImport.or")}</span>
            {pick ? (
              <BuiButton size="sm" icon={<FolderOpen size={14} aria-hidden />} disabled={busy !== null}
                loading={busy === "folder"} onClick={() => void preview("folder", async () => {
                  const path = await pick();
                  return path ? { path } : null;
                })}>{folderLabel}</BuiButton>
            ) : (
              <BuiFileUpload compact directory files={[]} disabled={busy !== null} label={folderLabel} icon={<FolderOpen size={14} aria-hidden />}
                onChange={(picked) => void preview("folder", async () => ({ files: await folderFiles(picked.map(({ file }) => file)) }))} />
            )}
          </div>
          {team && <TeamTemplateList team={team} disabled={busy !== null} onOpen={(slug) => void preview("team", () => ({ library: slug }))} />}
        </form>
      )}
      {error && <BuiAlert type="error" className="mt-3" content={error} />}
    </BuiModal>
  );
}
