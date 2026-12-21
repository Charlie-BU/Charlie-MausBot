import { BuiButton, BuiCheckbox, BuiDialogBody, BuiInput, BuiModal, BuiTextArea, GlideMenu, IconLoader } from "@/beautiful";
import { chooseGlyph, glyph } from "../../shared/glyph";
import { runsOnce } from "../../shared/limit-reset";
import { OverlayPresence } from "@/components/ModalPresence";
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, BotEditorStore, useStore, type Bot } from "@/state/store";
import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "@/lib/bot-creation-draft";
import { createConfiguredBot, preparedBotTemplate } from "@/lib/create-configured-bot";
import { BOT_ROLES, roleProfilePatch } from "@/lib/bot-roles";
import { readyBot, readyBotTemplate } from "@/lib/ready-bots";
import { chosenPreset, presetDraftPatch, presetGroups, presetSummaryLines, type BotPreset } from "@/lib/bot-presets";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { announceNewBot, reportsToFor, startingTemplate, type BotDefaultsAnswer } from "@/lib/new-bot";
import { useShowThreads } from "@/lib/thread-preferences";
import { useTeamPeople } from "@/state/team-people";
import { visibilityFromForm, type VisibilityMode } from "./bot-settings/VisibilitySection";
import type { Routine } from "@/lib/routines";
import { IdentitySection } from "./bot-settings/IdentitySection";
import { SoulSection } from "./bot-settings/SoulSection";
import { SkillsSection } from "./bot-settings/SkillsSection";
import { AccessSection } from "./bot-settings/AccessSection";
import { ModelSection } from "./bot-settings/ModelSection";
import { PermissionsSection } from "./bot-settings/PermissionsSection";
import { VoiceSection } from "./bot-settings/VoiceSection";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { BotEditorContext } from "./bot-settings/BotEditorContext";
import { RoutineEditor } from "./RoutinesPage";
import { BOT_SECTIONS } from "./bot-settings/sections";
import { Layer } from "./Layer";
import { LocalComputerAutoWarning } from "./LocalComputerAutoWarning";
import { SettingRow, SettingsLinkRow } from "./SettingsPrimitives";
import { Select } from "./Select";

const SECTIONS = ["Identity", "Soul", "Skills", "Memory", "Routines", "Access", "Model", "Permissions", "Voice & alerts"] as const;
type Section = typeof SECTIONS[number];
const SECTION_KEYS: Record<Section, LocaleKey> = {
  Identity: "botSettings.sections.identity", Soul: "botSettings.sections.soul", Skills: "botSettings.sections.skills",
  Memory: "botSettings.sections.memory", Routines: "botSettings.sections.routines", Access: "botSettings.sections.access",
  Model: "botSettings.sections.model", Permissions: "botSettings.sections.permissions", "Voice & alerts": "botSettings.sections.voice",
};

/** The bot editor over the New bot defaults: saving them (`defaultsMode`), or a ready-made bot from Templates to review
 * before it is created. */
export function NewBotDialog(props: NewBotDialogProps) {
  return <Layer modal><NewBotEditor {...props} /></Layer>;
}

interface NewBotDialogProps {
  defaultsMode?: boolean; onClose: () => void; onCreated?: (bot: Bot) => void | Promise<void>;
  /** A ready-made bot from the Templates gallery, filled in over the person's New bot defaults. */
  readyBotId?: string;
}

