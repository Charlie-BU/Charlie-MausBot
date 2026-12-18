import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BuiAlert,
  BuiBadge,
  BuiButton,
  BuiCard,
  BuiDisclosure,
  BuiFileUpload,
  BuiTextArea,
  buiToast,
  IconCheck,
  IconCopy,
  type BuiUploadFile,
} from "@/beautiful";
import { copyText } from "@/lib/copy-text";
import {
  foundExports,
  grokErrorText,
  lookForGrokBot,
  NOTHING_FOUND,
  previewGrokMove,
  runGrokMove,
  type GrokLook,
  type GrokPreview,
  type GrokReport,
} from "@/lib/grok-move";
import { t } from "@/lib/i18n";
import { localSetupImport } from "@/lib/setup-import";
import { api, useStore } from "@/state/store";
import {
  GROK_EXPORT_MAX_CHARS,
  GROK_EXPORT_PROMPT,
  parseGrokExport,
  type GrokBot,
} from "../../../shared/grok-import";
import { SettingsDialog } from "./SettingsDialog";

function BotSummaryCard({
  heading,
  skills,
  routines,
  memories,
  notes,
  skillsOff,
}: {
  heading: string;
  skills: number;
  routines: number;
  memories: number;
  notes: number;
  skillsOff: readonly string[];
}) {
  const counts = [
    [t("grokMove.count.skills"), skills],
    [t("grokMove.count.routines"), routines],
    [t("grokMove.count.memories"), memories],
    [t("grokMove.count.notes"), notes],
  ] as const;

  return (
    <BuiCard size="sm" data-grok-move-bot="">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13.5px] font-semibold">{heading}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {counts
              .filter(([, count]) => count > 0)
              .map(([label, count]) => (
                <BuiBadge key={label} tone="neutral">
                  {label}: {count}
                </BuiBadge>
              ))}
          </div>
        </div>
        {skillsOff.length > 0 && (
          <p className="bui-setting-section-desc">
            {t("grokMove.skillsOff", { names: skillsOff.join(", ") })}
          </p>
        )}
      </div>
    </BuiCard>
  );
}

function buildNotices({
  paused,
  files = null,
  apps,
  moved,
  unreadable,
  failed = [],
}: {
  paused: string | null;
  files?: string | null;
  apps: number;
  moved: readonly string[];
  unreadable: readonly string[];
  failed?: readonly string[];
}): string[] {
  return [
    paused,
    files,
    apps === 1 ? t("grokMove.appsOne") : apps > 1 ? t("grokMove.appsMany", { count: apps }) : null,
    moved.length ? t("grokMove.alreadyHere", { names: moved.join(", ") }) : null,
    unreadable.length ? t("grokMove.unreadable", { names: unreadable.join(", ") }) : null,
    failed.length ? t("grokMove.notAdded", { names: failed.join(", ") }) : null,
  ].filter((line): line is string => line !== null);
}

