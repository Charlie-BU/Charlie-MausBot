import { BuiButton, BuiModal, BuiRadio, SegmentedControl } from "@/beautiful";
import { useMemo, useRef, useState } from "react";
import { useOverlayPhase } from "@/components/ModalPresence";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  applyTeamPlan,
  planAccess,
  planNeedsLocalAutoConsent,
  planTeamChange,
  TEAM_APPROVAL_MODES,
  teamBots,
  teamEffortChoices,
  teamModelChoices,
  teamResultCounts,
  type TeamApprovalMode,
  type TeamChange,
  type TeamPlanRow,
  type TeamResultRow,
} from "@/lib/team-bulk-settings";
import { api, desktopApprovalBridge, persistBotUpdate, useStore } from "@/state/store";
import { useTeamPeople } from "@/state/team-people";
import { EFFORT_LEVELS, type EffortLevel } from "../../shared/wire";
import { saveAccess } from "./bot-access/access";
import { useTeamName } from "./bot-access/ShareBotButton";
import { approvalModeOptions } from "./ApprovalModeSelector";
import { LocalComputerAutoWarning } from "./LocalComputerAutoWarning";
import { effortLabel } from "./ModelPicker";
import { Select } from "./Select";

type Tab = "approval" | "model" | "access";
const KEEP = "";
const ENGINE_DEFAULT = "default";
const ADD = "chat";
const REMOVE = "remove";