function NewBotEditor({ defaultsMode = false, onClose, onCreated, readyBotId }: NewBotDialogProps) {
  const parent = useStore();
  const [, render] = useState(0);
  const [draft, setDraft] = useState(() => new BotCreationDraft(EMPTY_BOT_DEFAULTS, () => render(value => value + 1)));
  const [active, setActive] = useState<Section>("Identity");
  const [ready, setReady] = useState(false);
  const [localSaving, setSaving] = useState(false);
  const saving = localSaving || parent.state.botCreationPending;
  const savingRef = useRef(false);
  const alive = useRef(true);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState<"local" | null>(null);
  const [audience, setAudience] = useState<VisibilityMode>("everyone");
  const [people, setPeople] = useState("");
  const team = useTeamPeople();
  const teamName = parent.state.config?.team?.name;
  const [chosenOwner, setChosenOwner] = useState<string | null>(null);
  const ownerOrAdmin = useOwnerOrAdmin();
  const showThreads = useShowThreads();
  const sections = SECTIONS;
  const [everyone, setEveryone] = useState(false);
  const choosesVisibility = !team && !defaultsMode && typeof window !== "undefined" && !window.ogb && ownerOrAdmin === true;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    let cancelled = false;
    void api<BotDefaultsAnswer>("/api/bot-defaults")
      .then(result => {
        if (cancelled) return;
        const defaults = startingTemplate(result, !defaultsMode);
        const ready = defaultsMode || !readyBotId ? undefined : readyBot(readyBotId);
        const next = new BotCreationDraft(ready ? readyBotTemplate(defaults, ready) : defaults, () => render(value => value + 1));
        const { shape, ink } = chooseGlyph(next.bot, ready ? [] : parent.state.bots);
        next.template.profile.mascotBody = glyph(shape, ink);
        if (ready) next.role = ready.id;
        setDraft(next);
        setReady(true);
      }).catch(cause => { if (!cancelled) setError(String(cause)); });
    return () => { cancelled = true; };
  }, [defaultsMode, readyBotId]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const save = async () => {
    if (!ready || savingRef.current || parent.state.botCreationPending) return;
    if (!defaultsMode && draft.bot.approvalMode === "auto" && draft.bot.computer === "local" && !draft.consent.acknowledgeLocalAuto) { setWarning("local"); return; }
    const visibility = choosesVisibility ? visibilityFromForm(audience, people) : team && everyone ? { ok: true as const, visibility: "everyone" as const } : null;
    if (visibility && !visibility.ok) { setError(t("botSettings.visibility.needPeople")); return; }
    savingRef.current = true; setSaving(true); setError("");
    parent.dispatch({ type: "botCreationPending", on: true });
    try {
      if (defaultsMode) await api("/api/config", { method: "PATCH", body: JSON.stringify({ newBotDefaults: await preparedBotTemplate(draft) }) });
      else {
        const { bot, warnings, paused } = await createConfiguredBot(draft, undefined, undefined, undefined, visibility?.ok ? visibility.visibility : undefined,
          team ? reportsToFor(chosenOwner, draft.bot.section, parent.state.bots, team) ?? undefined : undefined);
        announceNewBot(parent.dispatch, bot, warnings, { showThreads, source: draft.preset ? "preset" : draft.role ? "template" : "blank", role: draft.role, paused });
        try { await onCreated?.(bot); }
        catch (cause) { parent.dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }); }
      }
      savingRef.current = false; if (alive.current) closeRef.current();
    } catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally {
      savingRef.current = false;
      parent.dispatch({ type: "botCreationPending", on: false });
      if (alive.current) setSaving(false);
    }
  };
  const bot = draft.bot;
  const scopedStore: ReturnType<typeof useStore> = {
    ...parent,
    state: { ...parent.state, bots: [bot, ...parent.state.bots], routines: draft.routines.filter(routine => !runsOnce(routine.schedule)), routineRuns: [], routinesLoadState: "ready" },
    flushBotPatches: async () => bot,
    dispatch: action => {
      if (action.type === "updateBot" && action.botId === draft.id) draft.patch(action.patch);
      else if (action.type === "setModel" && action.botId === draft.id) {
        draft.setModel(action.selection);
        if (action.resetApprovalToAsk) draft.patch({ approvalMode: "ask" });
      } else if (action.type === "routinePatched") {}
      else if (action.type === "toggleSettings") {}
      else parent.dispatch(action);
    },
  };
  const title = defaultsMode ? t("newBot.defaults") : t("sidebar.newBot");
  const suspended = !defaultsMode && parent.state.appSettingsOpen;
  // OverlayPresence fades this wrapper. Keep its stacking context above Templates
  // from the first frame so an early click cannot reach a card underneath.
  return <div className="relative z-[70]" hidden={suspended} inert={suspended}>
    <BuiModal open inline composed layout="directory" width="min(840px, 100%)" title={title}
      closeLabel={t("common.close")} maskClosable={false} onClose={onClose} busy={saving} allowCloseWhileBusy
      dataAttributes={{ "data-bot-editor": defaultsMode ? "defaults" : "create" }} backdropLayer="z-[70]">
        {team && !defaultsMode && teamName && <WhoCanUse team={teamName} everyone={everyone} disabled={saving} onChange={setEveryone} />}
        {choosesVisibility && (
          <div className="flex flex-wrap items-center gap-2 border-b border-bui-soft px-5 py-2 text-[13px] text-bui-muted" data-new-bot-visibility>
            <label className="flex items-center gap-2">
              {t("botSettings.visibility.title")}
              <Select size="sm" aria-label={t("botSettings.visibility.title")}
                value={audience}
                disabled={saving}
                onChange={(event) => setAudience(event.target.value as VisibilityMode)}
              >
                <option value="everyone">{t("botSettings.visibility.everyone")}</option>
                <option value="admins">{t("botSettings.visibility.admins")}</option>
                <option value="people">{t("botSettings.visibility.people")}</option>
              </Select>
            </label>
            {audience === "people" && (
              <BuiInput
                value={people}
                disabled={saving}
                onChange={setPeople}
                placeholder={t("botSettings.visibility.peoplePlaceholder")}
                aria-label={t("botSettings.visibility.peopleLabel")}
                className="min-w-0 flex-1 basis-52"
              />
            )}
          </div>
        )}
      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <GlideMenu role="navigation" aria-label={t("newBot.sections")} className="bui-scroll flex shrink-0 gap-0.5 overflow-auto border-b border-dashed border-bui-line bg-bui-inset p-2 sm:w-44 sm:flex-col sm:border-b-0 sm:border-e sm:p-3">
          {sections.map(label => {
            const Icon = BOT_SECTIONS.find(section => section.labelKey === SECTION_KEYS[label])?.icon;
            return <BuiButton data-glide-row="" variant="ghost" key={label} aria-current={active === label ? "page" : undefined}
              onClick={event => {
                setActive(label);
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className="bui-menu-item w-auto text-bui-muted aria-[current=page]:font-semibold aria-[current=page]:text-bui-ink aria-[current=page]:bg-bui-pressed">
              {Icon && <Icon size={15} aria-hidden className="shrink-0" />}
              <span>{t(SECTION_KEYS[label])}</span>
            </BuiButton>;
          })}
        </GlideMenu>
        <BuiDialogBody resetKey={active}>
          {!ready && !error && <div role="status" className="flex items-center gap-2 text-[13px] text-bui-muted"><IconLoader size={16} />{t("newBot.loading")}</div>}
          {ready && <fieldset disabled={saving} className="min-w-0">
            <BotEditorStore value={scopedStore}><BotEditorContext.Provider value={{ request: draft.request, draft: true }}>
              <DraftSection active={active} draft={draft} defaultsMode={defaultsMode}
                owner={team && !defaultsMode ? { value: reportsToFor(chosenOwner, bot.section, parent.state.bots, team), choose: setChosenOwner } : undefined} />
            </BotEditorContext.Provider></BotEditorStore>
          </fieldset>}
        </BuiDialogBody>
      </div>
      {error && <p role="alert" className="max-h-24 overflow-y-auto border-t border-bui-line px-5 py-3 text-[13px] text-bui-danger">{error}</p>}
      <div className="bui-dialog-footer">
        <BuiButton variant="ghost" onClick={() => closeRef.current()}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" loading={saving} disabled={!ready || saving || (!defaultsMode && !bot.name.trim())} onClick={() => void save()}>
          {t(defaultsMode ? "newBot.saveDefaults" : "newBot.create")}
        </BuiButton>
      </div>
      <LocalComputerAutoWarning open={warning === "local"} onCancel={() => setWarning(null)} onConfirm={() => { draft.consent.acknowledgeLocalAuto = true; setWarning(null); void save(); }} />
    </BuiModal>
  </div>;
}

/** A team bot is its maker's until they share it; this is the one place to share it with everyone from the start. */
function WhoCanUse({ team, everyone, disabled, onChange }: { team: string; everyone: boolean; disabled: boolean; onChange(everyone: boolean): void }) {
  return <label data-new-bot-shared={everyone ? "everyone" : "me"} className="flex flex-wrap items-center gap-2 border-b border-bui-line bg-bui-hover px-5 py-2 text-[13px] text-bui-muted">
    {t("botAccess.general")}
    <Select size="sm" value={everyone ? "everyone" : "me"} disabled={disabled} onChange={(event) => onChange(event.target.value === "everyone")}>
      <option value="me">{t("teamSide.me")}</option>
      <option value="everyone">{t("teamSettings.everyone", { team })}</option>
    </Select>
  </label>;
}

function DraftSection({ active, draft, defaultsMode, owner }: { active: Section; draft: BotCreationDraft; defaultsMode: boolean;
  owner?: { value: string | null; choose(email: string): void } }) {
  const bot = draft.bot;
  const { state } = useStore();
  const team = useTeamPeople();
  const derived = useBotSettingsDerived(bot);
  if (active === "Identity") return <div className="space-y-4">
    <IdentitySection bot={bot} patch={derived.patch} activeState={derived.activeState} mascotMotion={null}
      namePlaceholder={defaultsMode ? t("newBot.randomName") : undefined} />
    <StartingRole draft={draft} defaultsMode={defaultsMode} />
    <label className="block text-[13px] text-bui-muted">{t("newBot.team")}
      <Select size="lg" className="mt-1.5 w-full" value={bot.section ?? ""} onChange={event => draft.patch({ section: event.target.value })}>
        <option value="">{t("teamSettings.general")}</option>{[...new Set([...(state.sections ?? []), ...state.bots.map(bot => bot.section ?? "")])].filter(Boolean).map(name => <option key={name}>{name}</option>)}
      </Select>
    </label>
    {owner && team && <label className="block text-[13px] text-bui-muted" data-new-bot-reports-to>{t("lookedAfter.owner")}
      <Select size="lg" className="mt-1.5 w-full" value={owner.value ?? ""} onChange={event => owner.choose(event.target.value)}>
        {team.people.map(person => <option key={person.email} value={person.email}>{person.you ? t("owner.you", { name: person.name }) : person.name}</option>)}
      </Select>
      <span className="mt-1 block text-[12px]">{t("lookedAfter.pickHint")}</span>
    </label>}
  </div>;
  if (active === "Soul") return <SoulSection bot={bot} patch={derived.patch} />;
  if (active === "Skills") return <SkillsSection bot={bot} />;
  if (active === "Memory") return <DraftMemory draft={draft} />;
  if (active === "Routines") return <DraftRoutines draft={draft} />;
  if (active === "Access") return <AccessSection bot={bot} derived={derived} />;
  if (active === "Model") return <ModelSection bot={bot} />;
  if (active === "Permissions") return <PermissionsSection bot={bot} derived={derived} />;
  return <VoiceSection bot={bot} derived={derived} />;
}

function StartingRole({ draft, defaultsMode }: { draft: BotCreationDraft; defaultsMode: boolean }) {
  const [presets, setPresets] = useState<BotPreset[]>([]);
  const [loads, setLoads] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (defaultsMode) return;
    let cancelled = false;
    void api<{ presets: BotPreset[] }>("/api/bot-presets")
      .then(result => { if (!cancelled) setPresets(result.presets); })
      .catch(() => { if (!cancelled) setPresets([]); });
    return () => { cancelled = true; };
  }, [defaultsMode, loads]);
  const chosen = draft.preset ? presets.find(preset => preset.id === draft.preset!.id) : undefined;
  const choose = async (value: string) => {
    setError("");
    const preset = value.startsWith("preset:") ? presets.find(candidate => candidate.id === value.slice("preset:".length)) : undefined;
    if (!preset) {
      draft.choosePreset(undefined);
      const role = BOT_ROLES.find(role => role.id === value);
      draft.chooseRole(role?.id);
      const look = role && readyBot(role.id)?.look;
      if (role) draft.patch({ ...roleProfilePatch(role), ...look });
      return;
    }
    draft.patch(presetDraftPatch(preset));
    draft.choosePreset(chosenPreset(preset));
  };
  const remove = async (preset: BotPreset) => {
    setError("");
    try {
      await api(`/api/bot-presets/${encodeURIComponent(preset.id)}`, { method: "DELETE" });
      if (draft.preset?.id === preset.id) draft.choosePreset(undefined);
      setLoads(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const roles = BOT_ROLES.map(role => <option key={role.id} value={role.id}>{role.title}</option>);
  return <div>
    <label className="block text-[13px] text-bui-muted">{t("newBot.startingRole")}
      <Select size="lg" className="mt-1.5 w-full" value={draft.preset ? `preset:${draft.preset.id}` : ""} onChange={event => void choose(event.target.value)}>
        <option value="">{t("newBot.customSettings")}</option>
        {presetGroups(presets).map(group => <optgroup key={group.label} label={group.label}>
          {group.presets.map(preset => <option key={preset.id} value={`preset:${preset.id}`}>{preset.name}</option>)}
        </optgroup>)}
        {presets.length ? <optgroup label={t("newBot.builtInRoles")}>{roles}</optgroup> : roles}
      </Select>
    </label>
    {chosen && <div className="mt-2 space-y-1 rounded-bui-control bg-bui-inset px-3 py-2 text-[13px] text-bui-muted" data-new-bot-preset>
      {presetSummaryLines(chosen).map((line, index) => <p key={index} className="break-words">{line}</p>)}
      {chosen.source === "file" && <BuiButton variant="ghost" danger size="sm" onClick={() => void remove(chosen)}
        className="mt-1">{t("newBot.presetRemove")}</BuiButton>}
    </div>}
    {error && <p role="alert" className="mt-2 text-[13px] text-bui-danger">{error}</p>}
  </div>;
}

function DraftMemory({ draft }: { draft: BotCreationDraft }) {
  const [path, setPath] = useState("MEMORY.md");
  const [name, setName] = useState("");
  return <div className="space-y-3">
    <Select size="lg" className="w-full" aria-label={t("memory.fileLabel", { path })} value={path} onChange={event => setPath(event.target.value)}>
      {[...new Set(["MEMORY.md", ...Object.keys(draft.template.memory)])].map(file => <option key={file}>{file}</option>)}
    </Select>
    <BuiTextArea className="min-h-72 font-mono" aria-label={t("memory.contents")} value={draft.template.memory[path] ?? ""} onChange={(value) => draft.setMemory(path, value)} />
    <div className="flex items-center gap-2"><BuiInput aria-label={t("memory.newTopicLabel")} placeholder={t("memory.newTopicLabel")} value={name} onChange={setName} />
      <BuiButton variant="ghost" size="sm" aria-label={t("memory.addTopic")} disabled={!/^[a-zA-Z0-9_-]+$/.test(name)} onClick={() => { const next = `memory/${name}.md`; if (!(next in draft.template.memory)) draft.setMemory(next, ""); setPath(next); setName(""); }} icon={<Plus size={16} />} />
      {path !== "MEMORY.md" && <BuiButton variant="ghost" size="sm" aria-label={t("memory.removeTopic")} className="hover:text-bui-danger" onClick={() => { draft.setMemory(path, null); setPath("MEMORY.md"); }} icon={<Trash2 size={16} />} />}
    </div>
  </div>;
}

function DraftRoutines({ draft }: { draft: BotCreationDraft }) {
  const [editing, setEditing] = useState<Routine | "new" | null>(null);
  return <div className="space-y-3">
    <BuiButton variant="primary" onClick={() => setEditing("new")}>{t("computer.routines.create")}</BuiButton>
    {draft.routines.filter(routine => !runsOnce(routine.schedule)).map(routine => <div key={routine.id} className="flex items-center gap-2 rounded-bui-control bg-bui-surface p-3 shadow-bui-hairline">
      <BuiButton variant="text" className="block min-w-0 flex-1 truncate text-start text-[13px] text-bui-ink" onClick={() => setEditing(routine)}>{routine.name}</BuiButton>
      <label className="flex items-center gap-1.5 text-[12px] text-bui-muted"><BuiCheckbox checked={routine.enabled} onChange={event => draft.setRoutineEnabled(routine.id, event.target.checked)} />{t("newBot.enabled")}</label>
      <BuiButton variant="ghost" size="sm" aria-label={t("newBot.removeRoutine", { name: routine.name })} onClick={() => draft.removeRoutine(routine.id)} className="hover:text-bui-danger" icon={<Trash2 size={15} />} />
    </div>)}
    <OverlayPresence>{editing && <RoutineEditor routine={editing === "new" ? undefined : editing} bots={[draft.bot]} lockedBotId={draft.id} onClose={() => setEditing(null)} />}</OverlayPresence>
  </div>;
}

export function DefaultBotSettings({ simple = false }: { simple?: boolean }) {
  const [open, setOpen] = useState(false);
  const dialogs = <OverlayPresence>{open && <NewBotDialog defaultsMode onClose={() => setOpen(false)} />}</OverlayPresence>;
  if (simple) return <>
    <SettingsLinkRow title={t("newBot.defaults")} subtitle={t("settings.newBot.defaultsLine")} onClick={() => setOpen(true)} data={{ "data-new-bot-defaults": "" }} />
    {dialogs}
  </>;

  const content = <>
    <div className="flex shrink-0 gap-2">
      <BuiButton size="sm" onClick={() => setOpen(true)}>{t("newBot.edit")}</BuiButton>
    </div>
    {dialogs}
  </>;

  return <SettingRow title={t("newBot.defaults")} children={content} />;
}
