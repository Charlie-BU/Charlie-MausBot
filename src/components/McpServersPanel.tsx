import { BuiAction, BuiAlert, BuiBadge, BuiButton, BuiSwitch, BuiTextField } from "@/beautiful";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Globe,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ServerCog,
  Trash2,
} from "lucide-react";

import { matchesCatalogSearch } from "../../shared/app-suggestions";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { updateMcpServers } from "@/lib/mcp-servers";
import { reserveConnectionPage } from "@/lib/connector-oauth";
import { completeMcpSignIn, mcpSignInLink, runMcpSignIn, type McpSignInStatus } from "@/lib/mcp-sign-in";
import { listenLiveFrames } from "@/lib/live-events";
import { api, useStore } from "@/state/store";

import { McpAppsSwitch } from "./McpAppsSwitch";
import { ConfirmDialog } from "./ConfirmDialog";
import { ClaudeCodeSwitches } from "./ClaudeCodeSwitches";
import { HostedMcpIcon } from "./HostedMcpIcon";
import type { McpMessage } from "./McpResultBudgetField";
import { McpServerEditor, type McpServerSubmission } from "./McpServerEditor";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { HOSTED_KEY_HEADER, HOSTED_MCP_APPS, hostedConnections, hostedMcpApp, hostedServerName, mcpServerConnected, ownMcpServer, type HostedApp, type HostedConnections, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { CHAT_TOOL_LIMIT, chatToolBudgetFit } from "../../shared/tool-budget";
import { openBotSettings } from "./bot-panel/panel-link";

export interface ProbeResult {
  ok: boolean;
  tools?: Array<{ name: string; description?: string }>;
  total?: number;
  error?: string;
  auth?: "required";
  /** `keys`: the server refused the headers it was sent; `unreachable` and `timeout` may pass on a second try. */
  reason?: "keys" | "unreachable" | "timeout";
  status?: number;
  /** This panel's own note: the test ran right after the server was saved, so a failure means it was saved but off. */
  saved?: boolean;
}

/** A passing test after a save switches the server on by itself. A click on its switch this soon after was aimed at the
 * Off the person saw, so it keeps the server on instead of switching it straight back off. */
export const SWITCH_SETTLE_MS = 1_500;

async function toolsCheck(
  name: string,
  request: (path: string, init?: RequestInit) => Promise<ProbeResult>,
  signal?: AbortSignal,
): Promise<ProbeResult> {
  try {
    return await request(`/api/mcp/servers/${encodeURIComponent(name)}/test`, { method: "POST", signal });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause), reason: "unreachable" };
  }
}

export async function signedInToolsCheck(
  name: string,
  request: (path: string, init?: RequestInit) => Promise<ProbeResult>,
  signal: AbortSignal | undefined,
  service: string,
  failed: LocaleKey = "hostedMcp.testFailed",
): Promise<ProbeResult> {
  const tested = await toolsCheck(name, request, signal);
  if (tested.ok) return tested;
  const reason = (tested.error ?? "").trim();
  return { ...tested, error: t(failed, { service, reason: reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason }) };
}

/** Security: names the headers, never their values. */
function failureReason(server: McpServerListing, result: ProbeResult): string {
  if (result.reason !== "keys" || !isRemoteMcpListing(server)) return result.error ?? "";
  const reason = result.status ? `HTTP ${result.status}` : t("mcp.check.unauthorized");
  if (!server.headerKeys.length) return t("mcp.check.keysNeeded", { reason });
  return t("mcp.check.keysRefused", { reason, names: new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(server.headerKeys) });
}

/** The test's answer, with what the server's tool count alone does to an AI that takes a limited number of tools. */
export function connectedLabel(result: Pick<ProbeResult, "tools" | "total">): string {
  const count = Math.max(result.total ?? 0, result.tools?.length ?? 0);
  if (!count) return t("mcp.check.connectedNone");
  const connected = count === 1 ? t("mcp.check.connectedOne") : t("mcp.check.connectedMany", { count });
  const fit = chatToolBudgetFit(count);
  return fit === "fits" ? connected : `${connected}. ${t(fit === "exceeds" ? "mcp.check.overLimit" : "mcp.check.crowdsLimit", { count, limit: CHAT_TOOL_LIMIT })}`;
}

export interface HostedCardsProps {
  /** Whether this app's card shows now (search, filter, category view). A hidden card stays mounted. */
  shown(id: HostedMcpAppId): boolean;
  onConnections(connected: HostedConnections): void;
  /** Every server listed, for the Connected count. */
  onServers?(servers: McpServerListing[]): void;
  /** Set in the Connected view: which of the person's own switched-on servers show as tiles beside the apps. */
  ownServers?: { shown(server: McpServerListing): boolean; manage(): void };
}

/** `hostedCards`: render the one-click card of each hosted MCP app (one instance, one server load, one sign-in at a time)
 * instead of the server list. `hideHosted`: leave hosted apps' servers (and Postiz's) out of the list, since their cards show them. */
