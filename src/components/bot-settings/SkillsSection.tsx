import { BuiAlert, BuiBadge, BuiButton, BuiCard, BuiInput, BuiModal } from "@/beautiful";
import { ConfirmDialog } from "../ConfirmDialog";
import { BookOpen, Trash2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { skillImportLines } from "@/lib/skill-import";
import type { SkillImportSummary } from "../../../shared/skill-import";
import { useEffect, useRef, useState } from "react";

import { useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { skillAuthoringEnabled } from "@/lib/feature-flags";
import { Switch } from "../SettingsPrimitives";
import { OrgSkillsCard } from "./OrgSkillsCard";
import { WriteCommandCard } from "./WriteCommandCard";
import { Select } from "../Select";

export interface ManagedSkill {
  name: string;
  description: string;
  enabled: boolean;
  source: string;
  warnings: string[];
  /** "imported": one copy brought in from this computer for every bot, switched per bot and never removed from one.
   * "native": loaded by the bot's engine from a skills folder of its own; changed only there.
   * "project": shipped in the folder the bot works in; used while the owner trusts project skills, changed only there. */
  origin?: "private" | "library" | "imported" | "native" | "project";
  /** An imported skill that is on but not in this bot's list: the bot finds it when a task needs it. */
  listed?: boolean;
}

/** A skill that lives in a folder of the person's, read only here. */
const inFolder = (skill: ManagedSkill): boolean => skill.origin === "native" || skill.origin === "project";

/** A skill's switch: on whenever the skill is on, including an imported one the bot finds only when a task needs it,
 * so one click always turns it fully off. */
export const skillSwitchOn = (skill: ManagedSkill): boolean => skill.enabled;

interface LibraryPoolSkill {
  name: string;
  description: string;
}

interface StagedSkillSummary {
  id: string;
  name: string;
  gist: string;
}

export function useManagedSkills(bot: Bot) {
  const { request: api } = useBotEditor();
  const [skills, setSkills] = useState<ManagedSkill[]>([]);
  const [assignedSkills, setAssignedSkills] = useState<string[]>([]);
  const [libraryPool, setLibraryPool] = useState<LibraryPoolSkill[]>([]);
  const [addFromLibrary, setAddFromLibrary] = useState("");
  const [staged, setStaged] = useState<StagedSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState<{ skill: ManagedSkill; text: string } | null>(null);
  const assignmentBusy = useRef(false);

  const refresh = async (cancelled?: () => boolean) => {
    try {
      const result = (await api(`/api/bots/${bot.id}/skills`)) as {
        skills?: ManagedSkill[];
        staged?: StagedSkillSummary[];
        library?: LibraryPoolSkill[];
        assignedSkills?: string[];
      };
      if (cancelled?.()) return;
      setSkills(result.skills ?? []);
      setStaged(result.staged ?? []);
      setLibraryPool(result.library ?? []);
      setAssignedSkills(result.assignedSkills ?? []);
      setAddFromLibrary("");
      setError("");
    } catch (cause) {
      if (!cancelled?.()) setError(cause instanceof Error ? cause.message : t("skills.error.loadLearned"));
    } finally {
      if (!cancelled?.()) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setReviewing(null);
    void refresh(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [bot.id]);

  const putAssignments = async (name: string, remove = false) => {
    const listing = (await api(`/api/bots/${bot.id}/skills`)) as { assignedSkills?: string[] };
    const current = listing.assignedSkills ?? assignedSkills;
    const next = remove ? current.filter((skill) => skill !== name) : [...new Set([...current, name])];
    await api(`/api/bots/${bot.id}/skills-library`, {
      method: "PUT",
      body: JSON.stringify({ skills: next }),
    });
    await refresh();
  };

  const addToBot = async () => {
    const name = addFromLibrary.trim();
    if (!name || assignmentBusy.current) return;
    assignmentBusy.current = true;
    setWorking(name);
    setError("");
    try {
      await putAssignments(name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.assign"));
    } finally {
      assignmentBusy.current = false;
      setWorking("");
    }
  };

  const toggle = async (skill: ManagedSkill) => {
    setWorking(skill.name);
    setError("");
    try {
      // Native skills live in the engine's own folders; the switch only affects this bot.
      if (skill.origin === "native") {
        await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
          method: "PATCH",
          body: JSON.stringify({ enabled: !skill.enabled }),
        });
        await refresh();
        return;
      }
      if (skill.origin === "library" && skill.enabled) {
        await api(`/api/skills-library/${encodeURIComponent(skill.name)}`, {
          method: "PATCH",
          body: JSON.stringify({ enabled: !skill.enabled }),
        });
        await refresh();
        return;
      }
      if (!skill.enabled) {
        // Security: a disabled import has not necessarily been reviewed; its integrity-checked bytes need one explicit
        // review before they reach the prompt.
        const result = (await api(skill.origin === "library" ? `/api/skills-library/${encodeURIComponent(skill.name)}` : `/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`)) as { text?: string };
        if (!result.text) throw new Error(t("skills.error.contentsRelearn"));
        setReviewing({ skill, text: result.text });
        return;
      }
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: false }),
      });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.update"));
    } finally {
      setWorking("");
    }
  };

  const enableReviewed = async () => {
    if (!reviewing) return;
    const { skill } = reviewing;
    setWorking(skill.name);
    setError("");
    try {
      await api(skill.origin === "library" ? `/api/skills-library/${encodeURIComponent(skill.name)}` : `/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: true }),
      });
      setReviewing(null);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.enable"));
    } finally {
      setWorking("");
    }
  };

  return {
    skills, staged, loading, working, setWorking, error, setError, reviewing, setReviewing, refresh, toggle, enableReviewed,
    libraryPool, addFromLibrary, setAddFromLibrary, assignmentBusy, putAssignments, addToBot,
  };
}

export function SkillReviewDialog({
  skill,
  text,
  error,
  working,
  onCancel,
  onEnable,
}: {
  skill: ManagedSkill;
  text: string;
  error: string;
  working: boolean;
  onCancel: () => void;
  onEnable: () => void;
}) {
  return (
    <BuiModal open maskClosable={false} busy={working} width="min(660px, 100%)"
      title={t("skills.reviewTitle", { name: skill.name })} closable={false} onClose={onCancel}
      footer={<>
        <BuiButton variant="ghost" disabled={working} onClick={onCancel}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" loading={working} onClick={onEnable}>{t("skills.enableReviewed")}</BuiButton>
      </>}>
        <div className="mt-1 break-all text-[12px] text-bui-muted">
          {t("skills.source", { source: skill.source })}
        </div>
        {skill.warnings.length > 0 && (
          <BuiAlert type="warning" className="mt-2" role="note" content={skill.warnings.join(" · ")} />
        )}
        <pre
          tabIndex={0}
          aria-label={t("skills.fullSkill", { name: skill.name })}
          className="mt-3 min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-bui-card bg-bui-inset p-3 font-mono text-[12px] leading-relaxed text-bui-ink"
        >
          {text}
        </pre>
        {error && <div role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</div>}
    </BuiModal>
  );
}

export function SkillsSection({ bot }: { bot: Bot }) {
  const { request: api } = useBotEditor();
  const { state } = useStore();
  const featureEnabled = skillAuthoringEnabled(state.config);
  const {
    skills, staged, loading, working, setWorking, error, setError, reviewing, setReviewing, refresh, toggle, enableReviewed,
    libraryPool, addFromLibrary, setAddFromLibrary, assignmentBusy, addToBot,
  } = useManagedSkills(bot);
  const [viewing, setViewing] = useState<{ name: string; text: string } | null>(null);
  const [source, setSource] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [removing, setRemoving] = useState<ManagedSkill | null>(null);

  useEffect(() => {
    setViewing(null);
    setRemoving(null);
  }, [bot.id]);

  const remove = async (skill: ManagedSkill) => {
    if (skill.origin === "library") {
      if (assignmentBusy.current) return;
      assignmentBusy.current = true;
      setWorking(skill.name);
      setError("");
      try {
        await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
        await refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t("skills.error.unassign"));
      } finally {
        assignmentBusy.current = false;
        setWorking("");
      }
      return;
    }
    setWorking(skill.name);
    setError("");
    try {
      await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.remove"));
    } finally {
      setWorking("");
    }
  };

  const view = async (skill: ManagedSkill) => {
    setError("");
    try {
      const result = skill.origin === "library"
        ? ((await api(`/api/skills-library/${encodeURIComponent(skill.name)}`)) as { text?: string })
        : ((await api(`/api/bots/${bot.id}/skills/${encodeURIComponent(skill.name)}`)) as { text?: string });
      setViewing({ name: skill.name, text: result.text ?? "" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.load"));
    }
  };

  const importSkill = async () => {
    const trimmed = source.trim();
    if (!trimmed) return;
    setImporting(true);
    setError("");
    setImportMessage("");
    try {
      const result = (await api(`/api/bots/${bot.id}/skills`, {
        method: "POST",
        body: JSON.stringify({ source: trimmed }),
      })) as { imported?: SkillImportSummary[] };
      setImportMessage([...skillImportLines(result.imported ?? []), t("skills.import.reviewBelow")].join(" "));
      setSource("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.import"));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <BuiCard>
        <div className="flex items-center gap-2">
          <BookOpen size={16} className="text-bui-muted" />
          <div className="text-[14px] font-semibold text-bui-ink">{t("skills.learned.title")}</div>
        </div>
        <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">
          {featureEnabled ? t("skills.learned.hintOn") : t("skills.learned.hintOff")}
        </div>

        <div className="mt-3 flex flex-col gap-1.5">
          {libraryPool.length > 0 ? (
            <div className="flex items-center gap-2">
              <Select size="lg" className="flex-1"
                aria-label={t("skills.library.addLabel")}
                value={addFromLibrary}
                disabled={Boolean(working)}
                onChange={(e) => setAddFromLibrary(e.target.value)}
              >
                <option value="">{t("skills.library.addPlaceholder")}</option>
                {libraryPool.map((skill) => (
                  <option key={skill.name} value={skill.name}>{skill.name}</option>
                ))}
              </Select>
              <BuiButton
                disabled={!addFromLibrary || Boolean(working)}
                onClick={() => void addToBot()}
                className="shrink-0"
              >
                {t("common.add")}
              </BuiButton>
            </div>
          ) : (
            <div className="text-[12px] text-bui-muted">{t("skills.library.allAssigned")}</div>
          )}
          <div className="text-[12px] text-bui-muted">{t("skills.library.manageHint")}</div>
        </div>

        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void importSkill();
          }}
        >
          <BuiInput
            placeholder={t("skills.import.placeholder")}
            aria-label={t("skills.import.label")}
            value={source}
            onChange={setSource}
          />
          <BuiButton
            htmlType="submit"
            disabled={importing || !source.trim()}
            className="shrink-0"
          >
            {importing ? t("skills.import.importing") : t("skills.import.button")}
          </BuiButton>
        </form>
        {importMessage && <div className="mt-1 text-[12px] text-bui-muted">{importMessage}</div>}

        {loading ? (
          <div className="mt-3 text-[12px] text-bui-muted">{t("skills.loading")}</div>
        ) : skills.length === 0 ? (
          <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2 text-[12px] text-bui-muted">{t("skills.empty")}</div>
        ) : (
          <div className="mt-3 divide-y divide-bui-soft overflow-hidden rounded-bui-card bg-bui-surface shadow-bui-hairline">
            {skills.map((skill) => {
              const originLabel = skill.origin === "imported"
                ? t("skills.origin.imported")
                : skill.origin === "native"
                  ? t("skills.origin.native")
                  : skill.origin === "project"
                    ? t("skills.origin.project")
                    : skill.origin === "library"
                      ? t("skills.origin.library")
                      : t("skills.origin.private");
              const originHint = skill.origin === "imported"
                ? t("skills.origin.importedHint")
                : skill.origin === "native"
                  ? t("skills.origin.nativeHint")
                  : skill.origin === "project"
                    ? t("skills.origin.projectHint")
                    : undefined;
              const usageLine = t(skill.enabled && skill.listed === false ? "skills.foundWhenNeeded" : "skills.usedWhenRelevant");
              return (
                <div key={skill.name} data-bot-skill-row={skill.name} className="px-3 py-3 transition-colors hover:bg-bui-hover">
                  <div className="flex items-start gap-3">
                    <BuiButton
                      variant="text"
                      onClick={() => void view(skill)}
                      className="group flex min-w-0 flex-1 flex-col items-start justify-start gap-1 text-start hover:no-underline"
                    >
                      <div className="flex w-full min-w-0 items-center gap-1.5">
                        <span className="min-w-0 truncate font-mono text-[13px] font-medium text-bui-ink group-hover:text-bui-link" data-hint-truncated="" data-bui-hint={skill.name}>
                          {skill.name}
                        </span>
                        <BuiBadge tone="neutral" className="shrink-0 whitespace-nowrap" data-bui-hint={originHint}>
                          {originLabel}
                        </BuiBadge>
                      </div>
                      {skill.description && (
                        <div className="w-full line-clamp-2 text-[12px] leading-[1.45] text-bui-muted">
                          {skill.description}
                        </div>
                      )}
                      <div className="flex w-full min-w-0 flex-col gap-0.5 text-[11.5px] leading-[1.4] text-bui-muted">
                        <span className="truncate">{usageLine}</span>
                        {skill.source && (
                          <span className="truncate" data-hint-truncated="" data-bui-hint={skill.source}>
                            {t("skills.source", { source: skill.source })}
                          </span>
                        )}
                      </div>
                    </BuiButton>
                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                      {skill.origin !== "project" && (
                        <Switch
                          checked={skillSwitchOn(skill)}
                          aria-label={t(skillSwitchOn(skill) ? "skills.disableName" : "skills.enableName", { name: skill.name })}
                          disabled={Boolean(working)}
                          onClick={() => void toggle(skill)}
                        />
                      )}
                      {skill.origin !== "imported" && !inFolder(skill) && (
                        <BuiButton variant="ghost" size="sm"
                          aria-label={t("skills.removeName", { name: skill.name })}
                          data-bui-hint={t("skills.remove")}
                          disabled={Boolean(working)}
                          onClick={() => setRemoving(skill)}
                          className="hover:text-bui-danger" icon={<Trash2 size={15} />} />
                      )}
                    </div>
                  </div>
                  {skill.warnings.length > 0 && (
                    <div className="mt-1.5 text-[11px] text-bui-warning">{skill.warnings.join(" · ")}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {staged.length > 0 && (
          <div className="mt-2 text-[12px] text-bui-warning">
            {staged.length === 1 ? t("skills.stagedOne") : t("skills.stagedMany", { count: staged.length })}
          </div>
        )}
        {error && <div role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</div>}
      </BuiCard>

      <WriteCommandCard bot={bot} taken={skills.map((skill) => skill.name)} onSaved={() => void refresh()} />

      <OrgSkillsCard bot={bot} onAdded={() => void refresh()} />

      {reviewing && (
        <SkillReviewDialog
          skill={reviewing.skill}
          text={reviewing.text}
          error={error}
          working={working === reviewing.skill.name}
          onCancel={() => setReviewing(null)}
          onEnable={() => void enableReviewed()}
        />
      )}

      <BuiModal open={!!viewing} title={viewing?.name} onClose={() => setViewing(null)} closeLabel={t("common.close")}
        maskClosable={false} busy={!!working} width="min(660px, 100%)">
        {viewing && <pre tabIndex={0} aria-label={t("skills.fullSkill", { name: viewing.name })}
          className="whitespace-pre-wrap break-words rounded-bui-control bg-bui-inset p-3 font-mono text-[12px] leading-relaxed">
          {viewing.text}
        </pre>}
      </BuiModal>
      <ConfirmDialog open={!!removing} title={t("skills.remove")} confirmLabel={t("skills.remove")}
        body={removing && t(removing.origin === "library" ? "skills.unassignConfirm" : "skills.removeLearnedConfirm", { name: removing.name })}
        onCancel={() => setRemoving(null)}
        onConfirm={() => { if (removing && !working) void remove(removing); setRemoving(null); }} />
    </div>
  );
}
