import { BuiButton, BuiEmpty, BuiSearch, GlideMenu } from "@/beautiful";
import { BotAvatar } from "./Avatar";
import { BotPanelTabs, tabForSection, tabIncludesSection, type BotPanelTabId } from "./bot-settings/BotPanelTabs";
import { keyboardFocusTarget } from "@/lib/keyboard-focus-target";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useStore, type Bot, type BotSettingsSection } from "@/state/store";
import { cn } from "@/lib/cn";
import { useCaptionChrome } from "./DesktopCapabilities";
import { BOT_SECTIONS, appSearchPhase, searchEmptyText, sectionLabel, sectionMatches } from "./bot-settings/sections";
import { useBotApps } from "./bot-settings/useBotApps";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { OverviewSection } from "./bot-settings/OverviewSection";
import { IdentitySection } from "./bot-settings/IdentitySection";
import { SlackSection } from "./bot-settings/SlackSection";
import { useSlackManagementUrl } from "./bot-settings/useSlackManagement";
import { SoulSection } from "./bot-settings/SoulSection";
import { SkillsSection } from "./bot-settings/SkillsSection";
import { MemorySection } from "./bot-settings/MemorySection";
import { FollowupsSection } from "./bot-settings/FollowupsSection";
import { RoutinesSection } from "./bot-settings/RoutinesSection";
import { AccessSection } from "./bot-settings/AccessSection";
import { ModelSection } from "./bot-settings/ModelSection";
import { PermissionsSection } from "./bot-settings/PermissionsSection";
import { VoiceSection } from "./bot-settings/VoiceSection";
import { HistorySection } from "./bot-settings/HistorySection";
import { UsageSection } from "./bot-settings/UsageSection";
import { VisibilitySection } from "./bot-settings/VisibilitySection";
import { t } from "@/lib/i18n";
import { LibraryTab, type LibraryPage } from "./bot-panel/LibraryTab";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape } from "./RightSidePanel";
import { HistoryRollbackDialog, useBotHistory, useBotOverview } from "./bot-settings/useBotOverview";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { ShareBotButton, useTeamName } from "./bot-access/ShareBotButton";

/** Where the Library's memory, skills and folder rows lead in Advanced settings. */
const LIBRARY_LINKS: Record<LibraryPage, BotSettingsSection> = { memory: "memory", skills: "skills", folder: "access" };