export function TeamSettingsRows({ rows }: { rows: ReadonlyArray<TeamPlanRow | TeamResultRow> }) {
  return (
    <ul className="flex flex-col gap-1" data-testid="team-settings-rows">
      {rows.map((row) => {
        const [label, tone] = row.status === "apply" ? [t("teamSettings.row.willChange"), "text-bui-link"]
          : row.status === "applied" ? [t("teamSettings.row.applied"), "text-bui-success"]
            : row.status === "unchanged" ? [t("teamSettings.row.unchanged"), "text-bui-muted"]
              : [t("teamSettings.row.skipped", { reason: row.reason }), "text-bui-warning"];
        return (
          <li key={row.bot.id} className="flex items-start justify-between gap-3 rounded-bui-control bg-bui-inset px-3 py-1.5 text-[13px]">
            <span className="min-w-0 truncate text-bui-ink">{row.bot.name}</span>
            <span className={cn("max-w-[65%] text-right text-[12px]", tone)}>{label}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function TeamSettingsDialog({ team, onClose }: { team: string; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [tab, setTab] = useState<Tab>("approval");
  const [mode, setMode] = useState<TeamApprovalMode | null>(null);
  const [model, setModel] = useState<string>(KEEP);
  const [effort, setEffort] = useState<string>(KEEP);
  const [everyone, setEveryone] = useState<string>(KEEP);
  const [person, setPerson] = useState<string>(KEEP);
  const [personAction, setPersonAction] = useState<string>(ADD);
  const teamName = useTeamName();
  const teamPeople = useTeamPeople();
  // Admins and owners always edit every bot, so only Users are offered.
  const members = useMemo(() => (teamPeople?.people ?? []).filter((one) => one.role === "member").sort((a, b) => a.name.localeCompare(b.name)), [teamPeople]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<TeamResultRow[] | null>(null);
  const [consent, setConsent] = useState(false);
  const open = useOverlayPhase() !== "out";

  const bots = useMemo(() => teamBots(state.bots, team), [state.bots, team]);
  const latestBots = useRef(state.bots);
  latestBots.current = state.bots;
  const models = useMemo(() => teamModelChoices(bots, state.instances), [bots, state.instances]);
  const efforts = useMemo(() => teamEffortChoices(bots, state.instances, EFFORT_LEVELS), [bots, state.instances]);
  const change: TeamChange | null = tab === "approval"
    ? mode ? { kind: "approval", mode } : null
    : tab === "access" ? everyone === KEEP && person === KEEP ? null
      : {
        kind: "access",
        ...(everyone === KEEP ? {} : { everyone: everyone === ADD ? "chat" : "none" }),
        ...(person === KEEP ? {} : { person: { email: person, level: personAction === REMOVE ? null : "chat" } }),
      }
    : model === KEEP && effort === KEEP ? null
      : {
        kind: "model",
        ...(model === KEEP ? {} : { model }),
        ...(effort === KEEP ? {} : { effort: effort === ENGINE_DEFAULT ? null : effort as EffortLevel }),
      };
  const plan = change ? planTeamChange(bots, state.instances, change) : [];
  const applying = plan.filter((row) => row.status === "apply").length;

  const run = async (acknowledgeLocalAuto: boolean) => {
    if (running || !applying) return;
    setRunning(true);
    setProgress(0);
    const outcome = await applyTeamPlan(plan, async (bot, patch) => {
      const saved = await persistBotUpdate(bot.id, patch, new AbortController().signal, api, desktopApprovalBridge(), bot);
      dispatch({ type: "botPatched", bot: saved });
    }, {
      acknowledgeLocalAuto, onProgress: setProgress,
      share: async (bot) => {
        const latest = latestBots.current.find((one) => one.id === bot.id) ?? bot;
        const row = change?.kind === "access" ? planAccess(latest, change) : null;
        if (row?.status === "skip") throw new Error(row.reason);
        if (row?.status === "unchanged") return "unchanged";
        if (row?.status === "apply" && "access" in row) dispatch({ type: "botPatched", bot: await saveAccess(bot.id, row.access) });
      },
    });
    setResults(outcome);
    setRunning(false);
  };
  const apply = () => {
    if (planNeedsLocalAutoConsent(plan)) setConsent(true);
    else void run(false);
  };
  const close = () => { if (!running) onClose(); };
  const counts = results ? teamResultCounts(results) : null;

  const title = t("teamSettings.title", { name: team || t("teamSettings.general") });
  return <>
    <BuiModal open={open} title={title} onClose={close} busy={running} blur={false} backdropLayer="z-50"
      closeLabel={t("teamSettings.close")} escToExit={!consent} maskClosable={!consent}
      width="min(510px, 100%)" dataAttributes={{ "data-testid": "team-settings-dialog" }}
      footer={results && counts ? <BuiButton variant="primary" onClick={onClose}>{t("teamSettings.done")}</BuiButton> : <>
        {running && <span role="status" className="me-auto text-[12px] text-bui-muted">{t("teamSettings.progress", { done: progress, count: plan.length })}</span>}
        <BuiButton variant="ghost" disabled={running} onClick={close}>{t("common.cancel")}</BuiButton>
        <BuiButton variant="primary" loading={running} disabled={!applying} onClick={apply}>
          {t(applying === 1 ? "teamSettings.applyOne" : "teamSettings.applyMany", { count: applying })}
        </BuiButton>
      </>}>
      {results && counts ? (
        <>
          <p role="status" className="mb-3 text-[13px] text-bui-muted">
            {t("teamSettings.summary", { applied: counts.applied, unchanged: counts.unchanged, skipped: counts.skipped })}
          </p>
          <TeamSettingsRows rows={results} />
        </>
      ) : (
        <>
          <p className="mb-3 text-[13px] leading-relaxed text-bui-muted">{t("teamSettings.intro", { count: bots.length })}</p>
          <div className="bui-scroll mb-4 overflow-x-auto">
            <SegmentedControl<Tab> label={title} value={tab} onChange={setTab} disabled={running}
              className="w-full" options={[
                { value: "approval", label: t("teamSettings.tab.approval") },
                { value: "model", label: t("teamSettings.tab.model") },
                ...(teamName ? [{ value: "access" as const, label: t("teamSettings.tab.access") }] : []),
              ]} />
          </div>
          {tab === "approval" ? (
            <fieldset disabled={running} className="flex flex-col gap-1">
              <legend className="sr-only">{t("teamSettings.tab.approval")}</legend>
              {approvalModeOptions().filter((option) => (TEAM_APPROVAL_MODES as readonly string[]).includes(option.mode)).map((option) => (
                <label key={option.mode} className={cn("flex cursor-pointer items-start gap-2 rounded-bui-control px-3 py-2", mode === option.mode ? "bg-bui-canvas" : "interaction:bg-bui-hover")}>
                  <BuiRadio name="team-approval" className="mt-1" checked={mode === option.mode}
                    onChange={() => setMode(option.mode as TeamApprovalMode)} />
                  <span>
                    <span className="block text-[14px] text-bui-ink">{option.label}</span>
                    <span className="block text-[12px] text-bui-muted">{option.description}</span>
                  </span>
                </label>
              ))}
              <p className="mt-1 text-[12px] text-bui-muted">{t("teamSettings.allThreads")} {t("teamSettings.customPerBot")}</p>
            </fieldset>
          ) : tab === "access" && teamName ? (
            <fieldset disabled={running} className="flex flex-col gap-3">
              <label className="text-[13px] text-bui-muted">{t("teamSettings.everyone", { team: teamName })}
                <Select className="mt-1 w-full" aria-label={t("teamSettings.everyone", { team: teamName })} value={everyone} onChange={(event) => setEveryone(event.target.value)}>
                  <option value={KEEP}>{t("teamSettings.keepEveryone")}</option>
                  <option value={ADD}>{t("botAccess.everyoneUse", { team: teamName })}</option>
                  <option value="none">{t("botAccess.onlyAdded")}</option>
                </Select>
              </label>
              <div className="flex gap-2">
                <label className="min-w-0 flex-1 text-[13px] text-bui-muted">{t("teamSettings.person")}
                  <Select className="mt-1 w-full" aria-label={t("teamSettings.person")} value={person} onChange={(event) => setPerson(event.target.value)}>
                    <option value={KEEP}>{t("teamSettings.noPerson")}</option>
                    {members.map((one) => <option key={one.email} value={one.email}>{one.name === one.email ? one.email : `${one.name} · ${one.email}`}</option>)}
                  </Select>
                </label>
                <label className="w-[40%] text-[13px] text-bui-muted">{t("teamSettings.personAction")}
                  <Select className="mt-1 w-full" aria-label={t("teamSettings.personAction")} value={personAction} disabled={person === KEEP} onChange={(event) => setPersonAction(event.target.value)}>
                    <option value={ADD}>{t("teamSettings.addPerson")}</option>
                    <option value={REMOVE}>{t("teamSettings.removePerson")}</option>
                  </Select>
                </label>
              </div>
              <p className="text-[12px] text-bui-muted">{t("teamSettings.accessHint")}</p>
            </fieldset>
          ) : (
            <fieldset disabled={running} className="flex flex-col gap-3">
              <label className="text-[13px] text-bui-muted">{t("teamSettings.model")}
                <Select className="mt-1 w-full" aria-label={t("teamSettings.model")} value={model} onChange={(event) => setModel(event.target.value)}>
                  <option value={KEEP}>{t("teamSettings.keepModel")}</option>
                  {models.map((choice) => <option key={choice.id} value={choice.id}>{`${choice.label} · ${choice.engines.join(", ")}`}</option>)}
                </Select>
              </label>
              <label className="text-[13px] text-bui-muted">{t("teamSettings.effort")}
                <Select className="mt-1 w-full" aria-label={t("teamSettings.effort")} value={effort} onChange={(event) => setEffort(event.target.value)}>
                  <option value={KEEP}>{t("teamSettings.keepEffort")}</option>
                  <option value={ENGINE_DEFAULT}>{t("teamSettings.engineDefaultEffort")}</option>
                  {efforts.map((level) => <option key={level} value={level}>{effortLabel(level)}</option>)}
                </Select>
              </label>
            </fieldset>
          )}
          {change && (
            <div className="mt-4">
              <div className="mb-1 text-[12px] font-medium text-bui-muted">{t("teamSettings.preview")}</div>
              <TeamSettingsRows rows={plan} />
            </div>
          )}
        </>
      )}
    </BuiModal>
      <LocalComputerAutoWarning
        open={consent}
        onCancel={() => setConsent(false)}
        onConfirm={() => { setConsent(false); void run(true); }}
      />
  </>;
}