export function McpServersPanel({ embedded = false, hostedCards, hideHosted = false, refreshKey = 0, search = "" }: {
  embedded?: boolean;
  hostedCards?: HostedCardsProps;
  hideHosted?: boolean;
  search?: string;
  refreshKey?: number;
} = {}) {
  const { state: store, dispatch } = useStore();
  const botName = (id: string) => store.bots?.find((bot) => bot.id === id)?.name ?? id;
  const policy = store.config?.managedPolicy;
  const restricted = Boolean(policy && !policy.mcp.allowCustom);
  const [servers, setServers] = useState<McpServerListing[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | McpMessage | null>(null);
  const [notice, setNotice] = useState<(McpMessage & { stateKey?: LocaleKey }) | null>(null);
  const [probe, setProbe] = useState<Record<string, ProbeResult>>({});
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const signInAbort = useRef<AbortController | null>(null);
  const signInComplete = useRef<((result: McpSignInStatus) => void) | null>(null);
  const [signInFlow, setSignInFlow] = useState<McpSignInStatus | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [fixingKeys, setFixingKeys] = useState(false);
  /** Each server a passing test just switched on, and when; and the one being tested to switch it on. */
  const switchedOn = useRef<Record<string, number>>({});
  const [connecting, setConnecting] = useState<string | null>(null);
  /** A failed card action belongs to that card alone: the cards share one instance, and `error` shows on every one. */
  const [cardFailure, setCardFailure] = useState<{ id: HostedMcpAppId; message: string } | null>(null);
  const [keys, setKeys] = useState<Partial<Record<HostedMcpAppId, string>>>({});
  const loadGeneration = useRef(0);
  const mounted = useRef(true);
  const hostedOf = (server: McpServerListing) => isRemoteMcpListing(server) ? hostedMcpApp(server) : undefined;
  const connections = useMemo(() => servers && hostedConnections(servers), [servers]);
  const onConnections = hostedCards?.onConnections;
  useEffect(() => { if (connections) onConnections?.(connections); }, [connections, onConnections]);
  const onServers = hostedCards?.onServers;
  useEffect(() => { if (servers) onServers?.(servers); }, [servers, onServers]);

  const listed = (next: McpServerListing[] | undefined) => {
    setServers(next ?? []);
    updateMcpServers(next ?? []);
    return next ?? [];
  };
  const forgetProbe = (name: string) => setProbe((current) => {
    const next = { ...current };
    delete next[name];
    return next;
  });

  const load = useCallback(() => {
    const generation = ++loadGeneration.current;
    setBusy("load");
    setError(null);
    return api("/api/mcp/servers")
      .then((result) => {
        if (generation === loadGeneration.current) {
          setServers(result.servers ?? []);
          updateMcpServers(result.servers ?? []);
        }
      })
      .catch((cause) => {
        if (generation === loadGeneration.current) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (generation === loadGeneration.current) setBusy(null);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; loadGeneration.current += 1; };
  }, [load, refreshKey]);

  const busyNow = useRef<string | null>(null);
  busyNow.current = busy;
  useEffect(() => {
    const refresh = () => {
      if (busyNow.current !== null) return;
      const generation = loadGeneration.current;
      void api("/api/mcp/servers").then((result) => {
        if (!mounted.current || busyNow.current !== null || generation !== loadGeneration.current) return;
        setServers(result.servers ?? []);
        updateMcpServers(result.servers ?? []);
      }).catch(() => {});
    };
    return listenLiveFrames({
      onFrame: (frame) => { if (frame.kind === "mcp.changed") refresh(); },
      onMissedFrames: refresh,
    });
  }, []);

  const closeEditor = () => { setEditing(null); setFixingKeys(false); };
  const openEditor = (name: string | "new", keys = false) => {
    setEditing(name);
    setFixingKeys(keys);
    setError(null);
    setNotice(null);
  };

  /** Tests a server and turns it on when it answers; what it said stays on its row. `saved`: it was just saved. */
  const connect = async (name: string, saved = false): Promise<ProbeResult> => {
    setBusy(`test:${name}`);
    setConnecting(name);
    loadGeneration.current += 1;
    forgetProbe(name);
    let result: ProbeResult = await toolsCheck(name, api);
    if (result.ok) {
      try {
        listed((await api(`/api/mcp/servers/${encodeURIComponent(name)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) })).servers);
        switchedOn.current[name] = Date.now();
      } catch (cause) {
        result = { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
      }
    }
    if (saved) result = { ...result, saved: true };
    if (mounted.current) {
      setProbe((current) => ({ ...current, [name]: result }));
      setBusy(null);
      setConnecting(null);
    }
    return result;
  };

  const addServers = async (items: McpServerSubmission[]) => {
    setBusy("save");
    loadGeneration.current += 1;
    setError(null);
    setNotice(null);
    const added: string[] = [];
    let latest = servers ?? [];
    try {
      for (const item of items) {
        const body = item.ownKey
          ? { ...item.body, headers: Object.fromEntries(Object.keys(item.body.headers ?? {}).map((name) => [name, ""])) }
          : item.body;
        latest = listed((await api("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name: item.name, ...body }) })).servers);
        if (item.ownKey) {
          await api("/api/team/connection-scopes", { method: "PUT", body: JSON.stringify({ kind: "mcp", id: item.name, scope: "person" }) });
          await api(`/api/team/my-connections/mcp/${encodeURIComponent(item.name)}/key`, { method: "PUT", body: JSON.stringify({ value: item.ownKey, url: body.url }) });
          latest = listed((await api(`/api/mcp/servers/${encodeURIComponent(item.name)}`, {
            method: "PUT", body: JSON.stringify({ ...body, enabled: false }),
          })).servers);
        }
        added.push(item.name);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
    setBusy(null);
    if (added.length) closeEditor();
    for (const name of added) {
      const result = await connect(name, true);
      const server = latest.find((each) => each.name === name);
      if (result.auth === "required" && server && added.length === 1 && mounted.current) await signIn(server);
    }
  };

  const saveEdit = async ([item]: McpServerSubmission[]) => {
    const existing = servers?.find((server) => server.name === editing);
    if (!item || !existing) return;
    setBusy("save");
    loadGeneration.current += 1;
    setError(null);
    setNotice(null);
    try {
      let body = item.body;
      let ownKey: string | undefined;
      if (store.config?.team && existing.scope !== "team" && typeof body.url === "string" && !body.oauth) {
        const connections = await api("/api/team/my-connections");
        if (connections.mcp.some((connection: { name: string }) => connection.name === item.name)) {
          const headers = (body.headers ?? {}) as Record<string, string | true>;
          if (Object.keys(headers).length > 1) {
            throw new Error(t("mcp.personal.oneHeader"));
          }
          const value = Object.values(headers)[0];
          ownKey = typeof value === "string" ? value : undefined;
          body = { ...body, headers: Object.fromEntries(Object.keys(headers).map((name) => [name, ""])) };
        }
      }
      listed((await api(`/api/mcp/servers/${encodeURIComponent(item.name)}`, { method: "PUT", body: JSON.stringify({ ...body, enabled: existing.enabled }) })).servers);
      if (ownKey) await api(`/api/team/my-connections/mcp/${encodeURIComponent(item.name)}/key`, { method: "PUT", body: JSON.stringify({ value: ownKey, url: body.url }) });
      closeEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(null);
      return;
    }
    setBusy(null);
    if (!existing.runsOn) await connect(item.name, true);
  };

  const toggle = async (server: McpServerListing) => {
    if (server.enabled && Date.now() - (switchedOn.current[server.name] ?? 0) < SWITCH_SETTLE_MS) {
      setNotice({ key: "mcp.switchedOnByTest", params: { name: server.name } });
      return;
    }
    setBusy(`toggle:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    try {
      listed((await api(`/api/mcp/servers/${server.name}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !server.enabled }),
      })).servers);
      setNotice({
        key: "mcp.toggled",
        params: { name: server.name },
        stateKey: server.enabled ? "mcp.state.off" : "mcp.state.on",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const test = async (server: McpServerListing) => {
    setBusy(`test:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    forgetProbe(server.name);
    const result = await toolsCheck(server.name, api);
    setProbe((current) => ({ ...current, [server.name]: result }));
    setBusy(null);
  };

  async function signIn(server: McpServerListing) {
    const launch = reserveConnectionPage();
    const controller = new AbortController();
    signInAbort.current = controller;
    setSigningIn(server.name);
    setSignInFlow(null);
    setCallbackUrl("");
    setCallbackError(null);
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    const hosted = hostedOf(server);
    try {
      const open = async (url: string) => {
        if (!await launch.open(url) && mounted.current && !controller.signal.aborted) setCallbackError(t("connectors.card.popupBlocked"));
      };
      const result = await runMcpSignIn(server.name, { api, open, signal: controller.signal, onStarted: (status, complete) => {
        setSignInFlow(status);
        signInComplete.current = complete;
      } });
      if (!mounted.current || controller.signal.aborted) return;
      if (result.phase === "succeeded") {
        setSignInFlow({ ...result, flowId: null, authorizationUrl: null });
        const tested = hosted ? await signedInToolsCheck(server.name, api, controller.signal, hosted.label) : await toolsCheck(server.name, api, controller.signal);
        if (controller.signal.aborted || !mounted.current) return;
        setProbe((current) => ({ ...current, [server.name]: tested }));
        if (!tested.ok) return;
        const enabled = await api(`/api/mcp/servers/${server.name}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) });
        if (!mounted.current) return;
        listed(enabled.servers);
        if (hosted) setNotice({ key: "hostedMcp.connected", params: { service: hosted.label } });
      } else if (result.phase !== "cancelled") {
        setProbe((current) => ({ ...current, [server.name]: { ok: false, error: result.message || t("mcp.auth.failed") } }));
      }
    } catch (cause) {
      if (mounted.current && !controller.signal.aborted) setProbe((current) => ({ ...current, [server.name]: { ok: false, error: cause instanceof Error ? cause.message : String(cause) } }));
    } finally {
      launch.cancel();
      if (signInAbort.current === controller) {
        signInAbort.current = null;
        signInComplete.current = null;
        setCompletingSignIn(false);
        setSigningIn(null);
        setSignInFlow(null);
        setCallbackUrl("");
        setCallbackError(null);
        if (mounted.current) void load();
      }
    }
  }

  const connectHosted = async (app: HostedApp) => {
    if (!servers || busy !== null || signingIn !== null) return;
    const existing = servers.find((server) => hostedOf(server) === app);
    if ("key" in app) { await connectWithKey(app, existing); return; }
    if (existing) { await signIn(existing); return; }
    setBusy(`hosted:${app.id}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    let added: McpServerListing | undefined;
    try {
      const name = hostedServerName(app, servers);
      const result = await api("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name, type: "http", url: app.url, enabled: false }) });
      if (!mounted.current) return;
      added = listed(result.servers).find((server: McpServerListing) => server.name === name && hostedOf(server) === app);
      if (!added) throw new Error(t("hostedMcp.setupFailed", { service: app.label }));
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (mounted.current) setBusy(null); }
    if (added && mounted.current) await signIn(added);
  };

  const connectWithKey = async (app: Extract<HostedApp, { key: unknown }>, existing: McpServerListing | undefined) => {
    const key = keys[app.id]?.trim();
    if (!servers || !key) return;
    setBusy(`hosted:${app.id}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    const name = existing?.name ?? hostedServerName(app, servers);
    forgetProbe(name);
    try {
      const entry = { type: "http", url: app.url, headers: { [HOSTED_KEY_HEADER]: `Bearer ${key}` }, enabled: false };
      listed((await api(existing ? `/api/mcp/servers/${name}` : "/api/mcp/servers", {
        method: existing ? "PUT" : "POST",
        body: JSON.stringify(existing ? entry : { name, ...entry }),
      })).servers);
      const tested = await signedInToolsCheck(name, api, undefined, app.label, "hostedMcp.keyTestFailed");
      if (!mounted.current) return;
      setProbe((current) => ({ ...current, [name]: tested.reason === "keys" ? { ...tested, error: t("hostedMcp.keyRefused", { service: app.label }) } : tested }));
      if (!tested.ok) return;
      listed((await api(`/api/mcp/servers/${name}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) })).servers);
      setKeys((current) => ({ ...current, [app.id]: "" }));
      setEnteringKey(null);
      setNotice({ key: "hostedMcp.connected", params: { service: app.label } });
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (mounted.current) setBusy(null); }
  };

  const completeSignIn = async () => {
    if (!signingIn || !signInFlow?.flowId || completingSignIn) return;
    const controller = signInAbort.current;
    setCompletingSignIn(true);
    setCallbackError(null);
    try {
      const result = await completeMcpSignIn(signingIn, signInFlow.flowId, callbackUrl, api);
      if (signInAbort.current === controller) signInComplete.current?.(result);
    } catch (cause) {
      if (signInAbort.current === controller) setCallbackError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (signInAbort.current === controller) setCompletingSignIn(false);
    }
  };

  const signOut = async (server: McpServerListing, card?: HostedApp) => {
    setBusy(`signout:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    try {
      // A key card's server is the key, so disconnecting removes it and the key with it.
      if (card && "key" in card) {
        listed((await api(`/api/mcp/servers/${server.name}`, { method: "DELETE" })).servers);
        return;
      }
      if (hostedOf(server)) {
        listed((await api(`/api/mcp/servers/${server.name}`, { method: "PATCH", body: JSON.stringify({ enabled: false }) })).servers);
      }
      listed((await api(`/api/mcp/servers/${server.name}/sign-out`, { method: "POST" })).servers);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (card) setCardFailure({ id: card.id, message }); else setError(message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => () => signInAbort.current?.abort(), []);

  const [removing, setRemoving] = useState<McpServerListing | null>(null);
  const [enteringKey, setEnteringKey] = useState<HostedMcpAppId | null>(null);
  const remove = async (server: McpServerListing) => {
    if (busy !== null || signingIn !== null) return;
    setRemoving(null);
    setBusy(`delete:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    try {
      listed((await api(`/api/mcp/servers/${server.name}`, { method: "DELETE" })).servers);
      forgetProbe(server.name);
      if (editing === server.name) closeEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const editingServer = editing && editing !== "new" ? servers?.find((server) => server.name === editing) : undefined;

  function renderPasteBack(server: McpServerListing) {
    return (
      <>
        <label className="mt-3 block" htmlFor={`mcp-callback-${server.name}`}>{t("mcp.auth.callbackUrl")}</label>
        <BuiTextField id={`mcp-callback-${server.name}`} type="text" value={callbackUrl} disabled={completingSignIn} onChange={(event) => setCallbackUrl(event.target.value)}
          autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:…/mcp-oauth/callback?…"
          className="mt-1 w-full" />
        <BuiButton variant="primary" disabled={!callbackUrl.trim() || completingSignIn} aria-busy={completingSignIn} onClick={() => void completeSignIn()}
          className="mt-2">
          {completingSignIn && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {t(completingSignIn ? "mcp.auth.completing" : "mcp.auth.complete")}
        </BuiButton>
      </>
    );
  }

  function renderSignIn(server: McpServerListing) {
    const hosted = hostedOf(server);
    return signingIn === server.name && (
      <div className="mt-3 space-y-3 rounded-bui-control bg-bui-canvas px-3 py-3 text-[12px] text-bui-muted">
        <div role="status" className="flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> {signInFlow?.phase !== "succeeded" ? t("mcp.auth.waiting") : hosted ? t("hostedMcp.loadingTools", { service: hosted.label }) : t("mcp.auth.loadingTools")}
        </div>
        {signInFlow?.authorizationUrl && mcpSignInLink(signInFlow.authorizationUrl) && (
          <BuiAction kind="link" onClick={() => { setCallbackError(null); void openExternalLink(signInFlow.authorizationUrl!).catch(() => setCallbackError(t("mcp.auth.openFailed"))); }}>
            {t("mcp.auth.openAgain")}
          </BuiAction>
        )}
        {signInFlow?.flowId && (signInFlow.pasteBack
          ? <div>
              <p className="leading-relaxed text-bui-ink">{t("mcp.auth.pasteBackHint")}</p>
              {renderPasteBack(server)}
            </div>
          : <details>
              <summary className="cursor-pointer font-medium text-bui-ink">{t("mcp.auth.otherComputer")}</summary>
              <p className="mt-2 leading-relaxed">{t("mcp.auth.otherComputerHint")}</p>
              {renderPasteBack(server)}
            </details>)}
        {callbackError && <p role="alert" className="text-bui-danger">{callbackError}</p>}
      </div>
    );
  }

  function renderHostedCard(app: HostedApp) {
    const server = servers?.find((listed) => hostedOf(listed) === app);
    const connected = Boolean(connections?.[app.id]);
    const result = server && probe[server.name];
    const failed = error || (cardFailure?.id === app.id ? cardFailure.message : null) || (result && !result.ok ? result.error : null);
    const pending = busy !== null || signingIn !== null;
    const needsKey = "key" in app && !connected && servers !== null;
    const expanded = needsKey && enteringKey === app.id;
    const blocked = !connected && servers !== null && (Boolean(server?.managedBy) || (restricted && !policy?.mcp.allowlist.length));
    const mine = busy === `hosted:${app.id}` || (server !== undefined && (signingIn === server.name || busy === `signout:${server.name}`));
    return <div data-app-tile={app.id} className="bui-catalog-tile">
      <div className="flex items-center gap-3">
        <HostedMcpIcon app={app} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold leading-5 text-bui-ink">{app.label}</span>
            {connected && <Check size={13} strokeWidth={2.5} className="shrink-0 text-bui-success" aria-label={t("apps.connected")} />}
          </div>
          <p className="bui-catalog-desc" title={t(app.description)}>{t(app.description)}</p>
        </div>
        {server && signingIn === server.name ? <BuiButton size="sm" onClick={() => signInAbort.current?.abort()} className="shrink-0">{t("mcp.auth.cancel")}</BuiButton> :
          <BuiButton size="sm" aria-label={t(connected ? "hostedMcp.disconnect" : "hostedMcp.connect", { service: app.label })}
            aria-expanded={needsKey ? expanded : undefined} variant={expanded ? "primary" : "default"}
            disabled={pending || blocked || (expanded && !keys[app.id]?.trim())}
            onClick={() => {
              if (needsKey && !expanded) { setEnteringKey(app.id); return; }
              void (servers === null ? load() : connected && server ? signOut(server, app) : connectHosted(app));
            }}
            className="shrink-0">
            {pending && (mine || busy === "load") ? <Loader2 size={14} className="animate-spin" /> : servers === null ? t("connectors.action.retry") : t(connected ? "connectors.disconnect" : "connectors.action.connect")}
          </BuiButton>}
      </div>
      <div className="bui-catalog-details">
      {expanded && <div className="mt-2 grid gap-2">
        <BuiTextField autoFocus type="password" value={keys[app.id] ?? ""} disabled={pending || blocked} autoComplete="off" spellCheck={false}
          aria-label={t("hostedMcp.keyLabel", { service: app.label })} placeholder={t("hostedMcp.keyPlaceholder", { service: app.label })}
          onChange={(event) => { const value = event.target.value; setKeys((current) => ({ ...current, [app.id]: value })); }}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing && !blocked) void connectHosted(app); }}
          className="h-8 w-full min-w-0" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <BuiAction kind="link" onClick={() => void openExternalLink(app.key.url)} className="inline-flex items-center gap-1">
            {t("hostedMcp.getKey", { service: app.label })}
            <ExternalLink size={11} aria-hidden="true" />
          </BuiAction>
          <BuiAction kind="inline" disabled={pending} onClick={() => {
            setKeys((current) => ({ ...current, [app.id]: "" }));
            setEnteringKey(null);
          }}>{t("common.cancel")}</BuiAction>
        </div>
      </div>}
      {failed && <p role="alert" className="mt-1.5 text-[12px] text-bui-danger">{typeof failed === "string" ? failed : t(failed.key, failed.params)}</p>}
      {server && renderSignIn(server)}
      <details className="mt-1 text-[12px] text-bui-muted">
        <summary className="cursor-pointer">{t("hostedMcp.access")}</summary>
        <p className="mt-2 leading-relaxed">{t(app.notice)}</p>
        <p className="mt-2 leading-relaxed">{t("hostedMcp.accessHint")}</p>
        <div className="mt-2 flex flex-wrap gap-2">{(store.bots ?? []).filter((bot) => !bot.hidden).map((bot) => <BuiButton size="sm" key={bot.id} onClick={() => { dispatch({ type: "togglePlugins", open: false }); openBotSettings(dispatch, "access", { botId: bot.id }); }} className="shrink-0">{t("hostedMcp.botSettings", { name: bot.name })}</BuiButton>)}</div>
      </details>
      </div>
    </div>;
  }

  function renderOwnServer(server: McpServerListing, manage: () => void) {
    const needsSignIn = isRemoteMcpListing(server) && server.auth === "needs-sign-in";
    const result = probe[server.name];
    const failure = result && !result.ok && !result.auth ? t("mcp.check.failed", { reason: failureReason(server, result) }) : null;
    const status = needsSignIn ? t("mcp.auth.needsSignIn") : server.offFor?.length ? t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") }) : isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ");
    return <div key={server.name} data-app-tile={server.name} data-mcp-tile="" className="bui-catalog-tile">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-bui-canvas text-bui-muted">{isRemoteMcpListing(server) ? <Globe size={19} /> : <ServerCog size={19} />}</div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold leading-5 text-bui-ink">{server.name}</span>
            {mcpServerConnected(server) && <Check size={13} strokeWidth={2.5} className="shrink-0 text-bui-success" aria-label={t("apps.connected")} />}
          </div>
          <p className={cn("truncate text-[13px] leading-[18px]", needsSignIn ? "text-bui-warning" : "text-bui-muted")} title={status}>{status}</p>
        </div>
        {signingIn === server.name
          ? <BuiButton size="sm" onClick={() => signInAbort.current?.abort()} className="shrink-0">{t("mcp.auth.cancel")}</BuiButton>
          : <BuiButton size="sm" disabled={needsSignIn && (busy !== null || signingIn !== null || Boolean(server.managedBy))} onClick={() => void (needsSignIn ? signIn(server) : manage())}
              className="shrink-0">
              {t(needsSignIn ? "mcp.auth.signIn" : "apps.mcp.manage")}
            </BuiButton>}
      </div>
      <div className="bui-catalog-details">
        {failure && <p role="alert" className="mt-1.5 text-[12px] text-bui-danger">{failure}</p>}
        {renderSignIn(server)}
      </div>
    </div>;
  }

  if (hostedCards) {
    const own = hostedCards.ownServers;
    return <>
      {HOSTED_MCP_APPS.map((app) => <div key={app.id} className={hostedCards.shown(app.id) ? "contents" : "hidden"}>{renderHostedCard(app)}</div>)}
      {own && servers?.filter((server) => server.enabled && ownMcpServer(server) && own.shown(server)).map((server) => renderOwnServer(server, own.manage))}
    </>;
  }

  const visibleServers = servers?.filter((server) => {
    if (hideHosted && !ownMcpServer(server)) return false;
    const address = isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ");
    return !search.trim() || matchesCatalogSearch(`${server.name} ${hostedOf(server)?.label ?? ""} ${address}`, search);
  });

  return (
    <section
      data-mcp-servers
      aria-labelledby="mcp-servers-title"
      className={embedded ? "" : "min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-5 sm:px-8"}
    >
      <div className={embedded ? "" : "mx-auto max-w-[840px]"}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-[1_1_280px]">
            <h3 id="mcp-servers-title" className="text-[15px] font-semibold text-bui-ink">{t("mcp.title")}</h3>
            <p className="mt-1 max-w-[610px] break-words text-[13px] leading-relaxed text-bui-muted">
              {t("mcp.subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <BuiAction kind="icon"
              onClick={() => void load()}
              disabled={busy !== null}
              aria-label={t("mcp.refreshAria")}
            >
              <RefreshCw size={16} className={cn(busy === "load" && "animate-spin")} />
            </BuiAction>
            <BuiButton variant="primary"
              disabled={busy !== null || (restricted && !policy?.mcp.allowlist.length)}
              title={restricted && policy ? t("policy.managedBy", { organization: policy.organizationName }) : undefined}
              onClick={() => openEditor("new")}
            >
              <Plus size={14} /> {t(embedded ? "apps.mcp.add" : "mcp.addServer")}
            </BuiButton>
          </div>
        </div>

        {restricted && policy && <p role="status" className="mt-3 text-[13px] leading-relaxed text-bui-muted">{t("policy.mcpRestricted", { organization: policy.organizationName })}</p>}
        {(editing === "new" || editingServer) && (
          <McpServerEditor key={`${editing}${fixingKeys ? ":keys" : ""}`} server={editingServer} fixKeys={fixingKeys} taken={(servers ?? []).map((server) => server.name)} team={Boolean(store.config?.team)}
            busy={busy !== null} onCancel={closeEditor} onSubmit={(items) => void (editing === "new" ? addServers(items) : saveEdit(items))} />
        )}
        {error && <div role="alert" className="mt-3 rounded-bui-control bg-bui-red-tint px-3 py-2 text-[12px] text-bui-danger">{typeof error === "string" ? error : t(error.key, error.params)}</div>}
        {notice && <div role="status" className="mt-3 rounded-bui-control bg-bui-green-tint px-3 py-2 text-[12px] text-bui-success">{t(notice.key, {
          ...notice.params,
          ...(notice.stateKey ? { state: t(notice.stateKey) } : {}),
        })}</div>}

        <BuiAlert className="mt-4" content={t("mcp.trustNotice")} />

        {servers === null ? (
          <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-bui-muted"><Loader2 size={14} className="animate-spin" /> {t("mcp.loading")}</div>
        ) : visibleServers?.length === 0 && !editing ? (
          <div className="mt-5 flex min-h-32 flex-col items-center justify-center rounded-bui-window border border-dashed border-bui-line text-center">
            <div className="flex size-11 items-center justify-center rounded-bui-card bg-bui-canvas text-bui-muted"><ServerCog size={21} /></div>
            <div className="mt-3 text-[14px] font-medium text-bui-ink">{t(search.trim() ? "connectors.noAppsFound" : "mcp.empty.title")}</div>
            <div className="mt-1 max-w-sm text-[13px] text-bui-muted">{t(search.trim() ? "connectors.tryDifferentSearch" : "mcp.empty.desc")}</div>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {visibleServers?.map((server) => {
              const hosted = hostedOf(server);
              const result = probe[server.name];
              const auth = isRemoteMcpListing(server) ? server.auth : undefined;
              const canSignIn = isRemoteMcpListing(server) && !server.runsOn
                && (auth === "needs-sign-in" || result?.auth === "required" || ((Boolean(hosted) || Boolean(server.oauth)) && auth !== "signed-in"));
              return (
                <div key={server.name} data-hosted-server={hosted?.id} className="rounded-bui-card bg-bui-surface p-4 shadow-bui-card">
                  <div data-mcp-row className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 max-w-full flex-[1_1_272px] items-center gap-3">
                      <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-bui-card", server.enabled ? "bg-bui-green-tint text-bui-success" : "bg-bui-canvas text-bui-muted")}>
                        {hosted ? <HostedMcpIcon app={hosted} /> : isRemoteMcpListing(server) ? <Globe size={19} /> : <ServerCog size={19} />}
                      </div>
                      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 truncate text-[14px] font-medium text-bui-ink">{hosted ? hosted.label : server.name}</span>
                          <BuiBadge tone={server.enabled ? "green" : "neutral"}>{t(server.enabled ? "mcp.badge.on" : "mcp.badge.off")}</BuiBadge>
                          {auth && <BuiBadge tone={auth === "signed-in" ? "green" : "orange"}>{t(auth === "signed-in" ? "mcp.auth.signedIn" : "mcp.auth.needsSignIn")}</BuiBadge>}
                          {server.managedBy && <BuiBadge>{t("policy.managedBy", { organization: server.managedBy })}</BuiBadge>}
                        </div>
                        {server.managedBy && <div className="mt-1 text-[12px] text-bui-muted">{t("policy.mcpBlocked", { organization: server.managedBy })}</div>}
                        {server.runsOn && <div data-mcp-runs-on className="mt-1 text-[12px] text-bui-muted">{t("mcp.runsOn", { computer: server.runsOn.label })}</div>}
                        {server.bot && <div data-mcp-own-bot className="mt-1 text-[12px] text-bui-muted">{t("mcp.ownBot", { bot: botName(server.bot) })}</div>}
                        {server.offFor?.length ? <div data-mcp-off-for className="mt-1 text-[12px] text-bui-muted">{t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") })}</div> : null}
                        {server.keyOff && <div data-mcp-key-off className="mt-1 text-[12px] text-bui-warning">{t("mcp.keyOff")}</div>}
                        <div className="mt-1 truncate font-mono text-[12px] text-bui-muted">{isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}</div>
                        {isRemoteMcpListing(server)
                          ? server.headerKeys.length > 0 && <div className="mt-1 truncate text-[11px] text-bui-muted">{t("mcp.headersSaved", { keys: server.headerKeys.join(", ") })}</div>
                          : server.envKeys.length > 0 && <div className="mt-1 truncate text-[11px] text-bui-muted">{t("mcp.secretsSaved", { keys: server.envKeys.join(", ") })}</div>}
                        {isRemoteMcpListing(server) && server.oauth && <div className="mt-1 truncate text-[11px] text-bui-muted">{t(server.oauth.clientSecretConfigured ? "mcp.oauth.savedWithSecret" : "mcp.oauth.saved", { clientId: server.oauth.clientId })}</div>}
                      </div>
                    </div>
                    <div data-mcp-row-actions className="ms-auto flex flex-wrap items-center justify-end gap-1">
                      {signingIn === server.name ? (
                        <BuiButton variant="ghost" size="sm" onClick={() => signInAbort.current?.abort()}>
                          <Loader2 size={14} className="animate-spin" /> {t("mcp.auth.cancel")}
                        </BuiButton>
                      ) : canSignIn ? (
                        <BuiButton variant="primary" size="sm" disabled={busy !== null || signingIn !== null || Boolean(server.managedBy)} onClick={() => void signIn(server)}>
                          <LogIn size={14} /> {hosted ? t("hostedMcp.connect", { service: hosted.label }) : t("mcp.auth.signIn")}
                        </BuiButton>
                      ) : auth === "signed-in" ? (
                        <BuiButton variant="ghost" size="sm" disabled={busy !== null || signingIn !== null} onClick={() => void signOut(server)}>
                          {busy === `signout:${server.name}` ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />} {hosted ? t("hostedMcp.disconnect", { service: hosted.label }) : t("mcp.auth.signOut")}
                        </BuiButton>
                      ) : null}
                      <BuiButton variant="ghost" size="sm" disabled={busy !== null || signingIn !== null} onClick={() => void test(server)}>
                        {busy === `test:${server.name}` ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />} {t("mcp.test")}
                      </BuiButton>
                      <BuiAction kind="icon" disabled={busy !== null || signingIn !== null} onClick={() => openEditor(server.name)} aria-label={t("mcp.editAria", { name: server.name })}><Pencil size={14} /></BuiAction>
                      <BuiAction kind="icon" disabled={busy !== null || signingIn !== null} onClick={() => setRemoving(server)} className="hover:text-bui-danger" aria-label={t("mcp.removeAria", { name: server.name })}><Trash2 size={14} /></BuiAction>
                      <span className="ml-1 flex items-center">
                        {busy === `toggle:${server.name}` && <Loader2 size={13} className="mr-1.5 animate-spin text-bui-muted" />}
                        <BuiSwitch
                          checked={server.enabled}
                          disabled={busy !== null || signingIn !== null}
                          onClick={() => void toggle(server)}
                          aria-label={t("mcp.toggleAria", {
                            name: server.name,
                            state: t(server.enabled ? "mcp.state.off" : "mcp.state.on"),
                          })}
                          className="disabled:opacity-40"
                        />
                      </span>
                    </div>
                  </div>
                  {hosted && <div className="mt-3 text-[12px] leading-relaxed text-bui-muted">
                    <p>{t(hosted.notice)}</p>
                    <details className="mt-2">
                      <summary className="cursor-pointer font-medium text-bui-ink">{t("hostedMcp.access")}</summary>
                      <p className="mt-2">{t("hostedMcp.accessHint")}</p>
                      <div className="mt-2 flex flex-wrap gap-2">{(store.bots ?? []).filter((bot) => !bot.hidden).map((bot) => <BuiButton size="sm" key={bot.id} onClick={() => { dispatch({ type: "togglePlugins", open: false }); openBotSettings(dispatch, "access", { botId: bot.id }); }} className="shrink-0">{t("hostedMcp.botSettings", { name: bot.name })}</BuiButton>)}</div>
                    </details>
                  </div>}
                  <McpAppsSwitch<McpServerListing> server={server} disabled={busy !== null || signingIn !== null} onSaved={(next) => { loadGeneration.current += 1; listed(next); }} />{renderSignIn(server)}
                  {connecting === server.name && !server.enabled && !result && (
                    <div role="status" data-mcp-testing className="mt-3 flex items-center gap-2 rounded-bui-control bg-bui-canvas px-3 py-2 text-[12px] text-bui-muted">
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" /> {t("mcp.check.testingOff")}
                    </div>
                  )}
                  {result && signingIn !== server.name && (
                    <div role="status" className={cn("mt-3 flex flex-wrap items-center justify-between gap-2 rounded-bui-control px-3 py-2 text-[12px]", result.ok ? "bg-bui-green-tint text-bui-success" : result.auth === "required" ? "bg-bui-orange-tint text-bui-warning" : "bg-bui-red-tint text-bui-danger")}>
                      {result.auth === "required" ? t("mcp.auth.required") : result.ok ? (
                        <span className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-px shrink-0" /> {connectedLabel(result)}</span>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1">{t(server.enabled ? "mcp.check.failed" : result.saved ? "mcp.check.savedOff" : "mcp.check.failedOff", { reason: failureReason(server, result) })}</span>
                          {(result.reason === "keys" && isRemoteMcpListing(server)) || result.reason === "unreachable" || result.reason === "timeout" ? (
                            <BuiButton size="sm" disabled={busy !== null || signingIn !== null}
                              onClick={() => result.reason === "keys" ? openEditor(server.name, true) : void connect(server.name)}
                              className="shrink-0">
                              {t(result.reason === "keys" ? "mcp.check.fixKeys" : "mcp.check.tryAgain")}
                            </BuiButton>
                          ) : null}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <ClaudeCodeSwitches />
      </div>
      <ConfirmDialog open={removing !== null} title={t("mcp.title")} confirmLabel={t("common.delete")}
        body={removing && t("mcp.removeConfirm", { name: removing.name })}
        confirmDisabled={busy !== null || signingIn !== null || !servers?.some((server) => server.name === removing?.name)}
        onCancel={() => setRemoving(null)} onConfirm={() => { if (removing) void remove(removing); }} />
    </section>
  );
}
