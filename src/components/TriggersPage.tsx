import { BuiAlert, BuiButton, BuiCard, BuiEmpty, BuiSkeleton, GlideMenu, SegmentedControl } from "@/beautiful";
import { popoverClosesOnKey } from "@/hooks/use-popover-dismiss";
import { useHeldMenuMotion } from "./MenuMotion";
import { OverlayPresence } from "@/components/ModalPresence";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Zap } from "lucide-react";

import { automationsFrom, automationSentence, orderAutomations, type Automation } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import { botInDepartment, filterableDepartments, GENERAL_DEPARTMENT } from "@/lib/department-filter";
import { useStore } from "@/state/store";
import { useAppTriggers } from "@/lib/app-triggers";
import { AppEventEditor } from "./automations/AppEventEditor";
import { useAllAutomationActions } from "./automations/app-actions";
import { AutomationPanel } from "./automations/AutomationPanel";
import { AutomationsCalendar } from "./automations/AutomationsCalendar";
import { LimitWarnings } from "./automations/LimitWarnings";
import { NewAutomation, type SetUpKind } from "./automations/NewAutomation";
import { AutomationRow } from "./automations/AutomationRow";
import { RoutineEditor } from "./RoutineCalendarPage";
import { Select } from "./Select";
import { Switch } from "./SettingsPrimitives";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageActions, ToolPageHeader } from "./ToolPageShell";
import { WebhookEditor } from "./WebhookTrigger";
import { schedulableBots, useTeamPeople } from "@/state/team-people";

/** The bot filter earns its place only on a long list shared by several bots. */
const FILTER_FROM = 9;

