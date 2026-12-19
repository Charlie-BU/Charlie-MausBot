import { BuiAction, BuiButton, BuiCheckbox, BuiTextField } from "@/beautiful";
import { useEffect, useState } from "react";
import { browserUnavailableReason } from "@/lib/feature-flags";
import { ChevronDown, ChevronRight, FolderOpen, Plus } from "lucide-react";

import { api, useStore, type Bot } from "@/state/store";
import { useBotEditor } from "./BotEditorContext";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { mcpServersForBot, mcpServersOfBot, mcpSwitch, useMcpServers } from "@/lib/mcp-servers";
import { instanceSupportsLocalComputer, localComputerDisabledReason, localComputerSelectable } from "@/lib/local-computer";
import { placeBlocked, placeFacts, placeHasIssue, placeViewFor, usePlaceSeat, type PlaceSeat } from "@/lib/place-view";
import { shortPath } from "@/lib/short-path";
import { isOwnThreadFolder } from "../../../shared/thread-folder";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { CloudBackendPicker } from "../CloudBackendPicker";
import { placeManagedBy, worksOnChoices, WorksOnGrid, worksOnSelected, type WorksOnMode } from "../WorksOnGrid";
import { Switch } from "../SettingsPrimitives";
import { PhoneAppsCard } from "./PhoneAppsCard";
import { ProposalStatus } from "./ProposalStatus";
import { ToolGroupsCard } from "./ToolGroupsCard";
import { ToolSelectionCard } from "./ToolSelectionCard";
import { BotApiCard } from "./BotApiCard";
import { ToolBudgetLine } from "./ToolBudgetLine";
import { useCloudPlan } from "../ProIntroduction";
import { xResearchAction } from "@/lib/cloud-plan";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useBotApps } from "./useBotApps";
import {
  classifyConnectorTool,
  connectorServiceAccess,
  withServiceGrant,
  type ConnectorVerb,
} from "@/lib/connector-grants";
import { openKeySettings } from "../keys/key-focus";
import { KeysLink } from "../keys/KeysLink";
import type { ConnectorScope, ConnectorScopes } from "../../../shared/connector-scopes";
import type { ConnectorAccount } from "@/lib/connector-status";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";

/**
 * Claude keeps sessions per project folder, so the server pins each task's folder on its first turn. PATCHed directly,
 * not via updateBot: the server validates the path, and a rejected folder must not stick in local state.
 */
export function useWorkingFolder(bot: Pick<Bot, "id" | "cwd">) {
  const { request: api } = useBotEditor();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canPick = Boolean(window.ogb?.pickFolder);

  const save = async (cwd: string | null) => {
    setSaving(true);
    setError(null);
    try {
      await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ cwd }) });
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const pick = async () => {
    const chosen = await window.ogb?.pickFolder?.(bot.cwd);
    if (chosen) void save(chosen);
  };
  return { draft, setDraft, error, saving, canPick, save, pick };
}

export function WorkingFolder({ bot }: { bot: Bot }) {
  const { capabilities } = useDesktopCapabilities();
  const home = capabilities.host.homeDir;
  const { draft, setDraft, error, saving, canPick, save, pick } = useWorkingFolder(bot);
  const task = bot.tasks?.find((t) => t.threadId === bot.threadId);
  const pinned = task?.cwd;
  const pinnedElsewhere = pinned !== undefined && (pinned ?? undefined) !== bot.cwd && !isOwnThreadFolder(pinned, bot.id, bot.threadId);

  return (
    <div className="bui-card min-w-0 p-4">
      <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.folder.title")}</div>
      <div className="mt-0.5 text-[13px] text-bui-muted">{t("botAccess.folder.description")}</div>
      <ProposalStatus bot={bot} kind="chief" />
      {canPick ? (
        <div className="mt-3 flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-bui-control border border-bui-line bg-bui-inset px-3 py-2 font-mono text-[13px] text-bui-ink" title={bot.cwd}>
            {bot.cwd ? shortPath(bot.cwd, home) : <span className="text-bui-muted">{t("botAccess.folder.private")}</span>}
          </div>
          <BuiButton size="sm" onClick={() => void pick()} disabled={saving} className="shrink-0">
            <FolderOpen size={14} /> {t("botAccess.folder.choose")}
          </BuiButton>
          {bot.cwd && (
            <BuiButton variant="ghost" onClick={() => void save(null)} disabled={saving} className="shrink-0">
              {t("botAccess.folder.clear")}
            </BuiButton>
          )}
        </div>
      ) : (
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save((draft ?? bot.cwd ?? "").trim() || null);
          }}
        >
          <BuiTextField
            className="font-mono text-[13px]"
            aria-label={t("botAccess.folder.title")}
            placeholder={t("botAccess.folder.placeholder")}
            value={draft ?? bot.cwd ?? ""}
            onChange={(e) => setDraft(e.target.value)}
          />
          <BuiButton htmlType="submit" disabled={saving || draft === null} className="shrink-0">
            {t("botAccess.folder.save")}
          </BuiButton>
        </form>
      )}
      {error && <div className="mt-2 text-[12px] text-bui-danger">{error}</div>}
      {pinnedElsewhere && (
        <div className="mt-2 text-[12px] text-bui-muted">
          {t("botAccess.folder.pinned", { path: pinned ? shortPath(pinned, home) : t("botAccess.folder.home") })}
        </div>
      )}
    </div>
  );
}

