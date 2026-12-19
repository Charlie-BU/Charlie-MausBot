import { BuiAction, BuiAlert, BuiButton, BuiDialogBody, BuiModal, BuiSearch, BuiTextField } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, RefreshCw, Server, TriangleAlert, X } from "lucide-react";
import { api, useStore, type Bot, type InstanceInfo } from "@/state/store";
import { cn } from "@/lib/cn";
import { activeLocale, intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { readCachedInventory } from "@/lib/connected-apps-cache";
import { connectorStatusMemory, preloadConnectedApps, rememberConnectorStatus } from "@/lib/connected-apps";
import { reserveConnectionPage, reusableConnectionUrl, type PendingAuthorization } from "@/lib/connector-oauth";
import { mcpSignInLink } from "@/lib/mcp-sign-in";
import { pollConnector } from "@/lib/connector-poll";
import { connectorConnect } from "@/lib/product-events";
import { managedConnectorUnavailableReason } from "../../shared/connector-availability";
import { isConnectorToolGrantShape } from "@/lib/connector-grants";
import {
  accountAliasTaken,
  accountToReconnect,
  connectedInventoryCopy,
  connectorActionLabel,
  disconnectAccountConfirmation,
  hasActiveConnection,
  needsReconnect,
  requiresAccountAlias,
  type ConnectorAccount,
  type ConnectorInventoryPhase,
  type ConnectorStatus,
} from "@/lib/connector-status";
import { BotAvatar } from "./Avatar";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";
import { appCategoryLabel, CATEGORY_SECTION_SIZE, catalogSections, connectorDescription, inCategory, rankCategories } from "@/lib/app-catalog";
import { McpServersPanel } from "./McpServersPanel";
import { HOSTED_MCP_APPS, mcpServerConnected, ownMcpServer, type HostedApp, type HostedConnections } from "@/lib/hosted-mcp-apps";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { useSuggestedApps } from "@/lib/app-suggestions";
import { matchesCatalogSearch } from "../../shared/app-suggestions";
import { EmailCard } from "./EmailCard";
import { PostizCard } from "./PostizCard";
import { POSTIZ_CATALOG_CARD, POSTIZ_SEARCH } from "@/lib/postiz";
import { X_CARD_SEARCH, XCard } from "./XCard";
import { mergeCompleteConnectorStatus, mergeCurrentConnectorStatus, onlyLatestConnectorResponses } from "@/lib/connector-status-merge";
import { openBotSettings } from "./bot-panel/panel-link";
import { openKeySettings } from "./keys/key-focus";
import { lacksAdminScope } from "@/lib/admin-scope";
import { SavedKeysReset } from "./SavedKeysReset";
import { botAppScope } from "@/lib/bot-app-access";
import { AppGrantPrompt, botsForApps, useAppGrants } from "./AppGrantPrompt";
import { ConfirmDialog } from "./ConfirmDialog";
import { ServiceIcon, type ToolkitCard } from "./ServiceIcon";
import { AppsSection } from "./AppsSection";
export { ServiceIcon, type ToolkitCard } from "./ServiceIcon";

export { disconnectAccountConfirmation } from "@/lib/connector-status";
export { preloadConnectedApps, type ConnectorInventory } from "@/lib/connected-apps";

export function botsWithLimitedServiceTools(bots: Bot[], instances: InstanceInfo[], slug: string): Bot[] {
  return bots.filter((bot) => {
    if (bot.hidden || bot.composio === false) return false;
    if (!instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)
      ?.capabilities?.composioMcp) return false;
    const record: unknown = bot.connectorTools;
    if (!record || typeof record !== "object" || Array.isArray(record)) return false;
    const grant = (record as Record<string, unknown>)[slug];
    if (grant === undefined) return true;
    return !isConnectorToolGrantShape(grant) || grant.tools !== "*";
  });
}

/** Whether a hosted app's card shows: it matches the search, and the filter is All, or Connected and it isn't known to be
 * disconnected (unknown while its servers load). */
export function hostedShown(app: HostedApp, search: string, filter: AppsFilter, connected: HostedConnections | null): boolean {
  const matches = !search || `${app.label} ${app.keywords} ${t(app.description)}`.toLowerCase().includes(search.toLowerCase().trim());
  return matches && (filter === "all" || (filter === "connected" && connected?.[app.id] !== false));
}

export type ConnectorSetup = "ready" | "needs-setup" | "service-unavailable";

export function connectorSetupNotice(state: {
  loading: boolean;
  configured: boolean;
  stale: boolean;
  setup: ConnectorSetup | undefined;
  remoteClient: boolean;
}): { key: LocaleKey; tone: "info" | "warning" } | null {
  if (state.loading || state.configured || state.stale) return null;
  if (state.setup === "needs-setup") {
    return { key: state.remoteClient ? "connectors.setupNeededRemote" : "connectors.setupNeeded", tone: "info" };
  }
  return { key: "connectors.notConfigured", tone: "warning" };
}

export interface CatalogPagination {
  items: number;
  totalItems?: number;
  stalled: boolean;
  reason?: string;
}

export type AppsFilter = "all" | "connected" | "mcp";

export const APPS_PREVIEW_COUNT = 48;

export const USED_BY_AVATAR_SIZE = 16;