export function SettingsGrokImportModal({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const local = localSetupImport(state.config?.cloudHome === true);
  const [look, setLook] = useState<GrokLook>(NOTHING_FOUND);
  const [reply, setReply] = useState("");
  const [files, setFiles] = useState<BuiUploadFile[]>([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<GrokPreview | null>(null);
  const [report, setReport] = useState<GrokReport | null>(null);
  const [importing, setImporting] = useState(false);

  const refresh = useCallback(() => {
    if (local) void lookForGrokBot().then(setLook).catch(() => {});
  }, [local]);

  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const found = useMemo(() => foundExports(look.files), [look.files]);

  const openPreview = async (read: () => GrokBot[]) => {
    try {
      const bots = read();
      const servers = await api<{ servers?: Array<{ name: string }> }>("/api/mcp/servers").then(
        (answer) => answer.servers ?? [],
        () => [],
      );
      setPreview(
        previewGrokMove(bots, {
          bots: state.bots,
          servers: new Set(servers.map((server) => server.name)),
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      );
      setError("");
    } catch (cause) {
      setError(grokErrorText(cause));
    }
  };

  const handleFilesChange = (next: BuiUploadFile[]) => {
    setFiles(next);
    const picked = next[0]?.file;
    if (!picked) {
      setError("");
      return;
    }
    if (picked.size > GROK_EXPORT_MAX_CHARS) {
      setError(t("grokMove.error.tooLarge"));
      return;
    }
    void picked.text().then(
      (text) => openPreview(() => parseGrokExport(text)),
      (cause) => setError(grokErrorText(cause)),
    );
  };

  const handleCopyPrompt = async () => {
    const result = await copyText(GROK_EXPORT_PROMPT);
    if (result === "copied") {
      setCopied(true);
      buiToast.success(t("grokMove.copied"));
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      buiToast.error(t("grokMove.copyFailed"));
    }
  };

  const handleImport = async () => {
    if (!preview || importing) return;
    setImporting(true);
    try {
      const done = await runGrokMove(preview, dispatch);
      setReport(done);
      setPreview(null);
    } finally {
      setImporting(false);
    }
  };

  const reset = () => {
    setReport(null);
    setPreview(null);
    setReply("");
    setFiles([]);
    setError("");
    refresh();
  };

  const step = report ? "report" : preview ? "preview" : "start";
  const title = preview ? t("grokMove.previewTitle") : t("settings.bui.grok.title");

  return (
    <SettingsDialog
      title={title}
      onClose={() => {
        if (!importing) onClose();
      }}
      width="min(560px, 94vw)"
      footer={
        report ? (
          <>
            <BuiButton size="sm" data-grok-move-another="" onClick={reset}>
              {t("grokMove.another")}
            </BuiButton>
            <BuiButton variant="primary" size="sm" data-grok-move-done="" onClick={onClose}>
              {t("common.done")}
            </BuiButton>
          </>
        ) : preview ? (
          <>
            <BuiButton size="sm" disabled={importing} onClick={() => setPreview(null)}>
              {t("grokMove.back")}
            </BuiButton>
            <BuiButton
              variant="primary"
              size="sm"
              loading={importing}
              disabled={importing || preview.plans.length === 0}
              data-grok-move-import=""
              onClick={() => void handleImport()}
            >
              {importing ? t("grokMove.importing") : t("grokMove.import")}
            </BuiButton>
          </>
        ) : (
          <>
            <BuiButton size="sm" onClick={onClose}>
              {t("common.cancel")}
            </BuiButton>
            <BuiButton
              variant="primary"
              size="sm"
              data-grok-move-continue=""
              disabled={!reply.trim()}
              onClick={() => void openPreview(() => parseGrokExport(reply))}
            >
              {t("onboarding.continue")}
            </BuiButton>
          </>
        )
      }
    >
      <div key={step} data-grok-move={step} data-grok-move-body="" className="bui-fade-swap flex flex-col gap-3">
        {report ? (
          <>
            {report.bots.map((bot) => (
              <BotSummaryCard
                key={bot.name}
                heading={t("grokMove.isHere", { name: bot.name })}
                {...bot}
              />
            ))}
            {(() => {
              const lines = buildNotices({
                paused: report.bots.some((bot) => bot.routines > 0) ? t("grokMove.pausedReport") : null,
                files: t("grokMove.filesStay"),
                apps: report.bots.reduce((sum, bot) => sum + bot.apps, 0),
                moved: report.moved,
                unreadable: report.unreadable,
                failed: report.failed,
              });
              return lines.length > 0 ? (
                <BuiAlert
                  type={report.failed.length > 0 ? "warning" : "success"}
                  content={
                    <div className="flex flex-col gap-1">
                      {lines.map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                    </div>
                  }
                />
              ) : null;
            })()}
          </>
        ) : preview ? (
          <>
            {preview.plans.map((plan) => (
              <BotSummaryCard
                key={plan.packageId}
                heading={plan.addedAs}
                skills={plan.skills.length}
                routines={plan.routines}
                memories={plan.memories}
                notes={plan.notes}
                skillsOff={plan.skills.filter((skill) => !skill.on).map((skill) => skill.name)}
              />
            ))}
            {(() => {
              const lines = buildNotices({
                paused: preview.plans.some((plan) => plan.routines > 0) ? t("grokMove.pausedPreview") : null,
                apps: preview.plans.reduce((sum, plan) => sum + plan.apps, 0),
                moved: preview.moved,
                unreadable: preview.unreadable,
              });
              return lines.length > 0 ? (
                <BuiAlert
                  type="neutral"
                  content={
                    <div className="flex flex-col gap-1">
                      {lines.map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                    </div>
                  }
                />
              ) : null;
            })()}
          </>
        ) : (
          <>
            <p className="bui-setting-section-desc">{t("settings.bui.grok.subtitle")}</p>

            {found.bots.length > 0 && (
              <div data-grok-move-found="">
                <BuiAlert
                  type="info"
                  content={t("grokMove.found", { names: found.bots.map((bot) => bot.name).join(", ") })}
                  action={
                    <BuiButton
                      variant="primary"
                      size="xs"
                      data-grok-move-use-found=""
                      onClick={() => void openPreview(() => found.bots)}
                    >
                      {t("grokMove.useFound")}
                    </BuiButton>
                  }
                />
              </div>
            )}

            <BuiCard
              size="sm"
              title={t("settings.bui.grok.step1")}
              extra={
                <BuiButton
                  size="xs"
                  data-grok-move-copy=""
                  onClick={() => void handleCopyPrompt()}
                  icon={copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
                >
                  {copied ? t("grokMove.copied") : t("grokMove.copy")}
                </BuiButton>
              }
            >
              <div className="flex flex-col gap-2">
                <p className="bui-setting-section-desc">{t("settings.bui.grok.step1Hint")}</p>
                {local && look.bots.length > 0 && (
                  <p data-grok-move-roster="" className="bui-setting-section-foot">
                    {t("grokMove.roster", { names: look.bots.join(", ") })}
                  </p>
                )}
                <BuiDisclosure summary={t("settings.desktops.details")}>
                  <pre
                    className="bui-scroll mt-2 max-h-36 overflow-auto rounded-[8px] p-3 font-mono text-[12px]"
                    style={{ background: "var(--b-inset)", boxShadow: "var(--b-shadow-hairline)" }}
                  >
                    {GROK_EXPORT_PROMPT}
                  </pre>
                </BuiDisclosure>
              </div>
            </BuiCard>

            <BuiCard size="sm" title={t("settings.bui.grok.step2")}>
              <div className="flex flex-col gap-3">
                <BuiFileUpload
                  files={files}
                  onChange={handleFilesChange}
                  multiple={false}
                  accept=".json,.md,.txt,application/json,text/plain,text/markdown"
                  label={t("settings.bui.grok.uploadLabel")}
                  hint=".json / .md / .txt"
                />
                <BuiTextArea
                  value={reply}
                  onChange={(next) => {
                    setReply(next);
                    if (error) setError("");
                  }}
                  rows={4}
                  aria-label={t("grokMove.replyLabel")}
                  placeholder={t("grokMove.replyPlaceholder")}
                />
                {found.refused.map((item) => (
                  <BuiAlert
                    key={item.file}
                    type="error"
                    content={t("grokMove.refused", { file: item.file, reason: item.error })}
                  />
                ))}
                {error && <BuiAlert type="error" content={error} />}
              </div>
            </BuiCard>
          </>
        )}
      </div>
    </SettingsDialog>
  );
}