/**
 * Absent list = all enabled; the first flip writes an explicit list so servers added later never silently reach this
 * bot.
 */
export function McpServersCard({ bot, patch }: { bot: Bot; patch: (patch: { mcpServers: string[] | null }) => void }) {
  const { dispatch } = useStore();
  const { servers: all, error, refresh } = useMcpServers();
  const servers = all ? mcpServersOfBot(all, bot.id) : null;
  const mounted = new Set((servers ? mcpServersForBot(servers, bot.mcpServers, bot.id) : []).map((server) => server.name));
  const usesAll = bot.mcpServers == null;

  const toggle = (name: string) => {
    if (!servers || error) return;
    patch({ mcpServers: mcpSwitch(servers, bot.mcpServers, name) });
  };
  const openPlugins = () => {
    dispatch({ type: "toggleSettings", open: false });
    dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
  };

  return (
    <div className="bui-card min-w-0 p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[14px] font-semibold text-bui-ink">{t("connectors.tab.mcp")}</div>
          <div className="mt-0.5 text-[13px] text-bui-muted">
            {t("botAccess.mcpDescription")}
          </div>
          <ProposalStatus bot={bot} kind="owner" />
        </div>
      </div>
      {error && (
        <div role="alert" className="mt-3 text-[12px] text-bui-danger">
          {t("botAccess.mcpRefreshError")} <BuiAction kind="inline" onClick={() => void refresh()} className="underline">{t("connectors.action.retry")}</BuiAction>
        </div>
      )}
      {servers === null ? !error && (
        <div className="mt-3 text-[12px] text-bui-muted">{t("mcp.loading")}</div>
      ) : servers.length === 0 ? (
        <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2 text-[12px] text-bui-muted">{t("botAccess.mcpEmpty")}</div>
      ) : (
        <div className="mt-3 divide-y divide-bui-soft overflow-hidden rounded-bui-control border border-bui-line">
          {servers.map((server) => (
            <div key={server.name} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[13px] text-bui-ink">{server.name}</div>
                {!server.enabled && <div className="text-[12px] text-bui-muted">{t("botAccess.mcpDisabled")}</div>}
                {server.enabled && server.offFor?.includes(bot.id) && <div className="text-[12px] text-bui-muted">{t("mcp.offFor", { bots: bot.name })}</div>}
              </div>
              <Switch
                checked={mounted.has(server.name)}
                disabled={!server.enabled || error}
                aria-label={t("botAccess.mcpAllow", { name: server.name })}
                onClick={() => toggle(server.name)}
                className="disabled:cursor-not-allowed"
              />
            </div>
          ))}
        </div>
      )}
      <ToolBudgetLine botId={bot.id} busy={!!bot.busy} />
      <div className="mt-3 flex items-center gap-2">
        <BuiButton size="sm" onClick={openPlugins}>
          <Plus size={14} /> {t("botAccess.mcpAdd")}
        </BuiButton>
        {!usesAll && servers && servers.length > 0 && (
          <BuiButton variant="ghost" disabled={error} onClick={() => { if (!error) patch({ mcpServers: null }); }}>
            {t("botAccess.mcpUseAll")}
          </BuiButton>
        )}
      </div>
      {bot.busy && <p className="mt-2 text-[12px] text-bui-muted">{t("botAccess.nextTurn")}</p>}
    </div>
  );
}

interface ToolListing {
  name: string;
  description?: string;
}

let connectorToolsCache: { at: number; services: Record<string, ToolListing[]> } | null = null;
let connectorToolsRequest: Promise<Record<string, ToolListing[]>> | null = null;
const CONNECTOR_TOOLS_CACHE_MS = 60_000;

function preloadConnectorTools(force = false): Promise<Record<string, ToolListing[]>> {
  if (!force && connectorToolsCache && Date.now() - connectorToolsCache.at < CONNECTOR_TOOLS_CACHE_MS) {
    return Promise.resolve(connectorToolsCache.services);
  }
  if (connectorToolsRequest) return connectorToolsRequest;
  connectorToolsRequest = api<{ configured?: boolean; services?: Record<string, ToolListing[]> }>("/api/connectors/tools")
    .then((response) => {
      const services = response.services ?? {};
      if (response.configured) connectorToolsCache = { at: Date.now(), services };
      return services;
    })
    .finally(() => {
      connectorToolsRequest = null;
    });
  return connectorToolsRequest;
}

const VERB_ORDER: ConnectorVerb[] = ["read", "draft", "send", "modify", "delete"];
const VERB_LABELS: Record<ConnectorVerb, LocaleKey> = {
  read: "botAccess.grants.verb.read",
  draft: "botAccess.grants.verb.draft",
  send: "botAccess.grants.verb.send",
  modify: "botAccess.grants.verb.modify",
  delete: "botAccess.grants.verb.delete",
};