export function botsUsingService(bots: Bot[], instances: InstanceInfo[], slug: string): Bot[] {
  return botsForApps(bots, instances).filter((bot) => botAppScope(bot, slug) !== null);
}

export function PluginsPanel() {
  const { state, dispatch } = useStore();
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const surface = state.pluginsSurface;
  const [cards, setCards] = useState<ToolkitCard[] | null>(null);
  const [source, setSource] = useState<"api" | "curated">("curated");
  const [pagination, setPagination] = useState<CatalogPagination | null>(null);
  const [configured, setConfigured] = useState(false);
  const [mode, setMode] = useState<"managed" | "self-hosted" | "unavailable">("unavailable");
  const [setup, setSetup] = useState<ConnectorSetup | undefined>(undefined);
  const [status, setStatus] = useState<Record<string, ConnectorStatus>>(
    () => connectorStatusMemory()?.services ?? readCachedInventory()?.services ?? {},
  );
  const [stale, setStale] = useState(
    connectorStatusMemory()?.authoritative === false,
  );
  const [pendingUrls, setPendingUrls] = useState<Record<string, PendingAuthorization>>({});
  const [aliasSlug, setAliasSlug] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState("");
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [inventoryPhase, setInventoryPhase] = useState<ConnectorInventoryPhase>(
    connectorStatusMemory() === null ? "loading" : "ready",
  );
  const [error, setError] = useState<string | { key: LocaleKey; slug?: string } | null>(null);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"marketplace" | "connected">("marketplace");
  const [showAllApps, setShowAllApps] = useState(false);
  const [hostedConnected, setHostedConnected] = useState<HostedConnections | null>(null);
  const [cardsRefresh, setCardsRefresh] = useState(0);
  const [category, setCategory] = useState<string | null>(null);
  // Appended after the older state so tests that seed state by call order keep their indices.
  const [xConnected, setXConnected] = useState<boolean | null>(null);
  const [postizConnected, setPostizConnected] = useState<boolean | null>(null);
  const [emailConnected, setEmailConnected] = useState<boolean | null>(null);
  const [mcpServers, setMcpServers] = useState<McpServerListing[]>([]);

  const polls = useRef(new Map<string, () => void>());
  const statusGenerations = useRef(new Map<string, number>());
  const latestStatusRequests = useRef(new Map<string, number>());
  const opening = useRef<ReturnType<typeof reserveConnectionPage> | null>(null);
  const reconnecting = useRef(new Set<string>());

  /** A connection that finished or failed since a request no newer than this one no longer needs its sign-in page. */
  const forgetSettledUrls = (services: Record<string, ConnectorStatus>, requestGenerations: ReadonlyMap<string, number>) => {
    const settled = Object.entries(services).filter(([slug, state]) => (statusGenerations.current.get(slug) ?? 0) === (requestGenerations.get(slug) ?? 0)
      && ((state.connected && !state.pending) || /^(expired|failed)$/i.test(state.status ?? ""))).map(([slug]) => slug);
    if (settled.length) setPendingUrls((current) => settled.some((slug) => current[slug]) ? Object.fromEntries(Object.entries(current).filter(([slug]) => !settled.includes(slug))) : current);
  };
  const refreshStatus = useCallback((slugs: string[]): Promise<Record<string, ConnectorStatus>> => {
    if (!slugs.length) return Promise.resolve({});
    const requestGenerations = new Map(slugs.map((slug) => [slug, statusGenerations.current.get(slug) ?? 0]));
    const requestIds = new Map(slugs.map((slug) => {
      const requestId = (latestStatusRequests.current.get(slug) ?? 0) + 1;
      latestStatusRequests.current.set(slug, requestId);
      return [slug, requestId];
    }));
    return api(`/api/connectors?services=${slugs.join(",")}`)
      .then((r) => {
        const services = onlyLatestConnectorResponses(
          r.services ?? {},
          latestStatusRequests.current,
          requestIds,
        );
        // A one-service poll must not erase other apps' state, and a request older than Connect must not erase the
        // newer INITIATED state.
        setStatus((current) => mergeCurrentConnectorStatus(
          current,
          services,
          statusGenerations.current,
          requestGenerations,
        ));
        forgetSettledUrls(services, requestGenerations);
        return services;
      })
      .catch(() => ({}));
  }, []);

  const refreshConnectedStatus = useCallback((force = false): Promise<Record<string, ConnectorStatus>> => {
    const requestGenerations = new Map(statusGenerations.current);
    setRefreshing(true);
    return preloadConnectedApps(force)
      .then(({ services, authoritative, refused }) => {
        setStale(!authoritative);
        if (refused) setError({ key: "connectors.adminOnly" });
        setStatus((current) => mergeCompleteConnectorStatus(
          current,
          services,
          statusGenerations.current,
          requestGenerations,
          authoritative,
        ));
        forgetSettledUrls(services, requestGenerations);
        return services;
      })
      .finally(() => setRefreshing(false));
  }, []);

  const loadConnectionInventory = useCallback((force = false) => {
    const hadCachedInventory = connectorStatusMemory() !== null;
    if (!hadCachedInventory) setInventoryPhase("loading");
    setError(null);
    return refreshConnectedStatus(force)
      .then((services) => {
        setInventoryPhase("ready");
        return services;
      })
      .catch((cause) => {
        if (!hadCachedInventory) setInventoryPhase("error");
        setError(cause instanceof Error ? cause.message : String(cause));
        return {};
      });
  }, [refreshConnectedStatus]);

  useEffect(() => () => {
    opening.current?.cancel();
    opening.current = null;
    for (const stop of polls.current.values()) stop();
    polls.current.clear();
  }, []);
  const appGrants = useAppGrants({ status, emailConnected, inventoryReady: inventoryPhase === "ready" && !stale });

  useEffect(() => {
    if (inventoryPhase !== "ready") return;
    rememberConnectorStatus(status, !stale);
  }, [inventoryPhase, stale, status]);

  useEffect(() => {
    let alive = true;
    void loadConnectionInventory();
    api("/api/connectors/catalog")
      .then((r) => {
        if (!alive) return;
        setCards(r.cards ?? []);
        setSource(r.source ?? "curated");
        setPagination(r.pagination ?? null);
        setConfigured(Boolean(r.configured));
        setMode(r.mode ?? "unavailable");
        setSetup(r.setup);
      })
      .catch((e) => {
        if (!alive) return;
        setCards((current) => current ?? []);
        setError(lacksAdminScope(e) ? { key: "connectors.adminOnly" } : e.message);
      });
    return () => {
      alive = false;
    };
  }, [loadConnectionInventory]);

  const { suggestions, picking, pick } = useSuggestedApps(cards !== null && configured && inventoryPhase === "ready", `${cardsRefresh}:${Object.keys(status).filter((slug) => status[slug]?.connected).sort().join()}`);
  const [disconnecting, setDisconnecting] = useState<{ slug: string; label: string; account: ConnectorAccount } | null>(null);

  const openConnectUrl = async (slug: string, url: string) => {
    if (opening.current) return;
    const launch = reserveConnectionPage();
    opening.current = launch;
    try {
      if (!await launch.open(url) && opening.current === launch) {
        setError({ key: "connectors.popupBlockedContinue", slug });
      }
    } finally {
      launch.cancel();
      if (opening.current === launch) opening.current = null;
    }
  };

  const startPolling = (slug: string, before: ConnectorStatus | undefined, firstConnection: boolean) => {
    polls.current.get(slug)?.();
    const stop = pollConnector(before, () => refreshStatus([slug]).then((services) => services[slug]), (result) => {
      if (polls.current.get(slug) === stop) polls.current.delete(slug);
      connectorConnect(slug, result);
      if (result === "connected" && firstConnection) appGrants.appConnected(slug, cards?.find((card) => card.slug === slug)?.label ?? slug);
    });
    polls.current.set(slug, stop);
  };

  const connect = async (slug: string, alias?: string, replacing?: ConnectorAccount) => {
    if (busySlug || opening.current) return;
    const launch = reserveConnectionPage();
    opening.current = launch;
    statusGenerations.current.set(slug, (statusGenerations.current.get(slug) ?? 0) + 1);
    setBusySlug(slug);
    setError(null);
    if (replacing) reconnecting.current.add(slug);
    const firstConnection = !reconnecting.current.has(slug) && !hasActiveConnection(status[slug]);
    try {
      const createdAt = Date.now();
      if (replacing) await api(`/api/connectors/${slug}/accounts/${encodeURIComponent(replacing.id)}`, { method: "DELETE" });
      const request: RequestInit = { method: "POST" };
      if (alias) request.body = JSON.stringify({ alias });
      const result = await api(`/api/connectors/${slug}/authorize`, request);
      if (opening.current !== launch) return;
      const url = mcpSignInLink(typeof result.url === "string" ? result.url : null);
      if (!url) throw new Error(t("connectors.invalidAuthorizationUrl"));
      setPendingUrls((current) => ({ ...current, [slug]: { url, createdAt } }));
      setStatus((current) => ({
        ...current,
        [slug]: {
          ...current[slug],
          connected: current[slug]?.connected ?? false,
          pending: true,
          status: "INITIATED",
        },
      }));
      setAliasSlug(null);
      setAliasDraft("");
      startPolling(slug, status[slug], firstConnection);
      if (!await launch.open(url) && opening.current === launch) {
        setError({ key: "connectors.popupBlockedContinue", slug });
      }
    } catch (e) {
      if (opening.current !== launch) return;
      const message = e instanceof Error ? e.message : String(e);
      if (requiresAccountAlias(message)) {
        setAliasSlug(slug);
        setAliasDraft("");
        setError({ key: "connectors.aliasNeeded" });
        void refreshStatus([slug]);
      } else {
        setError(accountAliasTaken(message) ? { key: "connectors.aliasTaken" } : message);
      }
    } finally {
      launch.cancel();
      if (opening.current === launch) {
        opening.current = null;
        setBusySlug(null);
      }
    }
  };

  const disconnectAccount = (slug: string, accountId: string) => {
    setBusySlug(slug);
    api(`/api/connectors/${slug}/accounts/${encodeURIComponent(accountId)}`, { method: "DELETE" })
      .then(() => refreshStatus([slug]))
      .catch((e) => setError(e.message))
      .finally(() => setBusySlug(null));
  };

  const matching = (cards ?? []).filter((c) => (!managedConnectorUnavailableReason(mode, c.slug) || hasActiveConnection(status[c.slug]))
    && matchesCatalogSearch(`${c.label} ${c.slug} ${connectorDescription(c)} ${(c.categories ?? []).join(" ")}`, search));
  const isConnected = (slug: string) => Boolean(status[slug]?.connected || status[slug]?.accounts?.length);
  const filter: AppsFilter = surface === "mcp" ? "mcp" : tab === "connected" ? "connected" : "all";
  const searching = search.trim().length > 0;
  /** A search covers the whole catalog, whichever view it was typed in. */
  const listing: AppsFilter = searching && filter === "connected" ? "all" : filter;
  const shownHosted = new Set(HOSTED_MCP_APPS.filter((app) => hostedShown(app, search, listing, hostedConnected)).map((app) => app.id));
  const showEmail = (!search || `email mail imap smtp mailbox ${t("email.description")}`.toLowerCase().includes(search.toLowerCase().trim())) && (listing === "all" || (listing === "connected" && emailConnected !== false));
  const showX = (!search || `${X_CARD_SEARCH} ${t("apps.x.description")}`.toLowerCase().includes(search.toLowerCase().trim())) && (listing === "all" || (listing === "connected" && xConnected !== false));
  const showPostiz = (!search || `${POSTIZ_SEARCH} ${t("postiz.description")}`.toLowerCase().includes(search.toLowerCase().trim())) && (listing === "all" || (listing === "connected" && postizConnected !== false));
  const visible = (listing === "connected" ? matching.filter((card) => isConnected(card.slug)) : matching)
    .map((card, index) => ({ card, index }))
    .sort((a, b) => Number(isConnected(b.card.slug)) - Number(isConnected(a.card.slug)) || a.index - b.index)
    .map(({ card }) => card);
  const connectedHosted = HOSTED_MCP_APPS.filter((app) => hostedConnected?.[app.id]);
  const ownServers = mcpServers.filter((server) => ownMcpServer(server));
  const ownServerShown = (server: McpServerListing) => matchesCatalogSearch(`${server.name} ${isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}`, search);
  const connectedCount = Object.values(status).filter(hasActiveConnection).length + connectedHosted.length + ownServers.filter(mcpServerConnected).length + Number(emailConnected === true) + Number(xConnected === true) + Number(postizConnected === true);
  const loadingApps = cards === null || refreshing || inventoryPhase === "loading";
  const connectedEmptyCopy = connectedInventoryCopy(loadingApps ? "loading" : inventoryPhase);
  const close = () => dispatch({ type: "togglePlugins", open: false });
  const setupNotice = connectorSetupNotice({ loading: loadingApps, configured, stale, setup, remoteClient });
  const chooseFilter = (next: AppsFilter) => {
    setCategory(null);
    if (next === "mcp") {
      setSearch("");
      dispatch({ type: "togglePlugins", open: true, surface: "mcp" });
      return;
    }
    setTab(next === "connected" ? "connected" : "marketplace");
    if (surface !== "apps") dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  };

  const ranked = rankCategories([...(cards ?? []), POSTIZ_CATALOG_CARD], undefined, POSTIZ_CATALOG_CARD.categories);
  const moreCategories = ranked.more;
  const categoryInMore = category !== null && moreCategories.includes(category);
  const inCategoryView = filter === "all" && category !== null && !searching;
  const postizHere = showPostiz && (!inCategoryView || inCategory(POSTIZ_CATALOG_CARD, category));
  const nativeCardsShown = (!inCategoryView && (shownHosted.size > 0 || showEmail || showX)) || postizHere || (filter === "connected" && ownServers.some((server) => server.enabled && ownServerShown(server)));
  const categoryCards = inCategoryView ? visible.filter((card) => inCategory(card, category)) : visible;
  const sectioned = filter === "all" && !searching && category === null;
  const sections = sectioned ? catalogSections(visible, isConnected, ranked.inline) : [];
  const allSection = sections.find((section) => section.kind === "all");
  const allCards = sectioned ? allSection?.cards ?? [] : categoryCards;
  const allCapped = sectioned && !showAllApps && allCards.length > APPS_PREVIEW_COUNT;
  const allShown = allCapped ? allCards.slice(0, APPS_PREVIEW_COUNT) : allCards;
  const connectedCards = (cards ?? []).filter((card) => hasActiveConnection(status[card.slug]));
  const pickCategory = (next: string | null) => {
    setCategory(next);
    setTab("marketplace");
    if (surface !== "apps") dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  };
  // A blocked sign-in tab is actionable only while the matching authorization is still pending.
  const visibleError = error && typeof error !== "string" && error.key === "connectors.popupBlockedContinue"
    && error.slug && !status[error.slug]?.pending ? null : error;
  const listTitle = searching
    ? t("connectors.section.results")
    : filter === "connected"
      ? t("connectors.section.yours")
      : category ? appCategoryLabel(category) : (sections.length > 1 ? t("apps.section.all") : t("connectors.section.available"));

  return (
    <BuiModal
      inline composed open layout="directory" closable={false}
      dataAttributes={{ "data-tour": "apps-panel", "data-look": "dialog" }}
      className="bui-catalog" backdropLayer="z-50" labelledBy="plugins-title" onClose={close}
    >
      <header className="bui-catalog-header">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h2 id="plugins-title" className="bui-catalog-title">{t("apps.title")}</h2>
          <div className="flex min-w-0 items-center gap-1">
            <BuiAction kind="chip" className="min-w-0 shrink"
              data-apps-filter="connected"
              aria-pressed={filter === "connected"}
              onClick={() => chooseFilter(filter === "connected" ? "all" : "connected")}
            >
              {connectedCards.length > 0 && (
                <span aria-hidden="true" className="hidden shrink-0 -space-x-1.5 sm:flex rtl:space-x-reverse">
                  {connectedCards.slice(0, 4).map((card) => (
                    <span key={card.slug} className="flex size-5 items-center justify-center overflow-hidden rounded-bui-chip bg-bui-elevated ring-2 ring-bui-elevated">
                      <ServiceIcon card={card} className="size-5 rounded-bui-chip" />
                    </span>
                  ))}
                </span>
              )}
              <span className="truncate">
                {connectedCount > 0 ? t("apps.connectedCount", { count: connectedCount }) : t("apps.filter.connected")}
              </span>
              <ChevronRight size={14} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
            </BuiAction>
            <BuiAction kind="icon"
              onClick={() => { setCardsRefresh((value) => value + 1); void loadConnectionInventory(true); }}
              disabled={refreshing}
              title={t("connectors.refreshTitle")}
              aria-label={t("connectors.refreshTitle")}
            >
              <RefreshCw size={16} className={cn(refreshing && "animate-spin")} />
            </BuiAction>
            <BuiAction kind="icon" data-tour="apps-close"
              onClick={close}
              aria-label={t("connectors.closeAria")}
            >
              <X size={18} />
            </BuiAction>
          </div>
        </div>
        <p className="bui-catalog-caption">{t("apps.subtitle")}</p>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <BuiSearch label={filter === "mcp" ? t("apps.filter.mcp") : t("connectors.searchPlaceholder")}
              placeholder={filter === "mcp" ? t("settings.search") : undefined} value={search} onChange={setSearch}
              dataAttributes={{ "data-autofocus": "" }} />
          </div>
          <BuiAction kind="chip"
            data-apps-filter="mcp"
            aria-pressed={filter === "mcp"}
            onClick={() => chooseFilter(filter === "mcp" ? "all" : "mcp")}
          >
            <Server size={14} aria-hidden="true" />
            <span className="hidden sm:inline">{t("apps.filter.mcp")}</span>
            <span className="sr-only sm:hidden">{t("apps.filter.mcp")}</span>
          </BuiAction>
        </div>
        <div className="bui-catalog-filters bui-scroll" role="group" aria-label={t("apps.categoriesAria")}>
          <BuiAction kind="chip"
            data-apps-filter="all"
            aria-pressed={filter === "all" && category === null}
            onClick={() => { chooseFilter("all"); setCategory(null); }}
          >
            {t("apps.filter.all")}
          </BuiAction>
          {ranked.inline.map((name) => (
            <BuiAction kind="chip"
              key={name}
              data-apps-category={name}
              aria-pressed={filter === "all" && category === name}
              onClick={() => pickCategory(category === name ? null : name)}
            >
              {appCategoryLabel(name)}
            </BuiAction>
          ))}
          {moreCategories.length > 0 && (
            <SidebarPopoverMenu
              ariaLabel={t("apps.moreCategories")}
              items={moreCategories.map((name) => ({ key: name, label: appCategoryLabel(name), active: category === name, onSelect: () => pickCategory(name) }))}
              renderTrigger={({ open }) => (
                <span className={cn("bui-press bui-press-chip", open && !categoryInMore && "bg-bui-hover text-bui-ink")} data-selected={filter === "all" && categoryInMore || undefined}>
                  {categoryInMore ? appCategoryLabel(category) : t("apps.more")}
                  <ChevronDown size={14} aria-hidden="true" />
                </span>
              )}
            />
          )}
        </div>
      </header>

      <BuiDialogBody resetKey={`${filter}/${category ?? ""}/${search}`}>
        {stale && !loadingApps ? (
          <div className="mb-3 flex items-start gap-2 rounded-bui-card bg-bui-orange-tint px-3 py-2 text-[13px] text-bui-warning">
            <TriangleAlert size={14} className="mt-px shrink-0" />
            <span>
              {t("connectors.stale")}
              <SavedKeysReset />
            </span>
          </div>
        ) : (
          <SavedKeysReset notice />
        )}
        {setupNotice && filter !== "mcp" && (
          <div
            className={cn(
              "mb-3 rounded-bui-card px-4 py-3 text-[13px]",
              setupNotice.tone === "warning" ? "bg-bui-orange-tint text-bui-warning" : "bg-bui-canvas/50 text-bui-muted",
            )}
          >
            {connectedHosted.length > 0
              ? t("hostedMcp.otherAppsSetup", { services: new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(connectedHosted.map((app) => app.label)) })
              : t(setupNotice.key)}{" "}
            <BuiAction kind="link"
              className={cn(remoteClient && "hidden")}
              onClick={() => { close(); dispatch(openKeySettings("composio")); }}
            >
              {t("connectors.openSettings")}
            </BuiAction>
          </div>
        )}
        {configured && !remoteClient && source === "curated" && mode === "self-hosted" && filter !== "mcp" && (
          <div className="mb-3 text-[12px] text-bui-muted">
            {t("connectors.featuredBefore")}{" "}
            <BuiAction kind="link"
              className="inline-flex items-center gap-1"
              onClick={() => {
                close();
                dispatch({ type: "toggleAppSettings", open: true });
              }}
            >
              {t("connectors.updateKey")}
            </BuiAction>{" "}
            {t("connectors.featuredAfter")}
          </div>
        )}
        {!loadingApps && visibleError && <BuiAlert type="error" className="mb-3" content={typeof visibleError === "string" ? visibleError : t(visibleError.key)} />}

        {filter !== "mcp" && (
          <div data-apps-grid className="@container flex flex-col gap-7 pt-1">
            {!sections.some((section) => section.kind === "connected") && renderSuggested()}
            {sections.filter((section) => section.kind !== "all").map((section) => section.kind === "connected" ? (
              <Fragment key="connected">
                <AppsSection
                  id="apps-section-connected"
                  title={t("apps.section.connected")}
                  viewAll={section.cards.length > CATEGORY_SECTION_SIZE ? { label: t("apps.viewAll"), onClick: () => chooseFilter("connected") } : undefined}
                >
                  {section.cards.slice(0, CATEGORY_SECTION_SIZE).map((card) => renderTile(card))}
                </AppsSection>
                {renderSuggested()}
              </Fragment>
            ) : (
              <AppsSection
                key={section.category}
                id={`apps-section-${section.category}`}
                title={appCategoryLabel(section.category)}
                viewAll={section.more ? { label: t("apps.viewAll"), onClick: () => pickCategory(section.category) } : undefined}
              >
                {section.cards.map((card) => renderTile(card))}
              </AppsSection>
            ))}
            <AppsSection
              id="apps-grid-title"
              title={listTitle}
              note={filter === "all" && !search && category === null && pagination
                && (pagination.stalled || (pagination.totalItems !== undefined && pagination.items < pagination.totalItems))
                ? `${pagination.totalItems !== undefined && pagination.items < pagination.totalItems
                  ? t("connectors.marketplace.partialCount", {
                    shown: pagination.items.toLocaleString(intlLocale()),
                    total: pagination.totalItems.toLocaleString(intlLocale()),
                  })
                  : t("connectors.marketplace.partialStalled")}${pagination.reason
                  ? ` — ${t("connectors.marketplace.partialReason", { reason: pagination.reason })}`
                  : ""}`
                : undefined}
              viewAll={allCapped ? { label: t("apps.viewAll"), onClick: () => setShowAllApps(true) } : undefined}
              after={(
                <>
                  {cards === null && (
                    <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-bui-muted">
                      <Loader2 size={14} className="animate-spin" /> {t("connectors.loadingCatalog")}
                    </div>
                  )}
                  {allCapped && (
                    <div className="mt-4 flex justify-center">
                      <BuiButton size="sm"
                        onClick={() => setShowAllApps(true)}
                        className="shrink-0"
                      >
                        {t("apps.showAll", { count: allCards.length.toLocaleString(intlLocale()) })}
                      </BuiButton>
                    </div>
                  )}
                  {cards !== null && allShown.length === 0 && !nativeCardsShown && sections.length <= 1 && (
                    <div role="status" className="flex min-h-40 flex-col items-center justify-center p-4 text-center">
                      <div className="text-[14px] font-medium text-bui-ink">
                        {listing === "connected" ? connectedEmptyCopy.title : t("connectors.noAppsFound")}
                      </div>
                      <div className="mt-1 text-[13px] text-bui-muted">
                        {listing === "connected" ? connectedEmptyCopy.description : t("connectors.tryDifferentSearch")}
                      </div>
                      {filter === "connected" && !loadingApps && inventoryPhase === "error" && (
                        <BuiButton size="sm"
                          disabled={refreshing}
                          onClick={() => void loadConnectionInventory(true)}
                          className="mt-3"
                        >
                          <RefreshCw size={14} className={cn(refreshing && "animate-spin")} />
                          {t("connectors.action.retry")}
                        </BuiButton>
                      )}
                    </div>
                  )}
                </>
              )}
            >
              <McpServersPanel hostedCards={{ shown: (id) => !inCategoryView && shownHosted.has(id), onConnections: setHostedConnected, onServers: setMcpServers, ...(filter === "connected" ? { ownServers: { shown: ownServerShown, manage: () => chooseFilter("mcp") } } : {}) }} refreshKey={cardsRefresh} />
              <div data-native-card="x" className={showX && !inCategoryView ? "contents" : "hidden"}><XCard refreshKey={cardsRefresh} onConnection={setXConnected} /></div>
              <div data-native-card="email" className={showEmail && !inCategoryView ? "contents" : "hidden"}><EmailCard refreshKey={cardsRefresh} onConnection={setEmailConnected} /></div>
              <div data-native-card="postiz" className={postizHere ? "contents" : "hidden"}><PostizCard refreshKey={cardsRefresh} onConnection={setPostizConnected} /></div>
              {allShown.map((card) => renderTile(card))}
            </AppsSection>
          </div>
        )}

        {filter !== "connected" && category === null && (
          <div hidden={filter === "all" && searching} className={cn(filter === "all" && "mt-8 border-t border-bui-line pt-6", filter === "mcp" && "pt-1")}>
            <McpServersPanel embedded hideHosted={filter === "all"} search={filter === "mcp" ? search : ""} />
          </div>
        )}
      </BuiDialogBody>
      <ConfirmDialog open={disconnecting !== null} layer="z-[60]" tone="danger" title={t("connectors.disconnect")} confirmLabel={t("connectors.disconnect")}
          body={disconnecting ? disconnectAccountConfirmation(disconnecting.label, disconnecting.account) : ""} onCancel={() => setDisconnecting(null)}
          onConfirm={() => { if (disconnecting) disconnectAccount(disconnecting.slug, disconnecting.account.id); setDisconnecting(null); }} />
      <OverlayPresence>{appGrants.changing && (
          <AppGrantPrompt
            key={appGrants.changing}
            app={cards?.find((card) => card.slug === appGrants.changing)?.label ?? appGrants.changing}
            slug={appGrants.changing}
            bots={appGrants.bots}
            onDone={appGrants.done}
            onDismiss={appGrants.dismiss}
          />
      )}</OverlayPresence>
    </BuiModal>
  );

  function renderSuggested() {
    const shown = suggestions.cards.filter((card) => !isConnected(card.slug));
    if (!sectioned || shown.length === 0) return null;
    const action = suggestions.pick === "available"
      ? { label: t(picking ? "apps.suggested.picking" : "apps.suggested.show"), onClick: pick }
      : suggestions.pick === "needs-key" && !remoteClient
        ? { label: t("apps.suggested.addKey"), onClick: () => { close(); dispatch(openKeySettings("jev")); } }
        : undefined;
    return (
      <AppsSection id="apps-section-suggested" title={t("apps.section.suggested")} note={suggestions.pick === "picked" ? t("apps.suggested.picked") : undefined} viewAll={action}>
        {shown.map((card) => renderTile(card))}
      </AppsSection>
    );
  }

  function renderTile(card: ToolkitCard) {
    const serviceStatus = status[card.slug];
    const failed = serviceStatus?.status && /^(expired|failed)$/i.test(serviceStatus.status);
    const pending = serviceStatus?.pending && !failed;
    const pendingAuthorization = pending && !failed ? pendingUrls[card.slug] : undefined;
    const authorizationUrl = reusableConnectionUrl(pendingAuthorization);
    const accounts = serviceStatus?.accounts ?? [];
    const included = card.noAuth === true
      || (serviceStatus?.connected === true && !accounts.length && !pending && !failed);
    const connected = hasActiveConnection(serviceStatus);
    const reconnect = pending ? undefined : accountToReconnect(serviceStatus);
    const addingAccount = aliasSlug === card.slug && !included;
    const busy = busySlug === card.slug;
    const policy = state.config?.managedPolicy, unavailableReason = policy?.apps && !policy.apps.allowAll && !policy.apps.allowlist.includes(card.slug) ? t("policy.managedBy", { organization: policy.organizationName })
      : managedConnectorUnavailableReason(mode, card.slug) ? t("connectors.selfHostOnlyReason") : null;
    const usedBy = connected || included ? botsUsingService(state.bots, state.instances, card.slug) : [];
    const usedByLabel = t("apps.usedBy", { names: usedBy.map((candidate) => candidate.name).join(", ") });
    const description = unavailableReason ?? (
      pending
        ? authorizationUrl
          ? t("connectors.finishSetup")
          : t("connectors.finishSetupOrDisconnect")
        : reconnect
          ? t("connectors.signedOut")
          : failed && !accounts.length
            ? t("connectors.authExpired")
            : connectorDescription(card)
    );
    return (
      <div
        key={card.slug}
        data-app-tile={card.slug}
        className="bui-catalog-tile"
      >
        <div className="flex items-center gap-3">
          <ServiceIcon card={card} className="size-9 shrink-0 rounded-bui-control" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold leading-5 text-bui-ink">{card.label}</span>
              {connected && !pending && (
                <Check size={13} strokeWidth={2.5} className="shrink-0 text-bui-success" aria-label={t("apps.connected")} />
              )}
              {usedBy.length > 0 && (
                <span
                  className="ms-1 flex shrink-0 -space-x-1.5 rtl:space-x-reverse"
                  title={usedByLabel}
                  aria-label={usedByLabel}
                  role="img"
                >
                  {usedBy.slice(0, 3).map((candidate) => (
                    <span
                      key={candidate.id}
                      data-used-by-avatar={candidate.id}
                      className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-bui-elevated ring-2 ring-bui-elevated"
                    >
                      <BotAvatar bot={candidate} size={USED_BY_AVATAR_SIZE} animated={false} />
                    </span>
                  ))}
                </span>
              )}
            </div>
            <div className="bui-catalog-desc" title={description}>
              {description}
            </div>
          </div>
          <BuiButton size="sm"
            aria-expanded={!pending && !reconnect && !included ? addingAccount : undefined}
            disabled={!configured || inventoryPhase !== "ready" || busy || included || Boolean(unavailableReason)}
            title={unavailableReason ?? undefined}
            onClick={() => {
              if (pending && !failed) {
                const url = reusableConnectionUrl(pendingAuthorization);
                if (url) {
                  setError(null);
                  void openConnectUrl(card.slug, url).catch((e) => setError(e.message));
                } else {
                  void connect(card.slug);
                }
              } else if (reconnect) {
                void connect(card.slug, reconnect.alias, reconnect);
              } else {
                setError((current) => current && typeof current !== "string" && current.key.startsWith("connectors.alias") ? null : current);
                setAliasSlug((current) => current === card.slug ? null : card.slug);
                setAliasDraft("");
              }
            }}
            className="shrink-0"
          >
            {unavailableReason ? (
              t("connectors.selfHostOnly")
            ) : busy ? (
              <Loader2 size={14} className="animate-spin" />
            ) : addingAccount && !pending && !reconnect ? (
              t("common.cancel")
            ) : (
              connectorActionLabel(inventoryPhase, {
                busy,
                included,
                canContinue: Boolean(pendingAuthorization),
                pending,
                reconnect: Boolean(reconnect),
                hasAccounts: accounts.length > 0,
                failed: Boolean(failed),
              })
            )}
          </BuiButton>
        </div>
        <div className="bui-catalog-details">
          {authorizationUrl && (
            <a href={authorizationUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => {
              if (!reusableConnectionUrl(pendingAuthorization)) {
                event.preventDefault();
                void connect(card.slug);
              }
            }} className="mt-1.5 inline-block text-[12px] text-bui-link underline underline-offset-2">
              {t("connectors.openAuthorizationPage")}
            </a>
          )}
          {connected && !pending && (
            <div data-app-bots={card.slug} className="mt-1.5 flex min-w-0 items-center gap-2 text-[12px] leading-5 text-bui-muted">
              <span className="min-w-0 truncate" title={usedBy.length ? usedByLabel : undefined}>
                {usedBy.length ? usedByLabel : t("apps.usedByNone")}
              </span>
              {appGrants.canChange && (
                <BuiAction kind="link"
                  onClick={() => appGrants.change(card.slug)}
                  aria-label={t("apps.whichBots", { app: card.label })}
                  className="ms-auto shrink-0"
                >
                  {t("apps.usedByChange")}
                </BuiAction>
              )}
            </div>
          )}
          {accounts.length > 0 && (
            <div className="mt-1.5 space-y-0.5">
              {accounts.map((account) => {
                const active = /^active$/i.test(account.status);
                const reconnectable = needsReconnect(account) && account.id !== reconnect?.id;
                return (
                  <div key={account.id} className="flex min-w-0 items-center gap-2 text-[12px] leading-5">
                    {active ? <Check size={12} className="shrink-0 text-bui-success" /> : <span className="size-3 shrink-0" />}
                    <span className="min-w-0 truncate text-bui-ink" title={`${account.alias ? `${account.id} · ` : ""}${account.status.toLowerCase()}`}>
                      {account.alias || account.id}
                      <span className="text-bui-muted"> · {account.status.toLowerCase()}</span>
                    </span>
                    {reconnectable && (
                      <BuiAction kind="link"
                        disabled={busy}
                        onClick={() => void connect(card.slug, account.alias, account)}
                        className="ms-auto shrink-0"
                        aria-label={t("connectors.reconnectAria", { account: account.alias || account.id, service: card.label })}
                      >
                        {t("connectors.action.reconnect")}
                      </BuiAction>
                    )}
                    <BuiButton variant="ghost" danger size="sm"
                      disabled={busy}
                      onClick={() => setDisconnecting({ slug: card.slug, label: card.label, account })}
                      className={cn("shrink-0", !reconnectable && "ms-auto")}
                      aria-label={t("connectors.disconnectAria", {
                        account: account.alias || account.id,
                        service: card.label,
                      })}
                    >
                      {t("connectors.disconnect")}
                    </BuiButton>
                  </div>
                );
              })}
            </div>
          )}
          {(serviceStatus?.connected || included) && (() => {
            const limited = botsWithLimitedServiceTools(state.bots, state.instances, card.slug);
            if (!limited.length) return null;
            const names = limited.slice(0, 4).map((candidate, index) => (
              <span key={candidate.id}>
                {index > 0 && ", "}
                <BuiAction kind="link"
                  onClick={() => { close(); openBotSettings(dispatch, "access", { botId: candidate.id }); }}
                  className="inline-flex items-center gap-1"
                >
                  {candidate.name}
                </BuiAction>
              </span>
            ));
            return (
              <div className="mt-1.5 text-[12px] leading-relaxed text-bui-muted">
                <span>{t("connectors.grants.limited", { count: limited.length })}</span>{" "}
                {names}
                {limited.length > 4 && <span>{t("connectors.grants.more", { count: limited.length - 4 })}</span>}
              </div>
            );
          })()}
          {addingAccount && (
            <form
              className="mt-2 flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const alias = aliasDraft.trim();
                if (!alias) {
                  setError({ key: "connectors.aliasRequired" });
                  return;
                }
                void connect(card.slug, alias);
              }}
            >
              <BuiTextField
                autoFocus
                value={aliasDraft}
                maxLength={64}
                onChange={(event) => {
                  setAliasDraft(event.target.value);
                  setError((current) => current && typeof current !== "string" && current.key === "connectors.aliasTaken" ? null : current);
                }}
                placeholder={t("connectors.aliasPlaceholder")}
                aria-label={accounts.length > 0
                  ? t("connectors.aliasAriaAnother", { service: card.label })
                  : t("connectors.aliasAriaNew", { service: card.label })}
                className="h-8 min-w-0 flex-1"
              />
              <BuiButton variant="primary"
                htmlType="submit"
                disabled={busy || !aliasDraft.trim()}
                className="shrink-0"
              >
                {t("connectors.action.continue")}
              </BuiButton>
            </form>
          )}
        </div>
      </div>
    );
  }
}