export function BotSettingsDialog({ bot, overlay = false, closing = false }: {
  bot: Bot;
  overlay?: boolean;
  closing?: boolean;
}) {
  const { state, dispatch } = useStore();
  const section = state.botSettingsSection;
  const derived = useBotSettingsDerived(bot);
  const dialogRef = useRef<HTMLElement | null>(null);
  const { dragProps } = useCaptionChrome();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<BotPanelTabId>("all");
  const collapsed = !state.botSettingsExpandAccordion;
  const q = query.trim().toLowerCase();

  const slackUrl = useSlackManagementUrl(bot.id);
  const ownerOrAdmin = useOwnerOrAdmin();
  const teamName = useTeamName();
  const sections = BOT_SECTIONS
    .filter((entry) => entry.id !== "slack" || slackUrl !== null)
    .filter((entry) => entry.id !== "visibility" || (typeof window !== "undefined" && !window.ogb && ownerOrAdmin === true && !teamName));
  // Connected apps load only once the person searches; their names find the Access section.
  const searchApps = useBotApps(bot, q !== "");
  const appNames = searchApps.apps.flatMap((app) => [app.label, app.slug]);
  const detail = collapsed ? undefined : sections.find(entry => entry.id === section);
  const visibleSections = sections.filter(entry => tabIncludesSection(tab, entry.id) && sectionMatches(entry, q, appNames));
  const canExpand = detail && !overlay && !state.computerOpen && !state.inspectorOpen && !state.notificationsOpen;
  const previous = useRef<BotSettingsSection | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const back = () => dispatch({ type: "toggleSettings", open: true });
  const close = () => dispatch({ type: "toggleSettings", open: false });

  useRightSidePanelEscape("bot-settings", !closing, () => {
    if (detail) back();
    else if (query) setQuery("");
    else close();
  });

  const { overview, overviewError, prompt, promptError } = useBotOverview(bot, {
    overview: section === "overview",
    prompt: section === "overview",
  });
  const history = useBotHistory(bot, section === "history");

  // A link from another section (or the chat) can point outside the current filter.
  useEffect(() => {
    if (!detail) return;
    if (!tabIncludesSection(tab, detail.id)) setTab(tabForSection(detail.id));
    if (q && !sectionMatches(detail, q, appNames)) setQuery("");
  }, [detail, tab, q, appNames]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (closing || !dialog) return;
    const opener = keyboardFocusTarget();
    dialog.focus({ preventScroll: true });
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [closing]);

  useLayoutEffect(() => {
    const panel = dialogRef.current;
    if (!panel || closing) return;
    const from = previous.current;
    previous.current = detail?.id ?? null;
    if (detail) {
      if (body.current) body.current.scrollTop = 0;
      panel.querySelector<HTMLElement>("[data-bot-settings-back]")?.focus({ preventScroll: true });
      panel.querySelector(`[data-bot-settings-section="${detail.id}"]`)?.scrollIntoView?.({ block: "nearest" });
    } else if (from && (document.activeElement === document.body || body.current?.contains(document.activeElement))) {
      const row = panel.querySelector<HTMLElement>(`[data-bot-settings-section="${from}"] button`);
      (row ?? panel.querySelector<HTMLElement>("input[type=search]"))?.focus({ preventScroll: true });
      row?.scrollIntoView?.({ block: "nearest" });
    }
  }, [detail, closing]);

  const renderSectionBody = (id: (typeof BOT_SECTIONS)[number]["id"]) => {
    switch (id) {
      case "overview":
        return overview === null && overviewError ? (
          <div className="rounded-bui-card bg-bui-surface p-4 text-[13px] text-bui-muted">{t("botSettings.overviewFailed")}</div>
        ) : (
          <OverviewSection
            overview={overview}
            refreshError={overview !== null && overviewError}
            prompt={prompt}
            promptError={promptError}
            onOpen={(target) => dispatch({ type: "toggleSettings", open: true, section: target })}
            onSetup={derived.canCoordinate && !bot.busy ? () => {
              dispatch({ type: "toggleSettings", open: false });
              dispatch({ type: "send", botId: bot.id, text: "/setup", threadId: bot.threadId });
            } : undefined}
          />
        );
      case "identity":
        return (
          <IdentitySection
            bot={bot}
            patch={derived.patch}
            activeState={derived.activeState}
            mascotMotion={derived.mascotMotion}
          />
        );
      case "soul":
        return <SoulSection bot={bot} patch={derived.patch} />;
      case "slack":
        return slackUrl ? <SlackSection managementUrl={slackUrl} /> : null;
      case "skills":
        return <SkillsSection bot={bot} />;
      case "memory":
        return <MemorySection bot={bot} active={!collapsed && section === "memory"} onToggle={(enabled) => derived.patch({ memoryEnabled: enabled })} />;
      case "library":
        return <LibraryTab bot={bot} onOpen={(page) => dispatch({ type: "toggleSettings", open: true, section: LIBRARY_LINKS[page] ?? "overview" })} />;
      case "followups":
        return <FollowupsSection key={bot.id} botId={bot.id} />;
      case "routines":
        return <RoutinesSection bot={bot} routines={derived.botRoutines} runs={state.routineRuns} />;
      case "access":
        return <AccessSection bot={bot} derived={derived} />;
      case "model":
        return <ModelSection bot={bot} />;
      case "permissions":
        return <PermissionsSection bot={bot} derived={derived} />;
      case "voice":
        return <VoiceSection bot={bot} derived={derived} />;
      case "visibility":
        return <VisibilitySection bot={bot} />;
      case "history":
        return history.rows === null && history.error ? (
          <div className="rounded-bui-card bg-bui-surface p-4 text-[13px] text-bui-muted">{t("botSettings.historyFailed")}</div>
        ) : (
          <HistorySection
            bot={bot}
            rows={history.rows}
            refreshError={history.rows !== null && history.error}
            onRollback={history.requestRollback}
            rollingBack={history.rollingBack || !history.revision}
          />
        );
      case "usage":
        return <UsageSection bot={bot} />;
      default:
        return null;
    }
  };

  return (
    <>
      <RightSidePanel
        ref={dialogRef}
        role="dialog"
        data-right-side-panel="bot-settings"
        aria-labelledby="bot-settings-title"
        tabIndex={-1}
        data-side-panel-motion={closing ? "out" : "in"}
        inert={closing}
        aria-hidden={closing || undefined}
        style={{ "--side-panel-width": canExpand ? "var(--bui-bot-expanded)" : "min(420px, 42vw)" } as CSSProperties}
        className={cn("bui-bot-settings absolute inset-0 z-40 min-w-0 outline-none max-md:w-full!", overlay ? "md:inset-y-0 md:left-auto md:right-0 md:shadow-bui-overlay" : "md:static md:z-auto")}
      >
        <RightSidePanelHeader {...dragProps} className="mb-2 px-4" label={t("botSettings.simple.close")} onClose={close}>
          <span id="bot-settings-title" className="flex min-h-7 min-w-0 flex-1 items-center gap-2.5">
            <span aria-hidden="true" className="flex shrink-0"><BotAvatar bot={bot} size={28} animated={false} /></span>
            <span className="truncate text-[16px] font-semibold tracking-tight" dir="auto">{bot.name}</span>
          </span>
          <ShareBotButton bot={bot} />
        </RightSidePanelHeader>

        <div className="shrink-0 space-y-2 border-b border-dashed border-bui-line px-4 pb-3 pt-1">
          <BuiSearch value={query} label={t("botSettings.searchAria")} placeholder={t("botSettings.search")}
            onChange={value => {
              if (!q && value.trim()) setTab("all");
              setQuery(value);
              if (detail) back();
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.defaultPrevented) return;
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                dialogRef.current?.querySelector<HTMLElement>(detail ? "[data-bot-settings-back]" : "[data-bot-settings-section] button")?.focus();
              }
            }} />
          <BotPanelTabs value={tab} onChange={next => { setTab(next); if (detail) back(); }} />
        </div>

        <div className="bui-bot-panes" data-expanded={!!detail}>
          <GlideMenu role="navigation" className="bui-bot-directory bui-scroll" aria-label={t("newBot.sections")}>
            {!visibleSections.length && <div role="status"><BuiEmpty description={searchEmptyText(query.trim(), appSearchPhase(searchApps))} /></div>}
            {visibleSections.map(entry => {
              const { id, icon: Icon } = entry;
              const open = detail?.id === id;
              const label = sectionLabel(entry);
              return <div key={id} data-bot-settings-section={id}>
                <BuiButton className="bui-menu-item" variant="ghost" data-glide-row="" aria-expanded={open} aria-current={open ? "page" : undefined} data-bui-hint={label} data-hint-truncated=""
                  onClick={() => open ? back() : dispatch({ type: "toggleSettings", open: true, section: id })}>
                  <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-bui-muted" />
                  <span className="min-w-0 flex-1 truncate" data-truncate="">{label}</span>
                  <ChevronRight size={14} aria-hidden className="bui-bot-chevron shrink-0 text-bui-faint rtl:-scale-x-100" />
                </BuiButton>
              </div>;
            })}
          </GlideMenu>
          <div className="bui-bot-detail" hidden={!detail} data-bot-settings-detail={detail?.id}>
            {detail && <div className="flex shrink-0 items-center gap-2 px-3 py-2.5">
              <BuiButton variant="ghost" size="sm" data-bot-settings-back aria-label={t("rail.back")} onClick={back} icon={<ArrowLeft size={16} className="rtl:-scale-x-100" aria-hidden />} />
              <h3 className="min-w-0 truncate text-[14px] font-semibold">{sectionLabel(detail)}</h3>
            </div>}
            <div ref={body} className="bui-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-1">
              {sections.map(({ id }) => {
                const active = id === detail?.id;
                // Keep the memory editor mounted so navigating away never discards unsaved text.
                if (!active && id !== "memory") return null;
                return <div key={id} hidden={!active} inert={!active}>{renderSectionBody(id)}</div>;
              })}
            </div>
          </div>
        </div>
      </RightSidePanel>
      <HistoryRollbackDialog history={history} returnFocusRef={dialogRef} />
    </>
  );
}