/**
 * A grants record this build cannot parse renders read-only, never a guess that could destroy fields a newer server
 * understands.
 */
function ConnectorToolsGrants({
  bot,
  patch,
  slugs,
}: {
  bot: Bot;
  patch: ReturnType<typeof useBotSettingsDerived>["patch"];
  slugs: string[];
}) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [tools, setTools] = useState<Record<string, ToolListing[]> | null>(null);
  const [toolsError, setToolsError] = useState<string | null>(null);
  const [lastExplicit, setLastExplicit] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!openSlug || tools || toolsError) return;
    let cancelled = false;
    preloadConnectorTools()
      .then((services) => {
        if (!cancelled) setTools(services);
      })
      .catch((e: unknown) => {
        if (!cancelled) setToolsError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [openSlug, tools, toolsError]);

  const record = bot.connectorTools;
  const recordExists = record !== undefined && record !== null;
  const selectedFor = (slug: string): string[] => {
    const grant = record?.[slug];
    return grant && grant.tools !== "*" ? grant.tools : [];
  };

  const apply = (slug: string, next: { tools: "*" | string[] } | null) => {
    const value = withServiceGrant(record, slug, next, slugs);
    if (value === undefined) return;
    patch({ connectorTools: value });
  };

  const toggleTool = (slug: string, name: string) => {
    const selected = selectedFor(slug);
    const next = selected.includes(name) ? selected.filter((entry) => entry !== name) : [...selected, name];
    if (!next.length) {
      apply(slug, null);
      return;
    }
    setLastExplicit((prev) => ({ ...prev, [slug]: next }));
    apply(slug, { tools: next });
  };

  const allForService = (slug: string) => {
    const selected = selectedFor(slug);
    if (selected.length) setLastExplicit((prev) => ({ ...prev, [slug]: selected }));
    apply(slug, { tools: "*" });
  };

  const leaveAllForService = (slug: string) => {
    const remembered = lastExplicit[slug];
    if (remembered && remembered.length) apply(slug, { tools: remembered });
    else apply(slug, null);
  };

  if (!slugs.length) {
    return <div className="mt-3 text-[12px] text-bui-muted">{t("botAccess.grants.noApps")}</div>;
  }

  return (
    <div className="mt-3">
      <div className="text-[12px] font-medium text-bui-ink">{t("botAccess.grants.header")}</div>
      <div className="mt-0.5 text-[12px] text-bui-muted">{t("botAccess.grants.hint")}</div>
      <div className="mt-2 divide-y divide-bui-soft overflow-hidden rounded-bui-control border border-bui-line">
        {slugs.map((slug) => {
          const access = connectorServiceAccess(record, slug);
          const open = openSlug === slug;
          const grant = record?.[slug];
          const isAll = access.level === "all" && recordExists && grant?.tools === "*";
          const serviceTools = tools?.[slug] ?? [];
          const selected = selectedFor(slug);
          const query = search.trim().toLowerCase();
          const matches = query
            ? serviceTools.filter((tool) => tool.name.toLowerCase().includes(query)
              || (tool.description ?? "").toLowerCase().includes(query))
            : serviceTools;
          const verbCounts = new Map<ConnectorVerb, string[]>();
          for (const tool of serviceTools) {
            const verb = classifyConnectorTool(tool.name);
            if (!verb) continue;
            const bucket = verbCounts.get(verb) ?? [];
            bucket.push(tool.name);
            verbCounts.set(verb, bucket);
          }
          return (
            <div key={slug}>
              <BuiAction kind="row"
                aria-expanded={open}
                onClick={() => {
                  setOpenSlug(open ? null : slug);
                  setSearch("");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left interaction:bg-bui-hover"
              >
                {open ? <ChevronDown size={14} className="shrink-0 text-bui-muted" /> : <ChevronRight size={14} className="shrink-0 text-bui-muted" />}
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-bui-ink">{slug}</span>
                <span className="shrink-0 text-[12px] text-bui-muted">
                  {!access.editable
                    ? t("botAccess.grants.custom")
                    : access.level === "all"
                      ? t("botAccess.grants.allTools")
                      : access.level === "none"
                        ? t("botAccess.grants.noTools")
                        : t("botAccess.grants.toolCount", { count: access.count })}
                </span>
              </BuiAction>
              {open && (
                <div className="border-t border-bui-line bg-bui-inset/40 px-3 py-3">
                  {!access.editable ? (
                    <div className="text-[12px] leading-relaxed text-bui-muted">
                      {t("botAccess.grants.uneditable")}
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <BuiAction kind="chip"
                          onClick={() => (isAll ? leaveAllForService(slug) : allForService(slug))}
                        >
                          {t("botAccess.grants.allTools")}
                        </BuiAction>
                        {recordExists && (
                          <BuiButton size="sm"
                            onClick={() => patch({ connectorTools: null })}
                          >
                            {t("botAccess.grants.allApps")}
                          </BuiButton>
                        )}
                      </div>
                      {toolsError ? (
                        <div className="mt-2 text-[12px] text-bui-muted">
                          {t("botAccess.grants.loadError")}{" "}
                          <BuiAction kind="inline"
                            onClick={() => {
                              setToolsError(null);
                              setTools(null);
                              void preloadConnectorTools(true).then(() => undefined).catch(() => undefined);
                            }}
                          >
                            {t("botAccess.grants.retry")}
                          </BuiAction>
                        </div>
                      ) : tools === null ? (
                        <div className="mt-2 text-[12px] text-bui-muted">{t("botAccess.grants.loading")}</div>
                      ) : serviceTools.length === 0 ? (
                        <div className="mt-2 text-[12px] text-bui-muted">{t("botAccess.grants.noListing")}</div>
                      ) : (
                        <>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {VERB_ORDER.filter((verb) => verbCounts.has(verb)).map((verb) => {
                              const names = verbCounts.get(verb) ?? [];
                              return (
                                <BuiButton size="sm"
                                  key={verb}
                                  title={t("botAccess.grants.verbHint")}
                                  onClick={() => {
                                    const next = [...new Set([...selected, ...names])];
                                    setLastExplicit((prev) => ({ ...prev, [slug]: next }));
                                    apply(slug, { tools: next });
                                  }}
                                >
                                  {t(VERB_LABELS[verb])} · {names.length}
                                </BuiButton>
                              );
                            })}
                          </div>
                          <BuiTextField
                            className="mt-2"
                            placeholder={t("botAccess.grants.search")}
                            aria-label={t("botAccess.grants.search")}
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                          />
                          <div className="mt-2 max-h-64 space-y-0.5 overflow-y-auto">
                            {matches.map((tool) => {
                              const checked = isAll || selected.includes(tool.name);
                              return (
                                <label key={tool.name} className="flex cursor-pointer items-start gap-2 rounded-bui-chip px-1.5 py-1 interaction:bg-bui-hover">
                                  <BuiCheckbox
                                    checked={checked}
                                    disabled={isAll}
                                    onChange={() => toggleTool(slug, tool.name)}
                                    className="mt-0.5"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate font-mono text-[12px] text-bui-ink" title={tool.name}>{tool.name}</span>
                                    {tool.description && (
                                      <span className="block truncate text-[11px] text-bui-muted" title={tool.description}>
                                        {tool.description}
                                      </span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                            {matches.length === 0 && (
                              <div className="px-1.5 py-2 text-[12px] text-bui-muted">{t("botAccess.grants.noMatches")}</div>
                            )}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Research through treg (the X tools and the general research tools): on for every bot whenever this server holds a
 * treg key or a Cloud plan's research credential, and switchable off per bot. */
function ResearchCard({ bot, patch }: { bot: Bot; patch: (patch: { xResearch: boolean }) => void }) {
  const { state, dispatch } = useStore();
  const connecting = xResearchAction(useCloudPlan()?.view ?? null) === "connecting" && state.config?.xResearch?.unavailable !== true;
  const ownKey = state.config?.treg?.configured === true, included = state.config?.xResearch?.included === true;
  const available = ownKey || included;
  const on = bot.xResearch !== false;
  const line = !available ? t(connecting ? "research.connecting" : "research.addKey")
    : !on ? t("research.off") : t(ownKey ? "research.ownOn" : "research.planOn");
  return (
    <div className="flex items-center justify-between gap-4 bui-card min-w-0 p-4" data-testid="access-x-research">
      <div>
        <div className="text-[14px] font-semibold text-bui-ink">{t("research.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">{line}</div>
        {!available && !connecting && (
          <BuiButton className="mt-2" onClick={() => dispatch(openKeySettings("treg"))}>
            {t("research.openKeys")}
          </BuiButton>
        )}
      </div>
      <Switch
        checked={available && on}
        aria-label={t("research.switch")}
        disabled={!available}
        onClick={() => patch({ xResearch: !on })}
        className="disabled:cursor-not-allowed"
      />
    </div>
  );
}

/** On a Team Cloud: whether this bot may add and change the team's shared files, from any chat (an admin's to set). */
function TeamFilesCard({ bot, patch }: { bot: Bot; patch: (patch: { teamFilesEdit: boolean }) => void }) {
  const admin = useOwnerOrAdmin();
  const on = bot.teamFilesEdit === true;
  return (
    <div className="flex items-center justify-between gap-4 bui-card min-w-0 p-4" data-testid="access-team-files">
      <div>
        <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.teamFiles.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">{t(on ? "botAccess.teamFiles.on" : "botAccess.teamFiles.off")}</div>
        {!admin && <div className="mt-0.5 text-[12px] text-bui-muted">{t("botAccess.teamFiles.adminsOnly")}</div>}
      </div>
      <Switch
        checked={on}
        aria-label={t("botAccess.teamFiles.title")}
        disabled={!admin}
        onClick={() => patch({ teamFilesEdit: !on })}
        className="disabled:cursor-not-allowed"
      />
    </div>
  );
}

function RecordStepsRow({ on, browserOn, myChrome, onChange }: { on: boolean; browserOn: boolean; myChrome: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-4 border-t border-bui-line pt-3">
      <div>
        <div className="text-[14px] font-medium text-bui-ink">{t("botAccess.recordSteps.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">
          {!browserOn ? t("botAccess.recordSteps.needsBrowser") : on ? t("botAccess.recordSteps.on") : t("botAccess.recordSteps.off")}
          {browserOn && on && myChrome ? ` ${t("botAccess.recordSteps.myChrome")}` : ""}
        </div>
      </div>
      <Switch
        checked={on && browserOn}
        aria-label={t("botAccess.recordSteps.title")}
        disabled={!browserOn}
        onClick={() => onChange(!on)}
        className="disabled:cursor-not-allowed"
      />
    </div>
  );
}

export function cloudPreferenceShown(bot: Pick<Bot, "computer">, config: { cloudHome?: boolean } | null | undefined): boolean {
  return (!bot.computer || bot.computer === "cloud") && !config?.cloudHome;
}

/**
 * A bot's own VPS server. PATCHed directly, not via updateBot: the server refuses
 * a move while the bot's computer still lives on the old host.
 */
export function VpsAliasField({ bot }: { bot: Bot }) {
  const { request: api } = useBotEditor();
  const { state } = useStore();
  const defaultAlias = state.config?.vps?.sshAlias ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the old server could not be reached: the move went ahead, and this says what may be left there.
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (alias: string | null) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api<{ notice?: string }>(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ vpsAlias: alias }) });
      setNotice(saved?.notice ?? null);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const value = draft ?? bot.vpsAlias ?? "";
  return (
    <div className="mt-3 rounded-bui-control bg-bui-inset p-3">
      <div className="text-[13px] text-bui-ink">{t("botAccess.cloud.server")}</div>
      <div className="mt-0.5 text-[12px] text-bui-muted">
        {defaultAlias
          ? t("botAccess.cloud.serverDefault", { alias: defaultAlias })
          : t("botAccess.cloud.serverNoDefault")} <KeysLink id="vps" />
      </div>
      <form
        className="mt-2 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save(value.trim() || null);
        }}
      >
        <BuiTextField
          className="font-mono text-[13px]"
          placeholder={defaultAlias || t("botAccess.cloud.serverPlaceholder")}
          value={value}
          aria-label={t("botAccess.cloud.server")}
          onChange={(e) => setDraft(e.target.value)}
        />
        <BuiButton
          htmlType="submit"
          disabled={saving || draft === null}
          className="shrink-0"
        >
          {t("botAccess.cloud.serverSave")}
        </BuiButton>
      </form>
      {error && <div className="mt-2 text-[12px] text-bui-danger">{error}</div>}
      {notice && <div role="status" className="mt-2 break-words text-[12px] text-bui-muted">{notice}</div>}
    </div>
  );
}

export function CloudPreference({ bot, patch }: { bot: Bot; patch: ReturnType<typeof useBotSettingsDerived>["patch"] }) {
  const { state } = useStore();
  const { draft } = useBotEditor();
  if (!cloudPreferenceShown(bot, state.config)) return null;
  return (
    <>
      {!bot.computer && !draft && (
        <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2.5 text-[12px] leading-relaxed text-bui-muted">
          <span className="font-medium text-bui-ink">{t("botAccess.cloud.autoTitle")}</span>{" "}
          {t("botAccess.cloud.autoDescription")}
        </div>
      )}
      <CloudBackendPicker
        value={bot.cloudBackend ?? "box"}
        onChange={(backend) => patch({ cloudBackend: backend })}
      />
      {/* A saved bot only: a new bot starts on the default server, and new-bot defaults never name one. */}
      {bot.cloudBackend === "vps" && !draft && <VpsAliasField bot={bot} />}
      {!bot.computer && bot.cloudBackend === "vps" && (
        <div className="mt-3 flex items-center justify-between gap-4 rounded-bui-control bg-bui-inset px-3 py-2.5">
          <div className="min-w-0">
            <div className="text-[13px] text-bui-ink">{t("botAccess.cloud.startVps")}</div>
            <div className="mt-0.5 text-[12px] text-bui-muted">
              {t("botAccess.cloud.startVpsDescription")}
            </div>
          </div>
          <Switch
            checked={Boolean(bot.autoStartVps)}
            aria-label={t("botAccess.cloud.startVps")}
            onClick={() => patch({ autoStartVps: !bot.autoStartVps })}
          />
        </div>
      )}
    </>
  );
}

function DraftWorksOn({ bot, patch, seat }: { bot: Bot; patch: ReturnType<typeof useBotSettingsDerived>["patch"]; seat: PlaceSeat }) {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const providerSupportsLocal = instanceSupportsLocalComputer(state.instances, bot);
  const localReason = localComputerDisabledReason({ capabilities, providerSupportsLocal });
  const named = { ...bot, name: bot.name || t("sidebar.newBotSimple") };
  const options = worksOnChoices(state.config, capabilities).map(([mode, labelKey, descriptionKey, Icon]) => {
    const view = placeViewFor(placeFacts({
      bot: named, place: mode ?? "auto", seat, config: state.config, instances: state.instances,
      local: {
        ready: localComputerSelectable({ capabilities, providerSupportsLocal }),
        reason: localReason ?? t("computer.unavailableLocal"),
      },
    }));
    const managedBy = placeManagedBy(mode, bot.cloudBackend, state.config?.managedPolicy);
    return {
      mode, labelKey, descriptionKey, Icon, view, managedBy,
      selected: worksOnSelected(mode, bot.computer, capabilities),
      disabled: Boolean(managedBy) || placeBlocked(view),
      issue: !managedBy && placeHasIssue(view),
      note: placeHasIssue(view) ? view.line : mode === "local" ? localReason ?? undefined : undefined,
    };
  });
  const choose = (mode: WorksOnMode) => patch(mode === "browser" ? { computer: mode, browser: true } : { computer: mode });
  return <>
    <div className="text-[14px] font-semibold text-bui-ink">{t("computer.worksOn")}</div>
    <p className="mt-1 text-[12px] leading-5 text-bui-muted">{t(state.config?.cloudHome ? "computer.worksOnHintCloudHome" : "computer.worksOnHint")}</p>
    <WorksOnGrid options={options} onSelect={choose} />
  </>;
}

export type AccessPart = "worksOn" | "folder" | "apps" | "phone" | "xResearch" | "teamFiles" | "mcp" | "tools" | "browser" | "webhooks" | "always";

export function AccessSection({
  bot,
  derived,
  parts,
}: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  parts?: readonly AccessPart[];
}) {
  const { draft } = useBotEditor();
  const { state, dispatch } = useStore();
  const {
    patch,
    canUseConnectedApps,
    connectedAppsConfigured,
    connectedAppsEnabled,
    connectorGrantState,
    canUseBrowser,
    desktopBrowser,
    browserBlockedOnWindows,
    browserFeature,
    browserAllowed,
    browserEnabled,
  } = derived;
  const browserInstallable = state.config?.browserEngine?.installable === true;
  const { capabilities } = useDesktopCapabilities();
  const placeSeat = usePlaceSeat(state.config, capabilities);
  const worksOn = placeViewFor(placeFacts({
    bot, place: bot.computer ?? "auto", seat: placeSeat, config: state.config, instances: state.instances,
  }));
  // The same list the Vault tab shows: Composio's connected accounts plus the native Email connection.
  const apps = useBotApps(bot);
  const inventoryReady = apps.phase === "ready";
  const connectedSlugs = apps.connectedSlugs;
  const appLabels = Object.fromEntries(apps.apps.map((app) => [app.slug, app.label]));
  const appAccounts = Object.fromEntries(apps.apps.map((app) => [app.slug, app.accounts ?? []]));

  const webhooks = state.webhooks.filter((webhook) => webhook.botId === bot.id);
  const alwaysAllow = bot.alwaysAllow ?? [];
  const shows = (part: AccessPart) => !parts || parts.includes(part);

  return (
    <div className="flex flex-col gap-4">
      {shows("worksOn") && <div className="bui-card min-w-0 p-4" data-testid="access-works-on">
        {draft ? <DraftWorksOn bot={bot} patch={patch} seat={placeSeat} /> : <>
          <div className="text-[14px] font-semibold text-bui-ink">{t("access.worksOn", { name: bot.name, short: worksOn.short })}</div>
          <ProposalStatus bot={bot} kind="owner" />
          <BuiButton size="sm"
            onClick={() => {
              dispatch({ type: "toggleSettings", open: false });
              dispatch({ type: "toggleComputer", open: true });
            }}
            className="mt-3"
          >
            {t("place.action.openComputerPanel")}
          </BuiButton>
        </>}
        <CloudPreference bot={bot} patch={patch} />
      </div>}

      {shows("folder") && <WorkingFolder bot={bot} />}

      {shows("apps") && <div className="bui-card min-w-0 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.apps.title")}</div>
            <div className="mt-0.5 text-[13px] text-bui-muted">
              {!connectedAppsConfigured
                ? t("botAccess.apps.connectInSettings")
                : !canUseConnectedApps
                  ? t("botAccess.apps.modelUnsupported")
                  : connectedAppsEnabled
                    ? connectorGrantState === "partial"
                      ? t("botAccess.apps.partial")
                      : connectorGrantState === "none"
                        ? t("botAccess.apps.none")
                        : t("botAccess.apps.enabled")
                    : t("botAccess.apps.disabled")}
            </div>
            <ProposalStatus bot={bot} kind="owner" />
          </div>
          <Switch
            checked={connectedAppsEnabled}
            aria-label={t("botAccess.apps.allow")}
            disabled={
              !connectedAppsEnabled && (!connectedAppsConfigured || !canUseConnectedApps)
            }
            onClick={() => patch({ composio: !connectedAppsEnabled })}
            title={
              !connectedAppsEnabled && !connectedAppsConfigured
                ? t("botAccess.apps.connectFirst")
                : !connectedAppsEnabled && !canUseConnectedApps
                  ? t("botAccess.apps.modelUnsupportedShort")
                  : undefined
            }
            className="disabled:cursor-not-allowed"
          />
        </div>
        {connectedAppsEnabled && inventoryReady && (
          <>
            {!draft && <ConnectorScopesControl connectedSlugs={connectedSlugs} labels={appLabels} accounts={appAccounts} scopes={bot.connectorScopes} onChange={(connectorScopes) => patch({ connectorScopes })} />}
            <ConnectorToolsGrants bot={bot} patch={patch} slugs={connectedSlugs} />
          </>
        )}
        {connectedAppsEnabled && connectedAppsConfigured && (
          <BuiButton size="sm"
            onClick={() => {
              dispatch({ type: "toggleSettings", open: false });
              dispatch({ type: "togglePlugins", open: true, surface: "apps" });
            }}
            className="mt-3"
          >
            <Plus size={14} /> {t("botAccess.connectApp")}
          </BuiButton>
        )}
      </div>}

      {shows("phone") && <PhoneAppsCard bot={bot} patch={patch} />}
      {shows("mcp") && <McpServersCard bot={bot} patch={patch} />}
      {!draft && shows("tools") && <ToolGroupsCard bot={bot} patch={patch} />}
      {shows("tools") && <ToolSelectionCard key={bot.id} bot={bot} engineKind={derived.engine?.driverKind} />}

      {shows("browser") && <div className="bui-card min-w-0 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.browser.title")}</div>
            <div className="mt-0.5 text-[13px] text-bui-muted">
              {!desktopBrowser
                ? browserBlockedOnWindows && !browserInstallable
                  ? t("botAccess.browser.windowsUnavailable")
                  : browserUnavailableReason(state.config)
                : !browserFeature
                  ? t("botAccess.browser.disabledInSettings")
                  : !canUseBrowser
                    ? t("botAccess.browser.modelUnsupported")
                    : bot.computer === "off"
                      ? t("botAccess.browser.off")
                      : browserEnabled
                        ? t("botAccess.browser.enabled")
                        : t("botAccess.browser.disabled")}
            </div>
            <ProposalStatus bot={bot} kind="owner" />
          </div>
          <Switch
            checked={browserEnabled && bot.computer !== "off"}
            aria-label={t("botAccess.browser.allow")}
            disabled={
              bot.computer === "off" ||
              (!browserEnabled && ((!desktopBrowser && !browserInstallable) || !browserFeature || !canUseBrowser))
            }
            onClick={() => patch({ browser: !browserAllowed })}
            title={bot.computer === "off" ? t("botAccess.browser.offShort") : undefined}
            className="disabled:cursor-not-allowed"
          />
        </div>
        {!draft && (
          <RecordStepsRow
            on={bot.recordBrowserSteps === true}
            browserOn={browserEnabled && bot.computer !== "off"}
            myChrome={state.config?.browserEngine?.myChrome === true && (state.config?.browserProfiles ?? []).some((profile) => profile.id === bot.browserProfile && profile.browser === "chrome")}
            onChange={(recordBrowserSteps) => patch({ recordBrowserSteps })}
          />
        )}
      </div>}

      {!draft && shows("xResearch") && <ResearchCard bot={bot} patch={patch} />}

      {!draft && shows("teamFiles") && state.config?.team && <TeamFilesCard bot={bot} patch={patch} />}

      {!draft && shows("webhooks") && <BotApiCard bot={bot} />}

      {!draft && shows("webhooks") && <div className="bui-card min-w-0 p-4">
        <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.webhooks.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">{t("botAccess.webhooks.description")}</div>
        <ProposalStatus bot={bot} kind="owner" />
        {webhooks.length === 0 ? (
          <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2 text-[12px] text-bui-muted">{t("botAccess.webhooks.empty")}</div>
        ) : (
          <div className="mt-3 divide-y divide-bui-soft overflow-hidden rounded-bui-control border border-bui-line">
            {webhooks.map((webhook) => (
              <div key={webhook.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] text-bui-ink">{webhook.name}</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                    webhook.enabled ? "bg-bui-tint text-bui-link" : "bg-bui-canvas text-bui-muted",
                  )}
                >
                  {webhook.enabled ? t("botAccess.webhooks.active") : t("botAccess.webhooks.paused")}
                </span>
                <span className="shrink-0 text-[12px] tabular-nums text-bui-muted">
                  {t("botAccess.webhooks.deliveries", { count: webhook.deliveryCount })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>}

      {!draft && shows("always") && <div className="bui-card min-w-0 p-4">
        <div className="text-[14px] font-semibold text-bui-ink">{t("botAccess.always.title")}</div>
        <div className="mt-0.5 text-[13px] text-bui-muted">{t("botAccess.always.description")}</div>
        <ProposalStatus bot={bot} kind="owner" />
        {alwaysAllow.length === 0 ? (
          <div className="mt-3 rounded-bui-control bg-bui-inset px-3 py-2 text-[12px] text-bui-muted">{t("botAccess.always.empty")}</div>
        ) : (
          <div className="mt-3 divide-y divide-bui-soft overflow-hidden rounded-bui-control border border-bui-line">
            {alwaysAllow.map((entry) => (
              <div key={entry} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-bui-ink">{entry}</span>
                <BuiButton size="sm"
                  aria-label={t("botAccess.always.remove", { entry })}
                  onClick={() => patch({ alwaysAllow: alwaysAllow.filter((key) => key !== entry) })}
                  className="shrink-0"
                >
                  {t("botAccess.always.removeButton")}
                </BuiButton>
              </div>
            ))}
          </div>
        )}
      </div>}

    </div>
  );
}

export function ConnectorScopesControl({ connectedSlugs, labels = {}, accounts = {}, scopes, onChange }: {
  connectedSlugs: string[];
  /** display names by slug; a slug without one shows as itself */
  labels?: Record<string, string>;
  /** each app's connected accounts; an app with two or more can be limited to some of them */
  accounts?: Record<string, ConnectorAccount[]>;
  scopes: ConnectorScopes | undefined;
  onChange: (scopes: ConnectorScopes | null) => void;
}) {
  const limited = scopes !== undefined;
  const slugs = [...new Set([...connectedSlugs, ...Object.keys(scopes?.apps ?? {})])].sort();
  const emit = (apps: ConnectorScopes["apps"], limits: Record<string, string[]>) =>
    onChange(Object.keys(limits).length ? { apps, accounts: limits } : { apps });
  const setScope = (slug: string, scope: ConnectorScope | null) => {
    const apps = { ...scopes?.apps };
    const limits = { ...scopes?.accounts };
    if (scope) apps[slug] = scope;
    else {
      delete apps[slug];
      delete limits[slug];
    }
    emit(apps, limits);
  };
  // No limit means every account, also ones connected later; once a box is changed the ticked ids stay a limit, so a
  // later account is allowed only when it is ticked too. Ids no longer connected are dropped.
  const connectedIds = (slug: string) => (accounts[slug] ?? []).map((account) => account.id);
  const allowedIds = (slug: string) => scopes?.accounts?.[slug]?.filter((id) => connectedIds(slug).includes(id)) ?? connectedIds(slug);
  const setAccount = (slug: string, id: string, on: boolean) => {
    const ids = allowedIds(slug).filter((one) => one !== id).concat(on ? [id] : []);
    emit({ ...scopes?.apps }, { ...scopes?.accounts, [slug]: ids });
  };
  return <div className="mt-3">
    <div className="flex items-center justify-between gap-4">
      <div className="text-[13px] text-bui-muted">
        {limited ? t("botAccess.scopes.limited") : t("botAccess.scopes.unlimited")}
      </div>
      <Switch checked={limited} aria-label={t("botAccess.scopes.limitLabel")} onClick={() => onChange(limited ? null : { apps: {} })} />
    </div>
    {limited && <div className="mt-2 flex flex-col divide-y divide-bui-line/20 rounded-bui-control bg-bui-inset">
      {!slugs.length && <div className="px-3 py-2 text-[12px] text-bui-muted">{t("botAccess.scopes.empty")}</div>}
      {slugs.map((slug) => <div key={slug} className="flex flex-wrap items-center justify-between gap-3 px-3 py-1.5">
        <span className="min-w-0 text-[13px] text-bui-ink">{labels[slug] ?? slug}{!connectedSlugs.includes(slug) && <span className="ml-2 text-[11px] text-bui-muted">{t("botAccess.scopes.notConnected")}</span>}</span>
        <div className="flex shrink-0 gap-0.5 rounded-bui-chip bg-bui-surface p-0.5" role="group" aria-label={t("botAccess.scopes.accessLabel", { app: slug })}>
          {([[null, t("botAccess.scopes.off"), t("botAccess.scopes.offHint")], ["read", t("botAccess.scopes.read"), t("botAccess.scopes.readHint")], ["write", t("botAccess.scopes.readWrite"), t("botAccess.scopes.readWriteHint")]] as const).map(([value, label, hint]) =>
            <BuiAction kind="tab" key={label} title={hint} aria-pressed={(scopes?.apps[slug] ?? null) === value} onClick={() => setScope(slug, value)}
              className={cn("rounded px-2 py-0.5 text-[12px] font-medium", (scopes?.apps[slug] ?? null) === value ? "bg-bui-canvas text-bui-ink" : "text-bui-muted hover:text-bui-ink")}>{label}</BuiAction>)}
        </div>
        {scopes?.apps[slug] && ((accounts[slug]?.length ?? 0) > 1 || scopes.accounts?.[slug]) && <fieldset className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
          <legend className="sr-only">{t("botAccess.scopes.accountsLabel")}</legend>
          <span aria-hidden className="text-[12px] text-bui-muted">{t("botAccess.scopes.accountsLabel")}</span>
          {(accounts[slug] ?? []).map((account) => {
            const allowed = allowedIds(slug);
            const on = allowed.includes(account.id);
            return <label key={account.id} className="flex items-center gap-1.5 text-[12px] text-bui-ink">
              <BuiCheckbox checked={on} disabled={on && allowed.length === 1} onChange={(event) => setAccount(slug, account.id, event.target.checked)} />
              {account.alias ?? account.id}
            </label>;
          })}
        </fieldset>}
      </div>)}
    </div>}
  </div>;
}
