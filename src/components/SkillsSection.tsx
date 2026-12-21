import { OverlayPresence } from "@/components/ModalPresence";
// Security: local browse only, with no registry and no network fetch, so an import is exactly the bytes pasted here.
import { FileCode2, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BuiAlert,
  BuiBadge,
  BuiButton,
  BuiCollapse,
  BuiEmpty,
  BuiInput,
  BuiTextArea,
  IconChevronDown,
  IconSearch,
  SegmentedControl,
} from "@/beautiful";
import { intlLocale, t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import type { SkillsLibrarySkillWire } from "../../shared/wire";
import { Select } from "./Select";
import { SettingsDialog } from "./settings/SettingsDialog";
import { Switch } from "./SettingsPrimitives";

type StatusFilter = "all" | "enabled" | "disabled";

export function filterLibrarySkills(
  skills: readonly SkillsLibrarySkillWire[],
  query: string,
  tag: string | null,
): SkillsLibrarySkillWire[] {
  const q = query.trim().toLowerCase();
  return skills.filter((skill) => {
    if (tag && !skill.tags.includes(tag)) return false;
    if (!q) return true;
    return [skill.name, skill.description, skill.source].some((part) => part.toLowerCase().includes(q));
  });
}

export function LibrarySkillMeta({ skill }: { skill: SkillsLibrarySkillWire }) {
  return (
    <div className="bui-skill-meta">
      <span className="truncate" title={skill.source}>{t("skills.source", { source: skill.source })}</span>
      <span>{skill.version ? t("skills.library.version", { version: skill.version }) : t("skills.library.noVersion")}</span>
      <span>{t("skills.library.importedAt", { date: new Date(skill.importedAt).toLocaleDateString(intlLocale()) })}</span>
      {skill.tags.map((tag) => (
        <BuiBadge key={tag} tone="neutral" className="font-mono">{tag}</BuiBadge>
      ))}
    </div>
  );
}

export function SkillsSection() {
  const { state } = useStore();
  const [skills, setSkills] = useState<SkillsLibrarySkillWire[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ skill: SkillsLibrarySkillWire; text: string; review: boolean } | null>(null);
  const [working, setWorking] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [assignBySkill, setAssignBySkill] = useState<Record<string, string>>({});
  const busy = useRef(false);

  const bots = state.bots.filter((bot) => !bot.hidden);
  const tags = useMemo(
    () => [...new Set(skills.flatMap((skill) => skill.tags))].sort((a, b) => a.localeCompare(b)),
    [skills],
  );
  const enabledCount = useMemo(() => skills.filter((s) => s.enabled).length, [skills]);
  const disabledCount = skills.length - enabledCount;
  const visible = useMemo(() => {
    const matched = filterLibrarySkills(skills, query, activeTag);
    if (statusFilter === "enabled") return matched.filter((s) => s.enabled);
    if (statusFilter === "disabled") return matched.filter((s) => !s.enabled);
    return matched;
  }, [skills, query, activeTag, statusFilter]);

  const refresh = async (cancelled?: () => boolean) => {
    try {
      const response = await fetch("/api/skills-library");
      const body = (await response.json()) as { skills?: SkillsLibrarySkillWire[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.library.loadError"));
      if (cancelled?.()) return;
      setSkills(body.skills ?? []);
      setError("");
    } catch (cause) {
      if (!cancelled?.()) setError(cause instanceof Error ? cause.message : t("skills.library.loadError"));
    } finally {
      if (!cancelled?.()) setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void refresh(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, []);

  const putAssignments = async (botId: string, name: string, remove: boolean): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    const label = `${name}:${botId}`;
    setWorking(label);
    setError("");
    try {
      // Read the complete current list while mutations are serialized, so a second row never overwrites an earlier
      // assignment.
      const listing = await fetch("/api/skills-library");
      const listed = (await listing.json()) as { skills?: SkillsLibrarySkillWire[]; error?: string };
      if (!listing.ok) throw new Error(listed.error ?? t("skills.library.loadError"));
      const current = (listed.skills ?? []).filter((skill) => skill.assignedBots.some((bot) => bot.id === botId)).map((skill) => skill.name);
      const next = remove ? current.filter((skill) => skill !== name) : [...new Set([...current, name])];
      const response = await fetch(`/api/bots/${encodeURIComponent(botId)}/skills-library`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ skills: next }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.error.assignments"));
      await refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.assignments"));
      return false;
    } finally {
      busy.current = false;
      setWorking("");
    }
  };

  const assign = async (skill: SkillsLibrarySkillWire) => {
    const botId = assignBySkill[skill.name] ?? "";
    if (!botId) return;
    if (await putAssignments(botId, skill.name, false)) {
      setAssignBySkill((prev) => ({ ...prev, [skill.name]: "" }));
    }
  };

  const unassign = async (skill: SkillsLibrarySkillWire, botId: string) => {
    await putAssignments(botId, skill.name, true);
  };

  const toggle = async (skill: SkillsLibrarySkillWire, reviewed = false) => {
    if (busy.current) return;
    if (!skill.enabled && !reviewed) return view(skill, true);
    busy.current = true;
    setWorking(skill.name);
    setError("");
    try {
      const response = await fetch(`/api/skills-library/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !skill.enabled }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.error.update"));
      if (reviewed) setViewing(null);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.update"));
    } finally {
      busy.current = false;
      setWorking("");
    }
  };

  const toggleEveryBot = async (skill: SkillsLibrarySkillWire) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(skill.name);
    setError("");
    try {
      const response = await fetch(`/api/skills-library/${encodeURIComponent(skill.name)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ everyBot: !skill.everyBot }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.error.update"));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.update"));
    } finally {
      busy.current = false;
      setWorking("");
    }
  };

  const view = async (skill: SkillsLibrarySkillWire, review = false) => {
    setError("");
    try {
      const response = await fetch(`/api/skills-library/${encodeURIComponent(skill.name)}`);
      const body = (await response.json()) as { text?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.error.load"));
      if (!body.text) throw new Error(t("skills.error.contentsImport"));
      setViewing({ skill, text: body.text, review });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.load"));
    }
  };

  const importSkill = async () => {
    const text = importText.trim();
    if (!text) return;
    setImporting(true);
    setError("");
    setImportMessage("");
    try {
      const response = await fetch("/api/skills-library", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const body = (await response.json()) as { skill?: { name: string }; error?: string };
      if (!response.ok) throw new Error(body.error ?? t("skills.error.import"));
      setImportMessage(t("skills.library.imported", { name: body.skill?.name ?? "" }));
      setImportText("");
      setImportOpen(false);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("skills.error.import"));
    } finally {
      setImporting(false);
    }
  };

  const scopeBadge = (skill: SkillsLibrarySkillWire) => {
    if (skill.everyBot) return t("skills.library.everyBot");
    if (skill.assignedBots.length === 1) return t("skills.library.botCountOne");
    if (skill.assignedBots.length > 1) return t("skills.library.botsCount", { count: skill.assignedBots.length });
    return null;
  };

  return (
    <div className="bui-skills-page">
      <p className="text-[12.5px] leading-[18px] text-[var(--b-ink-2)]">{t("skills.library.subtitle")}</p>

      <div className="bui-skills-toolbar">
        <div className="bui-skills-search">
          <BuiInput
            prefix={<IconSearch size={14} />}
            allowClear
            placeholder={t("skills.library.searchPlaceholder")}
            aria-label={t("skills.library.searchPlaceholder")}
            value={query}
            onChange={setQuery}
          />
        </div>
        <BuiButton
          variant="primary"
          size="sm"
          icon={<Plus size={14} aria-hidden="true" />}
          onClick={() => {
            setImportMessage("");
            setImportOpen(true);
          }}
        >
          {t("skills.library.importAction")}
        </BuiButton>
      </div>

      {skills.length > 0 && (
        <div className="bui-skills-filters">
          <SegmentedControl<StatusFilter>
            label={t("skills.library.title")}
            size="sm"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: "all", label: <span className="tabular-nums">{t("skills.library.filterAll")} ({skills.length})</span> },
              { value: "enabled", label: <span className="tabular-nums">{t("skills.library.filterEnabled")} ({enabledCount})</span> },
              { value: "disabled", label: <span className="tabular-nums">{t("skills.library.filterDisabled")} ({disabledCount})</span> },
            ]}
          />
          {tags.length > 0 && (
            <div className="bui-skills-tags">
              <BuiButton
                variant="ghost"
                size="xs"
                data-active={activeTag === null ? "true" : undefined}
                onClick={() => setActiveTag(null)}
                className="bui-skills-tag"
              >
                {t("skills.library.allTags")}
              </BuiButton>
              {tags.map((tag) => (
                <BuiButton
                  key={tag}
                  variant="ghost"
                  size="xs"
                  data-active={activeTag === tag ? "true" : undefined}
                  onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                  className="bui-skills-tag"
                >
                  {tag}
                </BuiButton>
              ))}
            </div>
          )}
        </div>
      )}

      {importMessage && <BuiAlert type="success" content={importMessage} />}
      {error && <BuiAlert type="error" content={error} />}

      {loading ? (
        <div className="bui-skills-list px-4 py-6 text-center text-[12.5px] text-[var(--b-ink-3)]">
          {t("skills.library.loading")}
        </div>
      ) : visible.length === 0 ? (
        <div className="bui-skills-list">
          <BuiEmpty description={skills.length === 0 ? t("skills.library.empty") : t("skills.library.noMatches")} />
        </div>
      ) : (
        <div className="bui-skills-list">
          {visible.map((skill) => {
            const isOpen = expanded === skill.name;
            const badge = scopeBadge(skill);
            const selectedBot = assignBySkill[skill.name] ?? "";
            const assignedIds = new Set(skill.assignedBots.map((bot) => bot.id));
            const availableBots = bots.filter((bot) => !assignedIds.has(bot.id));
            return (
              <div key={skill.name} className="bui-skill-item">
                <div className="bui-skill-head">
                  <BuiButton
                    variant="ghost"
                    aria-expanded={isOpen}
                    aria-label={t("skills.library.details", { skill: skill.name })}
                    onClick={() => setExpanded(isOpen ? null : skill.name)}
                    className="bui-skill-toggle"
                  >
                    <IconChevronDown size={14} className="bui-skill-chevron" />
                    <span className="bui-skill-copy">
                      <span className="bui-skill-title-row">
                        <span className="bui-skill-name">{skill.name}</span>
                        {badge && <BuiBadge tone="neutral">{badge}</BuiBadge>}
                        {skill.warnings.length > 0 && <BuiBadge tone="orange">{t("skills.library.warningBadge")}</BuiBadge>}
                      </span>
                      <span className="bui-skill-desc">{skill.description}</span>
                    </span>
                  </BuiButton>
                  <div className="bui-skill-actions">
                    <BuiButton
                      variant="ghost"
                      size="sm"
                      icon={<FileCode2 size={14} aria-hidden="true" />}
                      aria-label={t("skills.library.view", { skill: skill.name })}
                      onClick={() => void view(skill)}
                    >
                      {t("skills.library.viewSource")}
                    </BuiButton>
                    <Switch
                      checked={skill.enabled}
                      aria-label={skill.enabled ? t("skills.library.disable", { skill: skill.name }) : t("skills.library.enable", { skill: skill.name })}
                      disabled={Boolean(working || importing)}
                      onClick={() => void toggle(skill)}
                    />
                  </div>
                </div>

                <BuiCollapse open={isOpen}>
                  <div className="bui-skill-detail">
                    <p className="bui-skill-detail-desc">{skill.description}</p>
                    <LibrarySkillMeta skill={skill} />
                    {skill.warnings.length > 0 && (
                      <BuiAlert type="warning" content={skill.warnings.join(" · ")} />
                    )}
                    <div className="bui-skill-scope-card">
                      <div className="bui-skill-scope-row">
                        <div>
                          <div className="bui-skill-scope-title">{t("skills.library.everyBot")}</div>
                          <div className="bui-skill-scope-hint">{t("skills.library.everyBotHint")}</div>
                        </div>
                        <Switch
                          checked={skill.everyBot}
                          aria-label={t("skills.library.everyBot")}
                          disabled={Boolean(working || importing)}
                          onClick={() => void toggleEveryBot(skill)}
                        />
                      </div>
                      <div className="bui-skill-assign-body">
                        <div className="bui-skill-scope-title">
                          {t("skills.library.assignedBotsLabel")}
                          {skill.everyBot && (
                            <span className="ms-2 font-normal text-[var(--b-ink-3)]">{t("skills.library.everyBotActive")}</span>
                          )}
                        </div>
                        <div className="bui-skill-bot-chips">
                          {skill.assignedBots.length === 0 ? (
                            <span className="bui-skill-scope-hint">{t("skills.library.notAssigned")}</span>
                          ) : (
                            skill.assignedBots.map((bot) => (
                              <span key={bot.id} className="bui-skill-bot-chip">
                                <span className="max-w-40 truncate">{bot.name}</span>
                                <BuiButton
                                  variant="ghost"
                                  size="xs"
                                  aria-label={t("skills.library.removeAssignment", { bot: bot.name })}
                                  title={t("skills.library.removeAssignment", { bot: bot.name })}
                                  disabled={Boolean(working || importing)}
                                  onClick={() => void unassign(skill, bot.id)}
                                  className="bui-skill-bot-remove"
                                  icon={<X size={11} aria-hidden="true" />}
                                />
                              </span>
                            ))
                          )}
                        </div>
                        {availableBots.length > 0 && (
                          <div className="bui-skill-assign-row">
                            <Select
                              size="sm"
                              aria-label={t("skills.library.assignLabel")}
                              value={selectedBot}
                              disabled={Boolean(working || importing)}
                              onChange={(e) => setAssignBySkill((prev) => ({ ...prev, [skill.name]: e.target.value }))}
                              className="max-w-48"
                            >
                              <option value="">{t("skills.library.assignPickBot")}</option>
                              {availableBots.map((bot) => (
                                <option key={bot.id} value={bot.id}>{bot.name}</option>
                              ))}
                            </Select>
                            <BuiButton
                              size="sm"
                              disabled={!selectedBot || Boolean(working || importing)}
                              onClick={() => void assign(skill)}
                            >
                              {t("skills.library.assign")}
                            </BuiButton>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </BuiCollapse>
              </div>
            );
          })}
        </div>
      )}

      <OverlayPresence>
        {importOpen && (
          <SettingsDialog
            title={t("skills.library.importTitle")}
            onClose={() => { if (!importing) setImportOpen(false); }}
            width="min(560px, 92vw)"
            footer={
              <>
                <BuiButton size="sm" disabled={importing} onClick={() => setImportOpen(false)}>
                  {t("common.cancel")}
                </BuiButton>
                <BuiButton
                  variant="primary"
                  size="sm"
                  disabled={importing || Boolean(working) || !importText.trim()}
                  onClick={() => void importSkill()}
                >
                  {importing ? t("skills.library.importing") : t("skills.library.importButton")}
                </BuiButton>
              </>
            }
          >
            <p className="text-[12.5px] leading-[18px] text-[var(--b-ink-2)]">{t("skills.library.importHint")}</p>
            <BuiTextArea
              rows={8}
              className="font-mono text-[12px]"
              placeholder={t("skills.library.importPlaceholder")}
              aria-label={t("skills.library.importTitle")}
              value={importText}
              onChange={setImportText}
            />
            {error && <BuiAlert type="error" content={error} />}
          </SettingsDialog>
        )}
      </OverlayPresence>

      <OverlayPresence>
        {viewing && (
          <SkillSourceDialog
            viewing={viewing}
            error={error}
            working={Boolean(working)}
            onClose={() => { if (!working) setViewing(null); }}
            onEnable={() => void toggle(viewing.skill, true)}
          />
        )}
      </OverlayPresence>
    </div>
  );
}

function SkillSourceDialog({ viewing, error, working, onClose, onEnable }: {
  viewing: { skill: SkillsLibrarySkillWire; text: string; review: boolean };
  error: string;
  working: boolean;
  onClose: () => void;
  onEnable: () => void;
}) {
  return (
    <SettingsDialog
      title={viewing.review ? t("skills.reviewTitle", { name: viewing.skill.name }) : viewing.skill.name}
      onClose={onClose}
      width="min(640px, 92vw)"
      footer={
        <>
          <BuiButton size="sm" disabled={working} onClick={onClose}>
            {t("skills.library.close")}
          </BuiButton>
          {viewing.review && (
            <BuiButton variant="primary" size="sm" disabled={working} onClick={onEnable}>
              {t("skills.enableReviewed")}
            </BuiButton>
          )}
        </>
      }
    >
      {viewing.review && <LibrarySkillMeta skill={viewing.skill} />}
      {viewing.skill.warnings.length > 0 && <BuiAlert type="warning" content={viewing.skill.warnings.join(" · ")} />}
      <pre
        tabIndex={0}
        aria-label={t("skills.library.view", { skill: viewing.skill.name })}
        className="bui-skill-source-pre"
      >
        {viewing.text}
      </pre>
      {error && <BuiAlert type="error" content={error} />}
    </SettingsDialog>
  );
}