/** Automations: every schedule and every "when another app sends something", each as one plain sentence. */
export function TriggersPage({ onBack, onOpenRoom }: { onBack: () => void; onOpenRoom: (id: string) => void }) {
  const { state, dispatch } = useStore();
  const actions = useAllAutomationActions();
  const appTriggers = useAppTriggers();
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const focus = state.routinesFocus;
  const view = focus?.view === "calendar" ? "calendar" : "list";
  const [openId, setOpenId] = useState<string | null>(focus?.section !== "logs" ? focus?.routineId ?? null : null);
  const [botFilter, setBotFilter] = useState(focus?.botId ?? "all");
  const [department, setDepartment] = useState("all");
  const [newText, setNewText] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: SetUpKind; id?: string; botId?: string } | null>(null);
  const routinesOnly = window.ogb?.remoteClient?.active === true;
  const visibleBots = state.bots.filter((bot) => !bot.hidden);
  const team = useTeamPeople();
  const botName = (botId: string) => state.bots.find((bot) => bot.id === botId)?.name ?? t("routines.unavailableBot");

  useEffect(() => {
    setBotFilter(focus?.botId ?? "all");
    // "Open" from a chat card or a notice names the automation: open its panel.
    if (focus?.routineId && focus.section !== "logs") setOpenId(focus.routineId);
  }, [focus]);
  useEffect(() => { backButtonRef.current?.focus({ preventScroll: true }); }, []);

  const all = useMemo(() => automationsFrom({ routines: state.routines, webhooks: routinesOnly ? [] : state.webhooks, appTriggers: appTriggers.triggers, runs: state.routineRuns, bots: state.bots }),
    [state.routines, state.webhooks, appTriggers.triggers, state.routineRuns, state.bots, routinesOnly]);
  const departments = filterableDepartments(state.bots, [...new Set([...(state.sections ?? []), ...state.bots.flatMap((bot) => bot.section ? [bot.section] : [])])]);
  const showDepartments = departments.names.length + (departments.hasGeneral ? 1 : 0) > 1;
  const activeDepartment = department === "all" || (department === GENERAL_DEPARTMENT ? departments.hasGeneral : departments.names.includes(department)) ? department : "all";
  useEffect(() => {
    if (activeDepartment === department) return;
    setDepartment("all");
    setBotFilter("all");
  }, [activeDepartment, department]);
  const inDepartment = (botId: string) => botInDepartment(state.bots.find((bot) => bot.id === botId), activeDepartment);
  const departmentBots = visibleBots.filter((bot) => botInDepartment(bot, activeDepartment));
  const showFilter = all.length >= FILTER_FROM && new Set(all.map((automation) => automation.botId)).size > 1;
  const listed = orderAutomations(all.filter((automation) => inDepartment(automation.botId) && (!showFilter || botFilter === "all" || automation.botId === botFilter)));
  const open = all.find((automation) => automation.id === openId) ?? null;
  const panel = useHeldMenuMotion(open);
  useEffect(() => {
    if (!open || editing || newText !== null) return;
    const onKey = (event: KeyboardEvent) => {
      if (!popoverClosesOnKey(event) || document.querySelector('dialog[open], [aria-modal="true"]:not([inert] *)')) return;
      event.preventDefault();
      setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, editing, newText]);
  const sentenceOf = (automation: Automation) => automationSentence(automation, botName(automation.botId));

  const editRoutine = editing?.kind === "schedule" ? state.routines.find((routine) => routine.id === editing.id) : undefined;
  const editWebhook = editing?.kind === "webhook" ? state.webhooks.find((webhook) => webhook.id === editing.id) : undefined;
  const editApp = editing?.kind === "app" ? appTriggers.triggers.find((trigger) => trigger.id === editing.id) : undefined;

  return (
    <ToolPage fade>
      <ToolPageHeader backLabel={t("automations.back")} onBack={onBack} backRef={backButtonRef}>
          <h1 data-tour="automations-page" className={`${TOOL_PAGE_TITLE} bui-automation-title`}>{t("automations.title")}</h1>
          <ToolPageActions>
            {showDepartments && (
              <Select size="sm" aria-label={t("automations.allDepartments")} value={activeDepartment} onChange={(event) => { setDepartment(event.target.value); setBotFilter("all"); }} className="max-w-[180px]">
                <option value="all">{t("automations.allDepartments")}</option>
                {departments.names.map((name) => <option key={name} value={name}>{name}</option>)}
                {departments.hasGeneral && <option value={GENERAL_DEPARTMENT}>{t("automations.generalDepartment")}</option>}
              </Select>
            )}
            {showFilter && view === "list" && (
              <Select size="sm" aria-label={t("automations.allBots")} value={botFilter} onChange={(event) => setBotFilter(event.target.value)} className="max-w-[180px]">
                <option value="all">{t("automations.allBots")}</option>
                {departmentBots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
              </Select>
            )}
            <SegmentedControl label={t("automations.view")} value={view}
              options={[{ value: "list", label: t("automations.list") }, { value: "calendar", label: t("automations.calendar") }]}
              onChange={option => dispatch({ type: "showRoutines", view: option, botId: botFilter === "all" ? undefined : botFilter })} />
            <BuiButton variant="primary" onClick={() => setNewText("")}><Plus size={15} aria-hidden="true" />{t("automations.new")}</BuiButton>
          </ToolPageActions>
      </ToolPageHeader>

      <div data-automation-view={view} data-detail-open={Boolean(open)} className="bui-automation-page relative flex min-h-0 flex-1 overflow-hidden">
        <div key={view} className="bui-automation-content flex min-h-0 min-w-0 flex-1 motion-safe:animate-fade-in">
        {view === "calendar" ? <AutomationsCalendar botFilter={botFilter} department={activeDepartment} selectedAutomationId={openId} onOpenAutomation={setOpenId} onOpenRoom={onOpenRoom} /> : (
          <div className="bui-scroll min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="bui-automation-directory">
              <LimitWarnings botFilter={showFilter ? botFilter : "all"} />
              {state.config?.routinesUnreadable && <BuiAlert type="error" data-routines-unreadable="" className="mb-4" content={t("routines.unreadable")} />}
              {all.length === 0 && (!state.hydrated || state.routinesLoadState === "loading") ? (
                <BuiSkeleton label={t("routines.loading")} rows={5} />
              ) : all.length === 0 && !state.config?.routinesUnreadable ? (
                <section aria-label={t("automations.empty.title")} className="px-6 py-16 text-center">
                  <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-bui-card bg-bui-surface text-bui-muted shadow-bui-card"><Zap size={22} /></div>
                  <h2 className="text-[17px] font-semibold text-bui-ink">{t("automations.empty.title")}</h2>
                  <BuiButton variant="link" onClick={() => setNewText(t("automations.empty.example"))} className="mt-3">{t("automations.empty.try")}</BuiButton>
                  <div><BuiButton variant="primary" onClick={() => setNewText("")} className="mt-6"><Plus size={15} />{t("automations.new")}</BuiButton></div>
                </section>
              ) : listed.length ? (
                <BuiCard bodyClassName="p-0" className="overflow-hidden"><GlideMenu role="list" rowSelector=".bui-automation-row" aria-label={t("automations.title")} className="divide-y divide-bui-soft">
                  {listed.map(automation => (
                    <AutomationRow key={automation.id} automation={automation} actions={actions}
                      botName={botName(automation.botId)} active={automation.id === openId}
                      onOpen={() => setOpenId(automation.id)} onEdit={() => setEditing({ kind: automation.kind, id: automation.id })} />
                  ))}
                </GlideMenu></BuiCard>
              ) : all.length > 0 && (
                <BuiEmpty description={<>
                  {t("rail.noMatch")}
                  <div className="mt-3">
                    <BuiButton size="sm" onClick={() => { setDepartment("all"); setBotFilter("all"); }}>{t("automations.allBots")}</BuiButton>
                  </div>
                </>} />
              )}
              {actions.error && !listed.some((automation) => actions.errorFor?.endsWith(`:${automation.id}`)) && <p role="alert" className="mt-3 text-[12px] text-bui-danger">{actions.error}</p>}
              <RoutineWakeBar />
            </div>
          </div>
        )}
        </div>
        <div {...panel.exitProps} className={cn(
          "bui-automation-drawer shrink-0 overflow-hidden bg-bui-page",
          // A width transition moves Pause under the pointer on a quick click on Edit.
          "motion-safe:transition-opacity motion-safe:duration-[125ms] motion-safe:ease-out",
          panel.shown ? "w-[var(--drawer-width)]" : "w-0",
          open ? "opacity-100" : "opacity-0",
        )}>
          {panel.shown && panel.value && <AutomationPanel key={panel.value.id} automation={panel.value} sentence={sentenceOf(panel.value)}
            onClose={() => setOpenId(null)} onDeleted={() => setOpenId(current => current === panel.value?.id ? null : current)}
            onEdit={() => { if (open) setEditing({ kind: open.kind, id: open.id }); }} />}
        </div>
      </div>

      <OverlayPresence>{newText !== null && (
        <NewAutomation initialText={newText} onClose={() => setNewText(null)} onSetUpYourself={(kind, botId) => { setNewText(null); setEditing({ kind, botId }); }} />
      )}</OverlayPresence>
      <OverlayPresence>{editing?.kind === "schedule" && (editRoutine || !editing.id) && (
        <RoutineEditor key={editing.id} routine={editRoutine} bots={schedulableBots(visibleBots, team, editRoutine?.botId)}
          initialBotId={editing.botId} plain onClose={() => setEditing(null)} />
      )}</OverlayPresence>
      <OverlayPresence>{editing?.kind === "webhook" && (editWebhook || !editing.id) && (
        <WebhookEditor key={editing.id} webhook={editWebhook} bots={visibleBots} initialBotId={editing.botId} onClose={() => setEditing(null)} onCredential={(credential, id) => { saveWebhookCredential(webhookCredentialStore(), id, credential); setOpenId(id); }} />
      )}</OverlayPresence>
      <OverlayPresence>{editing?.kind === "app" && (editApp || !editing.id) && (
        <AppEventEditor key={editing.id} trigger={editApp} bots={visibleBots} initialBotId={editing.botId}
          onClose={() => setEditing(null)} onSaved={(trigger) => setOpenId(trigger.id)} />
      )}</OverlayPresence>
    </ToolPage>
  );
}

/** While a Mac sleeps no schedule runs: the shell can hold it awake the hour before one is due, plugged in only. */
function RoutineWakeBar() {
  const bridge = typeof window !== "undefined" ? window.ogb?.routines : undefined;
  const [state, setState] = useState<DesktopRoutineWake | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const load = () => bridge.wakeState().then((next) => { if (!cancelled) setState(next); }).catch(() => {});
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [bridge]);
  if (!bridge || !state) return null;
  return (
    <div className="mt-6 flex items-center justify-between gap-4 px-1 text-[12px] text-bui-muted">
      <span>{t("automations.wake")}{state.keepAwake && state.onBattery ? ` ${t("automations.wakeBattery")}` : ""}</span>
      <Switch
        checked={state.keepAwake}
        disabled={busy}
        aria-label={t("automations.wake")}
        onClick={() => {
          setBusy(true);
          bridge.keepAwake(!state.keepAwake).then(setState).catch(() => {}).finally(() => setBusy(false));
        }}
        className="shrink-0 disabled:cursor-wait disabled:opacity-50"
      />
    </div>
  );
}
