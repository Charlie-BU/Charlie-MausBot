import { textPrefix } from "../../../shared/text-prefix.ts";
import "../../../shared/server-text.ts";
import type { AcpConfig, AcpSupport, AccountErrorCode, McpInitRetryState } from "./support-types.ts";
export type { AcpConfig, AcpSupport, AccountErrorCode } from "./support-types.ts";
// The shared ACP (JSON-RPC 2.0 over stdio) driver; per-CLI quirks live in an AcpSupport.
// ACP has no turn/completed: the session/prompt result (stopReason + usage) is the completion.
// session/load replays history as ordinary session/update notifications, so nothing emits before
// the prompt is sent and `_meta.isReplay` updates are dropped. Permissions fail closed: only an
// `allow`-kind option approves, and option order is never a security contract.
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolveAcpClientPath } from "./client-path.ts";
import { createHash } from "node:crypto";

import { PROVIDER_CREDENTIAL_ENV, stripControlPlaneEnv, WORKSPACE_CREDENTIAL_ENV } from "../../config.ts";
import { openStartupModelCatalog, startupRefreshNow } from "../../startup-model-catalog.ts";
import { acpModelCatalog } from "./model-catalog.ts";
import { acpDiscoveryProblem } from "./custom-model-catalog.ts";
import { decodeInjectId } from "../local-inject.ts";
import { DeviceAuthController, deviceAuthInstanceSurface } from "../device-auth.ts";
import { AcpBrowserAuth, acpBrowserAuthInstanceSurface } from "./browser-auth.ts";
import { commitPromptSplitReceipt, deletePromptSplitReceipt, type PendingPromptSplitReceipt } from "../prompt-split.ts";
import { liveSessionKey, sessionSystem, turnPrompt } from "./session-system.ts";
import { boxAudienceKey, describeSpawnFailure, execCli, killCliTree, sharedBoxScope, spawnCli } from "../../procs.ts"; import { stopEngineTree, stopEngineTrees } from "../../engine-stop.ts";
import { applyOneShotEnv, oneShotTurnModel, runAcpOneShot } from "./background-text.ts";
import { acpCapabilities } from "./capabilities.ts"; import { ACP_MEDIA_MAX_BYTES, readAcpMediaLinks } from "./media-links.ts";
import { acpNativeLogMessage } from "./tool-log.ts";
import { stripLeakedSystemHarnessMessages } from "../../../shared/system-message-guard.ts";
import { formatQuietLimit, lastSeenPhrase, LIMIT_WORDS, promptIdleTimeoutMs } from "./quiet-status.ts";
import { startAcpQuietWatch } from "./quiet-watch.ts";
import { AppliedConfig } from "./applied-config.ts";
import { modelRefused, roomForReadBeside, startupRefresh } from "./startup-refresh.ts";
import { stderrFailureOf, watchStderrFailure } from "./harness-failure.ts";
import { timed, turnStartClock, type TurnStartClock } from "../../perf/turn-starts.ts";
import { AcpRetryPreparation, type AcpTurnOwner } from "./retry-preparation.ts";
import { sessionBearers } from "./session-bearers.ts";
import { acpMissingSession, transientEntityNotFoundBackoff } from "./rpc-error.ts";
import { readSessionReport } from "./session-reports.ts";
import { promptTokenUsage } from "./prompt-usage.ts";
import { advertisedCommands, deliverAcpImageSteer, turnAnswers, turnSteering } from "./steer.ts";
import { pickSessionModel, receiveConfigOptionUpdate, SessionModelControls } from "./session-model-controls.ts";
import { notThisCli, versionFromProbe } from "./version-probe.ts"; import { engineHomes } from "../../engine-homes/engine-homes.ts"; import { apiKeyAccount } from "./api-key-account.ts";

export function skipSubscriptionAuthForLocalInject(model: string | undefined): boolean {
  return Boolean(decodeInjectId(model));
}

import type {
  DriverCreateInput,
  ProviderDriver,
  ProviderInstance,
  ProviderSnapshot,
  RuntimeEvent,
  RuntimeEventListener,
  SendTurnInput,
  ProviderErrorCode,
  RequestOutcome,
  TextGenerationOptions,
  TurnImageInput,
} from "../../contracts.ts";
import { newEventId, newId, TurnNotStartedError } from "../../contracts.ts";
import { augmentedPath } from "../../env-path.ts";
import { supportsApprovalMode } from "../../../shared/approval-mode.ts";
import { MAX_QUESTION_TEXT, parseAskQuestions, parseChoices, questionAnswersByQuestion } from "../../../shared/ask-question.ts";

import { appendNative } from "../native.ts";
import { acpSessionOperationKey, acpShellRequest, answersAlone, permissionLaunchCwd } from "../permission-command.ts"; import { acpReadPaths } from "../../own-file-reads.ts"; import { acpMayAnswerAlone } from "../auto-approve-gate.ts";
import { openQuestionRequest, questionRequestFor } from "./question-requests.ts";
import { commandSummary, commandTitle, toolDetailPreview } from "../../tool-summary.ts";
import { acpToolEndEvents } from "./tool-items.ts";
import { screenToolCalls } from "../../mcp-tool-images.ts";
import { AcpHost } from "./host.ts"; import { ACP_CLIENT_INFO, SignInRequests } from "./driver-hooks.ts";
import { exitBeforeResult } from "./exit-report.ts"; import { readNodeVersion } from "./node-version.ts";
import { endTurn, trackRunningTool, type AcpAskFinish, type AcpSession, type AcpTurn } from "./turn-state.ts";
import { recoveryPromptFor } from "../../resume-recovery.ts";
import { noticeFailure } from "../../chat-notices.ts";
import { armIdleClose, engineIdleMs, sessionIdlePolicy, stopIdleClose } from "../session-idle.ts";
import { startupFailureRecoverable } from "./startup-recovery.ts";
import { engineFailure, engineFailureKind } from "../engine-errors.ts";
import {
  AcpReportedFailure, acpRuntimeFailure, acpStopFailure, couldStillBeAntigravityMcpInitReply, extractAcpMcpInitFailure, reportedMcpInitFailureFromReply,
} from "./failure-words.ts";
import { OWN_APPS_SERVER } from "../../../shared/own-apps.ts";
import { narrowsNativeTools, parseToolScope } from "../../../shared/tool-scope.ts";
import { isMcpAuthFailureReason, sanitizeMcpFailureReason } from "../../mcp-health.ts";
import { rewriteDetachedCustomMcpPrompts, type CustomMcpOffPromptEntry } from "../../system-prompt.ts";
import { acpMcpServers } from "../turn-mcp.ts"; import { acpOwnMcpTransport, acpSessionMcpServers, loopbackUnproxied } from "../own-mcp-http.ts"; import { acpToolOutput, acpToolProgress } from "../tool-progress.ts";
import { learnedToolCountLimit, mcpToolBudget, retryUnderToolLimit } from "../../tool-count-limit.ts"; import { instanceEnvNames } from "../../bot-box/env.ts";

/** Maximum single-MCP detach retries within one turn before surfacing the failure. */
export const MAX_MCP_INIT_RETRIES = 3;
const BUILTIN_ACP_MCP_SERVERS: ReadonlySet<string> = new Set([
  "agents", "composio", OWN_APPS_SERVER, "browser", "data", "email", "device", "computer",
]);
const ACCOUNT_ERROR_CODES: ReadonlySet<ProviderErrorCode> = new Set<AccountErrorCode>([
  "invalid_credentials", "inactive_subscription", "insufficient_funds", "quota_or_region_restriction",
]);
const isAccountError = (code: ProviderErrorCode | undefined): code is AccountErrorCode =>
  code !== undefined && ACCOUNT_ERROR_CODES.has(code);

const envOr = (key: string, fallback: number): number => Number(process.env[key] ?? fallback);
const INIT_TIMEOUT = 300_000;
const SESSION_CONFIG_TIMEOUT = 300_000;
const STEER_REQUEST_TIMEOUT_MS = 15_000;
const NEW_SESSION_TIMEOUT = 300_000;
const LOAD_SESSION_TIMEOUT = 120_000;
const ACP_STUCK_AFTER_MS = 180_000;
const SHARED_SESSIONS_MAX = 6, SHARED_SESSIONS_LIFETIME = 12;
/** Closing a session for these leaves its process fit for other threads' sessions; any other reason retires it. */
const HEALTHY_CLOSE = new Set(["idle", "reset", "contract", "stop", "stopAll", "dispose", "approval-unconfirmed"]);
/** ACP agents may compact their history silently; re-send the full prompt after this many bare turns. */
const ACP_PROMPT_RE_ANCHOR_TURNS = 8;
function isHermesReasoningReplay(chunk: string, streamed: string): boolean {
  const reply = streamed.trim();
  const replay = chunk.trim();
  return reply !== "" && /^(?:> |-# )?💭/.test(replay) && replay.endsWith(reply)
    && /\n\n[ \t]*$/.test(replay.slice(0, -reply.length));
}

let unkeyedToolSeq = 0;
/** A synthetic id for a `tool_call` without `toolCallId`, paired FIFO with the first terminal update. */
function nextUnkeyedToolId(current: AcpTurn): string {
  const id = `acp-tool-unkeyed-${++unkeyedToolSeq}`;
  current.unkeyedToolIds.push(id);
  return id;
}
const CLIENT_FILE_MAX_BYTES = 8 * 1024 * 1024;

async function readAcpImageBlocks(images: readonly TurnImageInput[]) {
  return Promise.all(images.map(async (image) => ({
    type: "image" as const,
    data: (await readFile(image.path)).toString("base64"),
    mimeType: image.mime,
  })));
}

function decodeAcpConfig(defaultCli: string) {
  return (raw: unknown): AcpConfig => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      cli: typeof o.cli === "string" ? o.cli : defaultCli,
      fullAuto: o.fullAuto === true,
      workspace: typeof o.workspace === "string" ? o.workspace : undefined,
    };
  };
}

export function createAcpDriver(support: AcpSupport): ProviderDriver<AcpConfig> {
  if (support.sessionScopedApproval && !support.configureSession) {
    throw new Error(`${support.displayName}: sessionScopedApproval needs configureSession to apply each turn's mode`);
  }
  const DRIVER_KIND = support.driverKind;
  const SOURCE = support.nativeSource;
  const decodeConfig = decodeAcpConfig(support.defaultCli);
  const DENY_TIMEOUT_NOTE =
    "OpenMausBot: nobody answered this permission request in time. Skip this action and finish what you can without it.";
  const QUESTION_NO_MATCH_NOTE =
    "That answer isn't one of the choices this AI can take, so the question was closed and the turn stopped. Ask again and pick one of the options.";

  return {
    driverKind: DRIVER_KIND,
    metadata: {
      displayName: support.displayName,
      supportsMultipleInstances: true,
      access: support.access ?? "subscription", ...(support.cliVersion ? { cliVersion: support.cliVersion } : {}),
    },
    install: support.install,
    models: support.models,
    decodeConfig,
    defaultConfig: () => decodeConfig({}),

    async create(input: DriverCreateInput<AcpConfig>): Promise<ProviderInstance> {
      const { instanceId, config } = input;
      const childEnv = (activeConfig = config) => {
        const env: Record<string, string | undefined> = {
          ...process.env,
          ...input.environment,
          PATH: augmentedPath(),
        };
        const allowedCredentials = new Set(support.credentialEnv ?? []);
        // Foreign provider keys would flip billing off the CLI's login, and workspace credentials are
        // the harness's: only credentialEnv passes.
        for (const key of [...PROVIDER_CREDENTIAL_ENV, ...WORKSPACE_CREDENTIAL_ENV]) {
          if (!allowedCredentials.has(key)) delete env[key];
        }
        stripControlPlaneEnv(env);
        support.transformEnv?.(env, activeConfig, instanceId, input.environment);
        return env;
      };
      const catalog = acpModelCatalog({
        instanceId,
        fixed: support.models,
        startFromSaved: Boolean(support.resolveModels) && support.resolveModelsOnCreate === false,
        resolve: support.resolveModels && ((fresh) => { const env = childEnv(); return support.resolveModels!(env, config, instanceId, fresh, instanceEnvNames(input.environment, env)); }),
        explain: (error) => acpDiscoveryProblem(error, support.classifyError),
      });
      const refreshModels = (fresh?: boolean) => catalog.refresh(fresh);
      let startupModelRefresh: Promise<void> | null = null, startupSaved = false;
      if (support.resolveModels && support.resolveModelsOnCreate !== false) {
        startupModelRefresh = (await openStartupModelCatalog({
          instanceId,
          use: (saved) => { catalog.models = saved; startupSaved = true; },
          current: () => catalog.models,
          refresh: refreshModels,
        }))?.pending ?? null;
      } else if (support.resolveModelsOnCreate !== false) {
        await refreshModels();
      }
      const startup = startupRefresh({ enabled: support.modelListStandsIn === true, room: roomForReadBeside, pending: startupModelRefresh, saved: () => startupSaved, catalog: () => catalog.models, normalize: support.normalizeSessionSelection });
      const deviceSignIn = support.deviceSignIn ? new DeviceAuthController(support.deviceSignIn, { cli: config.cli, environment: () => childEnv(), onAuthenticated: refreshModels }) : null;
      const browserSignIn = support.browserSignIn ? new AcpBrowserAuth(support.browserSignIn, { cli: config.cli, environment: () => childEnv(), onAuthenticated: refreshModels }) : null;
      const listeners = new Set<RuntimeEventListener>();
      let disposing = false;
      const requireRunning = () => {
        if (disposing) throw new Error(`${support.displayName} is shutting down`);
      };
      const active = new Map<string, AcpTurnOwner>();
      const sessions = new Map<string, AcpSession>();
    // Retain every closing Qwen child until its tree is gone: closing drops the pool entry, not its native writer lease.
      const retiring = new Map<string, Set<ReturnType<typeof spawnCli>>>();
      // Other agents get 5 s to leave on their own after EOF, as before, then their tree is stopped; no turn waits for them,
      // dispose does.
      const leaving = new Set<ReturnType<typeof spawnCli>>();
      const retireChild = async (threadId: string, child: ReturnType<typeof spawnCli>): Promise<boolean> => {
        let children = retiring.get(threadId);
        if (!children) retiring.set(threadId, children = new Set());
        children.add(child);
        const stopped = await stopEngineTree(child, 0, 5_000);
        if (stopped) {
          children.delete(child);
          if (!children.size && retiring.get(threadId) === children) retiring.delete(threadId);
        }
        return stopped;
      };
      const sessionIdle = sessionIdlePolicy("ACP", process.env, undefined, support.coldStartCost);

      const backgroundEnds = new Map<string, Promise<void>>(), endBackground = (threadId: string, session: AcpSession) => support.backgroundWork && !backgroundEnds.has(threadId) && session.child.exitCode === null
        && backgroundEnds.set(threadId, support.backgroundWork.end(session, (m, p, t) => session.host.request(null, m, p, t)).then(async (ended) => { if (ended === false) await endUncancelled(threadId, session); }).finally(() => backgroundEnds.delete(threadId)));
      const closeSession = (threadId: string, why: string) => {
        const session = sessions.get(threadId);
        if (!session || session.closing) return;
        session.closing = true;
        stopIdleClose(`${instanceId}\0${threadId}`, session.idleTimer);
        appendNative(threadId, { dir: "out", source: SOURCE, msg: { close: why } });
        sessions.delete(threadId);
        const { host, sessionId } = session;
        if (!HEALTHY_CLOSE.has(why)) host.draining = true;
        session.acp.close();
        if (host.links.size) {
          host.retired += 1;
          recycleWhenIdle(host);
          if (sessionId && host.initResult?.agentCapabilities?.sessionCapabilities?.close) {
            session.closeConfirmed = host.request(null, "session/close", { sessionId }, why === "cancel-timeout" ? 5_000 : 30_000).then(() => true, () => false);
          }
          return;
        }
        host.draining = true;
        // EOF is no guaranteed exit: Qwen is tracked before another turn can resume its history.
        if (support.restartOnMcpChange) void retireChild(threadId, session.child);
        else void (leaving.add(session.child), stopEngineTree(session.child, 5_000, 5_000).then((stopped) => stopped && leaving.delete(session.child)));
      };
      // A session that ignores session/cancel goes on working, and EOF on stdin does not stop it either. Only a confirmed
      // session/close or the end of its process stops it, and ending a shared process ends the other sessions' turns too.
      const endUncancelled = async (threadId: string, session: AcpSession): Promise<boolean> => {
        const { host } = session;
        closeSession(threadId, "cancel-timeout");
        if (host.links.size && await session.closeConfirmed) return true;
        for (const link of host.links) {
          const other = sessions.get(link.threadId);
          if (other?.host !== host) continue;
          const running = other.current;
          closeSession(link.threadId, "cancel-timeout");
          if (running) {
            emit({ ...base(link.threadId, running.turnId), type: "runtime.error", ...noticeFailure("chat.notice.acpRestarted", { provider: support.displayName }) });
            settle(link.threadId, other, false, "exit_before_result");
          }
        }
        if (await killCliTree(host.child)) return true;
        if (session.current) emit({ ...base(threadId, session.current.turnId), type: "runtime.error",
          ...noticeFailure("chat.notice.acpStopFailed", { provider: support.displayName }) });
        return false;
      };
      // A shared process holding closed sessions gives their memory back only by exiting: once none of its sessions has
      // run a turn for a while, it ends and each thread's next turn loads its session in a new one.
      const hostBusy = (host: AcpHost) => [...host.links].some((link) => sessions.get(link.threadId)?.current);
      const recycleWhenIdle = (host: AcpHost) => {
        if (!host.retired || host.recycle || hostBusy(host)) return;
        host.recycle = setTimeout(() => {
          if (!hostBusy(host)) {
            host.draining = true;
            for (const link of host.links) closeSession(link.threadId, "recycle");
          }
          host.recycle = null;
        }, envOr("OMB_ACP_SHARED_RECYCLE_MS", 60_000)); // shared: a process several conversations used, recycled once none is left
        host.recycle.unref?.();
      };
      const armIdle = (threadId: string) => {
        const session = sessions.get(threadId);
        if (!session) return;
        if (session.idleTimer) clearTimeout(session.idleTimer);
        session.idleTimer = armIdleClose(`${instanceId}\0${threadId}`, engineIdleMs(threadId, sessionIdle), { close: () => closeSession(threadId, "idle"), threadId, policy: sessionIdle, // per-chat
          idle: () => sessions.get(threadId) === session && !session.closing && !session.current });
      };
    // Session allows the driver keeps when the agent offered no `allow_always`: exact operations per
    // thread, for the native session's life. A generic title with no input is never remembered.
      const sessionAllows = new Map<string, Set<string>>();
      const brokenSessions = new Set<string>(); const bearers = sessionBearers(support.freshSessionOnBearerChange === true);

      const clocks = new Map<string, TurnStartClock>();
      const finishClock = (turnId: string | undefined, outcome: string) => { const clock = turnId ? clocks.get(turnId) : undefined; if (clock) { clocks.delete(turnId!); clock.finish(outcome, Date.now()); } };
      const emit = (event: RuntimeEvent) => {
        if (event.type === "turn.completed") finishClock(event.turnId, event.stopReason ?? (event.ok ? "end_turn" : "failed"));
        for (const listener of listeners) listener(event);
      };

      const nativeLogMessage = (msg: any): unknown => acpNativeLogMessage(msg, support.sanitizeToolPayload === true);
      const base = (threadId: string, turnId: string) => ({
        eventId: newEventId(),
        provider: DRIVER_KIND,
        threadId,
        turnId,
        createdAt: new Date().toISOString(),
      });

      const startQuietWatch = (threadId: string, session: AcpSession, current: AcpTurn) =>
        startAcpQuietWatch({
          support,
          session,
          current,
          stuckAfterMs: ACP_STUCK_AFTER_MS,
          notice: (message, text) => emit({ ...base(threadId, current.turnId), type: "runtime.notice", message, ...(text ? { text } : {}) }),
        });

      const settle = (threadId: string, session: AcpSession, ok: boolean, stopReason: string | null) => {
        const current = session.current;
        if (!current || current.state.settled) return;
        current.state.settled = true;
        current.acknowledge();
        current.stopQuietWatch?.();
        if (current.interruptTimer) clearTimeout(current.interruptTimer);
        for (const finish of current.asks.values()) finish("cancel", "system");
        session.acp.failAll(new Error("turn settled"));
      // Detach before the final events: a listener may start the next turn synchronously.
        session.current = null;
        active.delete(threadId); if (current.state.stopped) endBackground(threadId, session);
        const end = endTurn(current, ok, stopReason, support.displayName, support.signInLost && (() => support.signInLost!(session.env)));
        const unsent = !current.state.promptSent ? { unsent: true as const } : {};
        if (end.error) emit({ ...base(threadId, current.turnId), type: "runtime.error", ...end.error, ...unsent });
        emit({ ...base(threadId, current.turnId), type: "turn.completed", ok: end.ok, stopReason: end.stopReason, cost: null, ...(!end.ok ? unsent : {}) });
        if (session.child.exitCode === null && !session.closing && !session.dead) {
          armIdle(threadId);
          recycleWhenIdle(session.host);
        } else if (session.dead && sessions.get(threadId) === session) {
          sessions.delete(threadId);
        }
      };

      const hosts = new Set<AcpHost>(), signIn = new SignInRequests(support, instanceId);
      // Between turns nothing is brokered; the agent must never block on an unanswered request.
      const refuse = (msg: any, send: (obj: unknown) => void) => {
        const question = questionRequestFor(support.questionRequests, msg.method);
        send(msg.method === "session/request_permission"
          ? { jsonrpc: "2.0", id: msg.id, result: { outcome: { outcome: "cancelled" } } }
          : question
            ? { jsonrpc: "2.0", id: msg.id, result: question.cancelled }
            : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } });
      };
      const sharedHost = (hostKey: string | null, threadId: string, cwd: string): AcpHost | null => {
        if (hostKey === null) return null;
        for (const host of hosts) if (host.key === hostKey && host.accepts(SHARED_SESSIONS_MAX, SHARED_SESSIONS_LIFETIME, threadId, cwd)) return host;
        return null;
      };
      const hostFor = (threadId: string, launch: { command: string; ro?: readonly string[]; rw?: readonly string[] }, argv: string[], env: Record<string, string | undefined>, cwd: string,
        hostKey: string | null): AcpHost => {
        const running = sharedHost(hostKey, threadId, cwd);
        if (running) return running;
        const child = spawnCli(launch.command, argv, { cwd, env, stdio: ["pipe", "pipe", "pipe"], box: { allowEnv: instanceEnvNames(input.environment, env), botThreads: hostKey !== null, ro: launch.ro, rw: launch.rw } }, "bot");
        const host = new AcpHost(child, hostKey, { source: SOURCE, logMessage: nativeLogMessage, unrouted: refuse });
        hosts.add(host); signIn.watch(host); if (support.stderrFailure) watchStderrFailure(host, support.stderrFailure);
        child.once("close", () => hosts.delete(host));
        child.once("error", () => hosts.delete(host));
        return host;
      };

      const openSession = (
        threadId: string,
        launch: { command: string; args?: string[]; ro?: readonly string[]; rw?: readonly string[] },
        argv: string[],
        env: Record<string, string | undefined>,
        cwd: string,
        contractKey: string,
        hostKey: string | null,
      ): AcpSession => {
        const commandCwd = permissionLaunchCwd(cwd);
        const host = hostFor(threadId, launch, argv, env, cwd, hostKey);
        const acp = host.link(threadId, cwd);
        const send = (obj: unknown) => acp.send(obj); const nodeVersion = support.minNodeVersion ? readNodeVersion(env) : undefined;

        const handleClientFileRequest = async (msg: any, current: AcpTurn): Promise<void> => {
          const fail = (error: unknown) => send({
            jsonrpc: "2.0",
            id: msg.id,
            error: { code: -32602, message: error instanceof Error ? error.message : String(error) },
          });
          try {
            if (!support.clientFileSystem) throw new Error("Client file access is disabled.");
            const params = msg.params ?? {};
            const path = await resolveAcpClientPath(params.path, cwd, msg.method === "fs/read_text_file" ? support.clientReadRoots?.(current.turn, { instanceId, sessionId: session.sessionId }) : undefined);
            if (msg.method === "fs/read_text_file") {
              const info = await stat(path);
              if (!info.isFile() || info.size > CLIENT_FILE_MAX_BYTES) {
                throw new Error(`ACP can only read text files under ${CLIENT_FILE_MAX_BYTES} bytes.`);
              }
              const content = await readFile(path, "utf8");
              if (params.line == null && params.limit == null) {
                send({ jsonrpc: "2.0", id: msg.id, result: { content } });
                return;
              }
              const line = typeof params.line === "number" && Number.isInteger(params.line) && params.line > 0 ? params.line : 1;
              const limit = typeof params.limit === "number" && Number.isInteger(params.limit) && params.limit >= 0 ? params.limit : undefined;
              const lines = content.split("\n");
              const start = line - 1;
              send({
                jsonrpc: "2.0",
                id: msg.id,
                result: { content: lines.slice(start, limit === undefined ? undefined : start + limit).join("\n") },
              });
              return;
            }
            if (typeof params.content !== "string" || Buffer.byteLength(params.content) > CLIENT_FILE_MAX_BYTES) {
              throw new Error(`ACP can only write text files under ${CLIENT_FILE_MAX_BYTES} bytes.`);
            }
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, params.content, "utf8");
            send({ jsonrpc: "2.0", id: msg.id, result: {} });
          } catch (error) {
            fail(error);
          }
        };

        const handleServerRequest = (msg: any, current: AcpTurn) => {
          current.state.startupActivity = true; if (current.state.promptSent) current.acknowledge();
          if (msg.method === "fs/read_text_file" || msg.method === "fs/write_text_file") {
            void handleClientFileRequest(msg, current);
            return;
          }
          const question = questionRequestFor(support.questionRequests, msg.method);
          if (question) return openQuestionRequest(msg, question, current, send, emit, () => base(threadId, current.turnId));
          if (msg.method !== "session/request_permission") {
          // An unanswered server request blocks the agent.
            return send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } });
          }
          const params = support.permissionRequest ? support.permissionRequest(msg.params ?? {}) : msg.params ?? {};
          current.flushAssistantText();
          const options: Array<{ optionId?: string; kind?: string; name?: string }> = Array.isArray(params.options) ? params.options : [];
          const optionFor = (want: "allow" | "reject") =>
            options.find((o) => o.kind === `${want}_once` && typeof o.optionId === "string")?.optionId
              ?? options.find((o) => String(o.kind ?? "").startsWith(want) && typeof o.optionId === "string")?.optionId
              ?? null;
          const optionAlways = options.find((o) => o.kind === "allow_always" && typeof o.optionId === "string")?.optionId ?? null;
          const cancelled = { outcome: { outcome: "cancelled" } };
          const missing = (want: string) =>
            emit({
              ...base(threadId, current.turnId),
              type: "runtime.error",
              message: `${support.displayName} offered no "${want}" permission option — cancelling the request instead of guessing`,
            });

          const toolCall = params.toolCall ?? {};
          const isQuestion = String(toolCall.toolCallId ?? "").startsWith("interaction_");
          if (acpMayAnswerAlone({ agentSaysAlone: support.allowsAlone?.(instanceId, current.turn, toolCall) === true, fullAuto: current.turnConfig.fullAuto, approvalMode: current.turn.approvalMode, isQuestion, rawInput: toolCall.rawInput })) {
            const allow = optionFor("allow");
            if (!allow) missing("allow");
            return send({ jsonrpc: "2.0", id: msg.id, result: allow ? { outcome: { outcome: "selected", optionId: allow } } : cancelled });
          }
          const kind = String(toolCall.kind ?? "");
          const operationKey = isQuestion || current.controlsHost ? null : acpSessionOperationKey(toolCall);
          if (operationKey && answersAlone(toolCall.rawInput?.command) && sessionAllows.get(threadId)?.has(operationKey)) {
            const allow = optionFor("allow");
            if (allow) {
              return send({ jsonrpc: "2.0", id: msg.id, result: { outcome: { outcome: "selected", optionId: allow } } });
            }
          }
          const tool = kind === "execute" ? "shell" : kind === "edit" ? "edit" : kind || "tool";
          const isShellCommand = !isQuestion && kind === "execute" && !/^mcp(?:__|[.:])/i.test(String(toolCall.title ?? ""));
          const rawSummary = String(toolCall.rawInput?.command ?? toolCall.title ?? tool);
          const summary = textPrefix(rawSummary, isQuestion ? MAX_QUESTION_TEXT : 200);
          const questionChoices = isQuestion
            ? options.flatMap((option) => typeof option.name === "string" && option.name.trim() ? [option.name.trim()] : [])
            : [];
          const askQuestions = isQuestion && questionChoices.length
            // An ACP question answers with one of its option ids, never free text.
            ? parseAskQuestions({ questions: [{ question: summary, options: questionChoices, custom: false }] }) ?? undefined
            : undefined;
          const requestId = newId();
          const finish = (
            behavior: string,
            source: "user" | "timeout" | "system" = "user",
            message?: string,
            always?: boolean,
          ): RequestOutcome => {
            if (!current.asks.delete(requestId)) return "unavailable";
            clearTimeout(timer);
            const want = behavior === "allow" ? "allow" : "reject";
            const forSession = want === "allow" && always === true && !isQuestion && !current.controlsHost;
            const picked = askQuestions
              ? questionAnswersByQuestion(message ?? "", askQuestions)[askQuestions[0]!.question] ?? message
              : message;
            const named = isQuestion && behavior === "answer"
              ? options.filter((option) => option.optionId === picked || parseChoices([option.name], 1)?.[0] === picked)
              : [];
            const optionId = behavior === "cancel"
              ? null
              : isQuestion
                ? named.length === 1 && typeof named[0].optionId === "string" ? named[0].optionId : null
                : forSession
                  ? optionAlways ?? optionFor("allow")
                  : optionFor(want);
            if (forSession && !optionAlways && optionId && operationKey) {
              const remembered = sessionAllows.get(threadId) ?? new Set<string>();
              remembered.add(operationKey);
              sessionAllows.set(threadId, remembered);
            }
            if (behavior !== "cancel" && !optionId) {
              if (!isQuestion) missing(want);
              else if (behavior === "answer") {
                emit({ ...base(threadId, current.turnId), type: "runtime.error", message: QUESTION_NO_MATCH_NOTE });
              }
            }
            send({
              jsonrpc: "2.0",
              id: msg.id,
              result: optionId ? { outcome: { outcome: "selected", optionId } } : cancelled,
            });
            // ACP means "cancelled" only while cancelling the prompt turn, so an agent may then wait for
            // session/cancel (Antigravity does): end the turn.
            if (!optionId && behavior !== "cancel" && session.current === current) active.get(threadId)?.interrupt();
            emit({
              ...base(threadId, current.turnId),
              type: "request.resolved",
              requestId,
              behavior: optionId && isQuestion ? "answer" : optionId && behavior === "allow" ? "allow" : "deny",
              source: optionId ? source : "system",
              approvalScope: current.controlsHost ? "local-computer" : undefined,
            });
            return !optionId ? "rejected" : isQuestion ? "answered" : behavior === "allow" ? "allowed-once" : "rejected";
          };
          const timer = setTimeout(() => {
            emit({ ...base(threadId, current.turnId), type: "runtime.error", message: DENY_TIMEOUT_NOTE });
            finish("deny", "timeout");
          }, 15 * 60_000);
          timer.unref?.();
          current.asks.set(requestId, finish);
          emit({
            ...base(threadId, current.turnId),
            type: "request.opened",
            requestId,
            requestType: isQuestion ? "question" : "permission",
            tool,
            summary,
            ...acpShellRequest(isShellCommand, isQuestion ? undefined : toolCall.rawInput, commandCwd), ...(!isQuestion && acpReadPaths(toolCall) ? { reads: acpReadPaths(toolCall) } : {}),
            requiresExplicitApproval: isShellCommand && (
              toolCall.rawInput?.dangerouslyDisableSandbox === true || toolCall.rawInput?.sandbox_permissions === "require_escalated"
            ) || undefined,
            choices: askQuestions?.[0]?.options.map(option => option.label) ?? (isQuestion ? questionChoices : undefined),
            ...(askQuestions ? { questions: askQuestions } : {}),
            approvalScope: current.controlsHost ? "local-computer" : undefined,
            allowSession: !isQuestion && !current.controlsHost ? true : undefined,
          });
        };

        const filterUpdate = support.updateFilter?.();
        const handleNotification = (msg: any) => {
          // Vendor side-channels (grok's `_x.ai/*`) are only teed to the native log.
          if (msg.method !== "session/update") return;
          const p = msg.params ?? {};
          if (p._meta?.isReplay === true) return;
          session.commands = advertisedCommands(p.update) ?? session.commands;
          const current = session.current;
          if (support.modelVariants && p.update?.sessionUpdate === "config_option_update") {
            receiveConfigOptionUpdate(session, p.sessionId, p.update);
            return;
          }
          if (current && ["agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update", "plan"].includes(p.update?.sessionUpdate)) {
            current.state.startupActivity = true; if (current.state.promptSent) { current.acknowledge(); clocks.get(current.turnId)?.firstUpdate(Date.now()); }
          }
          if (!current || !current.state.promptSent) return void (!current && support.backgroundWork?.wakes(p.update) && endBackground(threadId, session));
          const u = filterUpdate ? filterUpdate(p.update ?? {}) : p.update ?? {};
          if (!u || (u.sessionUpdate === "agent_message_chunk" && typeof u.content?.text === "string" && current.steering?.swallow(u.content.text))) return;
          const finished = u.status === "completed" || u.status === "failed";
          const toolEnded = (itemId: string | undefined) => {
            current.state.producedItem = true;
            const screen = current.screens.observe(itemId, u.title);
            for (const event of acpToolEndEvents(u, itemId, current.endedToolIds, screen)) emit({ ...base(threadId, current.turnId), ...event });
          };
          switch (u.sessionUpdate) {
            case "agent_message_chunk": {
              const content = u.content;
              const delta = content?.text;
              if (content?.type === "image" && typeof content.data === "string" && content.data) {
                current.flushAssistantText();
                current.state.producedItem = true;
                emit({
                  ...base(threadId, current.turnId),
                  type: "item.completed",
                  itemType: "assistant_image",
                  data: content.data,
                  alt: "Generated image",
                });
              } else if (typeof delta === "string" && delta) {
                const messageId = typeof u.messageId === "string" ? u.messageId : null;
                if (support.resendsReasoningReply && messageId && messageId === current.state.textMessageId
                    && isHermesReasoningReplay(delta, current.state.text)) break;
                current.state.textMessageId = messageId;
                current.state.text += delta;
                const trimmed = current.state.text.trimStart();
                if (!trimmed.startsWith("<SYSTEM_MESSAGE") &&
                    !trimmed.startsWith("The following is a <SYSTEM_MESSAGE") &&
                    !trimmed.startsWith("<SYSTEM_NOTIFICATION")) {
                  if (!current.state.producedItem && !current.state.deltaHoldingDone
                      && !current.runningTools.size && !current.asks.size
                      && couldStillBeAntigravityMcpInitReply(trimmed)) {
                    current.state.heldTextDelta += delta;
                  } else {
                    const out = current.state.heldTextDelta ? `${current.state.heldTextDelta}${delta}` : delta;
                    current.state.heldTextDelta = "";
                    current.state.deltaHoldingDone = true;
                    emit({ ...base(threadId, current.turnId), type: "content.delta", streamKind: "assistant_text", delta: out });
                  }
                }
              }
              break;
            }
            case "agent_thought_chunk": {
              const delta = u.content?.text;
              if (typeof delta === "string" && delta) emit({ ...base(threadId, current.turnId), type: "content.delta", streamKind: "reasoning_text", delta });
              break;
            }
            case "tool_call": {
              current.flushAssistantText();
              trackRunningTool(current, u, "pending");
              // ACP can send a tool_call already marked completed or failed (e.g. on a denied permission) with no
              // tool_call_update after it.
              const itemId = (typeof u.toolCallId === "string" && u.toolCallId) ? u.toolCallId
                : finished ? `acp-tool-unkeyed-${++unkeyedToolSeq}` : nextUnkeyedToolId(current);
              emit({
                ...base(threadId, current.turnId),
                type: "item.started",
                itemType: "tool",
                itemId,
                title: u.rawInput?.command != null ? commandTitle(String(u.rawInput.command)) : textPrefix(String(u.title ?? "tool"), 80),
                summary: commandSummary(u.rawInput),
                input: toolDetailPreview(u.rawInput),
              });
              if (finished) toolEnded(itemId);
              else current.screens.observe(itemId, u.title);
              break;
            }
            case "tool_call_update": {
              trackRunningTool(current, u);
              const id = typeof u.toolCallId === "string" && u.toolCallId ? u.toolCallId : undefined;
              if (finished) toolEnded(id ?? current.unkeyedToolIds.shift());
              else current.screens.observe(id ?? current.unkeyedToolIds[0], u.title);
              break;
            }
            case "usage_update":
            case "session_info_update":
            case "plan": {
              const report = readSessionReport(u, p._meta, current.state, session);
              if (report.context) emit({ ...base(threadId, current.turnId), type: "thread.token-usage.updated", input: 0, output: 0, ...report.context });
              if (!report.step) break;
              current.flushAssistantText();
              const itemId = `plan-${newId()}`;
              emit({ ...base(threadId, current.turnId), type: "item.started", itemType: "tool", itemId, ...report.step });
              emit({ ...base(threadId, current.turnId), type: "item.completed", itemType: "tool", itemId, ok: true });
              break;
            }
          }
          // A call still running (its kind, file and diff so far) feeds the chat's status line.
          for (const live of [acpToolProgress(u), acpToolOutput(u)]) if (live) emit({ ...base(threadId, current.turnId), ...live });
        };

        const session: AcpSession = {
          child: host.child,
          host,
          acp,
          launch,
          env,
          cwd,
          contractKey,
          sessionKey: null,
          get sessionId() { return acp.sessionId; },
          set sessionId(id: string | null) { acp.sessionId = id; },
          sessionConfigResult: null,
          get initResult() { return host.initResult; },
          set initResult(result: any) { host.initResult = result; },
          get authenticated() { return host.authenticated; },
          set authenticated(done: boolean) { host.authenticated = done; },
          idleTimer: null, appliedConfig: new AppliedConfig(),
          closing: false,
          dead: false,
          get stderr() { return host.stderrTail.text; },
          current: null,
        };
        acp.inbound = {
          request: (msg) => {
            const current = session.current;
            if (!current) refuse(msg, send);
            else handleServerRequest(msg, current);
          },
          notification: handleNotification,
          busy: () => Boolean(session.current?.asks.size || session.current?.runningTools.size),
          error: (e) => {
            session.dead = true;
            const current = session.current;
            if (!current || current.state.cancelling) return;
            emit({ ...base(threadId, current.turnId), type: "runtime.error", ...describeSpawnFailure(e, launch.command, cwd),
              ...(!current.state.promptSent ? { unsent: true as const } : {}) });
            settle(threadId, session, false, "spawn_error");
          },
          exit: function exit(code, signal, found?: string | null) {
            session.dead = true;
            // An engine with a Node.js minimum waits for the version read at launch, to say when that is too old.
            if (nodeVersion && found === undefined) return void nodeVersion.then((version) => exit(code, signal, version ?? null));
            const current = session.current;
            if (current?.state.cancelling) return;
            if (current) {
              if (!current.state.stopped) emit({ ...base(threadId, current.turnId), type: "runtime.error",
                ...exitBeforeResult(support.displayName, code, signal, session.stderr, support.minNodeVersion, found),
                ...(!current.state.promptSent ? { unsent: true as const } : {}) });
              settle(threadId, session, current.state.stopped, current.state.stopped ? "cancelled" : "exit_before_result");
            } else if (sessions.get(threadId) === session) {
              // The identity check keeps an old child's exit from unlinking its replacement.
              sessions.delete(threadId);
            }
          },
        };
        return session;
      };

      const sendTurn = async (turn: SendTurnInput, retryOf?: string, mcpRetry?: McpInitRetryState, retry?: AcpRetryPreparation) => {
        const requireAvailable = () => { requireRunning(); retry?.check(); };
        requireAvailable();
        const standIn = startup.standsIn(turn), startedAt = Date.now();
        if (startupModelRefresh && !standIn) { await startupRefreshNow(startupModelRefresh); requireAvailable(); }
        const modelsWaitedMs = Date.now() - startedAt;
        await backgroundEnds.get(turn.threadId); requireAvailable();
        const parsedScope = parseToolScope(turn.toolScope);
        if (!parsedScope.ok) throw new Error(parsedScope.error);
        turn = { ...turn, toolScope: parsedScope.scope };
        if (narrowsNativeTools(turn.toolScope) && !support.toolScopeSessionParams) {
          throw new Error(`${support.displayName}: native tool selection is not supported by this engine. Keep native:* in the selection or choose a supported engine.`);
        }
        const { threadId } = turn;
        if (active.has(threadId) && active.get(threadId) !== retry) throw new Error("a turn is already running on this thread");
        const turnConfig = turn.approvalMode === undefined
          ? config
          : { ...config, fullAuto: turn.approvalMode === "full" && supportsApprovalMode(DRIVER_KIND, "full") };
        const controlsHost = turn.integrations?.localComputer?.scope === "local-computer";
        if (controlsHost && (turnConfig.fullAuto || support.localComputerFullAccessOnly) && turn.approvalMode !== "full") {
          throw new Error("local computer control requires interactive provider approvals");
        }
        const turnId = retry?.turnId ?? retryOf ?? newId();
        const clock = ((retry !== undefined || retryOf !== undefined) ? clocks.get(turnId) : undefined) ?? turnStartClock(DRIVER_KIND, startedAt);
        if (clocks.has(turnId)) clock.retried(); else clocks.set(turnId, clock);
        clock.waited("models", modelsWaitedMs);
        const cwd = turn.cwd ?? turnConfig.workspace ?? homedir();
        const env = childEnv(turnConfig);
        if (
          support.requireAuthenticationBeforeSpawn
          && !skipSubscriptionAuthForLocalInject(turn.model)
        ) {
          const authenticated = await support.isAuthenticated(env, turnConfig, instanceId, instanceEnvNames(input.environment, env));
          requireAvailable();
          if (!authenticated) {
            if (retry) { retry.fail(support.loginNote, "auth_required", { setup: true, unsent: true }); return { turnId }; }
            emit({ ...base(threadId, turnId), type: "turn.started" });
            emit({ ...base(threadId, turnId), type: "runtime.error", message: support.loginNote, setup: true, unsent: true });
            emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "auth_required", cost: null, unsent: true });
            return { turnId };
          }
        }
        const resolvedModel = support.resolveTurnModel?.(turn.model, env, catalog.models);
        const toolLimitKey = JSON.stringify([instanceId, resolvedModel ?? null]);
        const ownMcp = acpOwnMcpTransport(support);
        const mcpServers = acpMcpServers(turn, { http: loopbackUnproxied(env, ownMcp === "http"), engine: support.driverKind,
          toolBudget: mcpToolBudget(learnedToolCountLimit(toolLimitKey), support.engineTools ?? 32) });
        if (ownMcp === "advertised") loopbackUnproxied(env, true);
        support.applyTurnEnv?.(env, {
          model: resolvedModel, requestedModel: turn.model, fullAuto: turnConfig.fullAuto === true, botId: turn.botId, cwd, toolScope: turn.toolScope,
          threadId, mcpServers,
        });
        let cliTurn =
          resolvedModel !== undefined && resolvedModel !== turn.model
            ? { ...turn, model: resolvedModel }
            : turn;
        let launch: { command: string; args?: string[]; env?: Record<string, string | undefined>; ro?: readonly string[]; rw?: readonly string[] };
        try {
          launch = support.resolveCommand
            ? await support.resolveCommand(env, turnConfig, instanceId)
            : { command: turnConfig.cli };
        } catch (error) {
          requireAvailable();
          if (retry) { retry.fail(error, "setup_required", { setup: true, unsent: true }); return { turnId }; }
          emit({ ...base(threadId, turnId), type: "turn.started" });
          emit({
            ...base(threadId, turnId),
            type: "runtime.error",
            message: error instanceof Error ? error.message : String(error),
            setup: true,
            unsent: true,
          });
          emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "setup_required", cost: null, unsent: true });
          return { turnId };
        }

        requireAvailable();
        const spawnArgs = support.spawnArgs(turnConfig, cliTurn);
        const spawnEnv = launch.env ?? env;
      // The child env is part of the spawn contract, hashed so secrets never sit in the key.
        const envFingerprint = createHash("sha256").update(JSON.stringify(spawnEnv)).digest("hex").slice(0, 16);
        const inheritedScopeFingerprint = narrowsNativeTools(turn.toolScope) && support.toolScopeCacheKey
          ? createHash("sha256").update(support.toolScopeCacheKey({ config: turnConfig, env, cwd })).digest("hex") : null;
        const processContract = [launch.command, launch.args ?? [], spawnArgs,
          support.sessionScopedApproval ? null : turnConfig.fullAuto === true, envFingerprint,
          support.spawnFingerprint?.(spawnEnv, turnConfig) ?? null, launch.ro ?? [], launch.rw ?? [], boxAudienceKey(cwd)];
        const contractKey = JSON.stringify([...processContract, cwd, turn.toolScope ?? null, inheritedScopeFingerprint]);
        const launchModel = support.sessionModelEnv && cliTurn.model && /^[\w.:/-]{1,200}$/u.test(cliTurn.model)
          && catalog.accountModels?.has(cliTurn.model) && !standIn ? cliTurn.model : undefined;
        const launchEnv = support.sessionModelEnv && launchModel
          ? { ...spawnEnv, [support.sessionModelEnv]: launchModel }
          : spawnEnv;
        let launchedThisTurn = false;
        // The folder and the tool selection ride session/new, so threads differing only there can share a process (in the bot box, only one bot's); never two audiences of a Team Cloud, whose engine homes differ.
        const hostKey = support.shareProcess && inheritedScopeFingerprint === null ? JSON.stringify([...processContract, launchModel ?? null, engineHomes.scope(), sharedBoxScope(cwd)]) : null;
        const launchSession = () => {
          const opened = openSession(threadId, launch, [...(launch.args ?? []), ...spawnArgs], launchEnv, cwd, contractKey, hostKey);
          opened.launchModel = launchModel;
          launchedThisTurn = true;
          if (opened.host.opened === 1) clock.spawned(Date.now());
          return opened;
        };
        const sessionKey = JSON.stringify([mcpServers, turn.toolScope ?? null, inheritedScopeFingerprint]);

        if (turn.sessionReset) {
          closeSession(threadId, "reset");
          sessionAllows.delete(threadId);
        }
        const pooled = sessions.get(threadId);
        let session: AcpSession;
        if (pooled && !pooled.dead && !pooled.closing && pooled.contractKey === contractKey && !stderrFailureOf(pooled.host)
            && (!support.restartOnMcpChange || pooled.sessionKey === liveSessionKey(sessionKey, sessionSystem(support, pooled.initResult, instanceId, turn)))) {
          stopIdleClose(`${instanceId}\0${threadId}`, pooled.idleTimer); // busy again: no longer idle
          pooled.idleTimer = null;
          session = pooled;
        } else {
          if (pooled) {
            if (pooled.dead) sessions.delete(threadId);
            else closeSession(threadId, "contract");
          }
          const joining = sharedHost(hostKey, threadId, cwd);
          const admittingAt = Date.now();
          await turn.engineAdmission?.(joining ? "session" : "process", joining?.child.pid);
          clock.waited("room", Date.now() - admittingAt);
          requireAvailable();
          if (active.has(threadId) && active.get(threadId) !== retry) throw new Error("a turn is already running on this thread");
          session = launchSession();
          sessions.set(threadId, session);
        }
      // `session` rebinds when the establishment retry respawns the child: never capture its connection.
        const request = (
          method: string,
          params: unknown,
          timeoutMs?: number,
          receive?: (result: any) => void,
          idleMs?: number,
          idleMessage?: string | (() => string),
        ): Promise<any> =>
          timed(clock, method, signIn.refused(session.host) ?? session.acp.request(method, params, timeoutMs, receive, idleMs, idleMessage));

        const state: AcpTurn["state"] = { settled: false, promptSent: false, text: "", textMessageId: null, heldTextDelta: "", deltaHoldingDone: false, producedItem: false, repliedText: false, startupActivity: false, stopped: false, usagePeak: null, usageLast: null, usageCompacted: false, cancelling: false };
        let acknowledge = () => {};
        let rejectStartup = (_error: TurnNotStartedError) => {};
        const startupAck = turn.startupRecovery ? new Promise<{ turnId: string }>((resolve, reject) => {
          acknowledge = () => resolve({ turnId });
          rejectStartup = reject;
        }) : null;
        const asks = new Map<string, AcpAskFinish>();
        let reportedModel = turn.model;
        let variant = turn.variant;
        let staleProcess = false;
      // Still set if configuring throws: the pooled session may keep an earlier turn's looser mode.
        let approvalUnconfirmed = false;
        const modelControls = new SessionModelControls({
          selection: support.selectModel, variants: support.modelVariants === true, displayName: support.displayName,
          model: () => cliTurn.model, reportedModel: () => reportedModel,
          state: () => session.sessionConfigResult, store: (result) => { session.sessionConfigResult = result; },
          report: (model, variants) => emit({ ...base(threadId, turnId), type: "session.model-variants", model, variants }),
        });
        const receiveModelVariants = (result: any, replace = false) => modelControls.receive(result, replace);
        const requestedVariantOption = () => modelControls.variant(variant);

        const flushAssistantText = () => {
          if (state.heldTextDelta) {
            const held = state.heldTextDelta;
            state.heldTextDelta = "";
            state.deltaHoldingDone = true;
            emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "assistant_text", delta: held });
          }
          const raw = state.text;
          state.text = "";
          const text = stripLeakedSystemHarnessMessages(raw);
          if (!text.trim()) return;
          state.producedItem = true;
          state.repliedText = true;
          emit({ ...base(threadId, turnId), type: "item.completed", itemType: "assistant_text", text });
        };
        const current: AcpTurn = {
          turnId,
          turn: cliTurn,
          turnConfig,
          controlsHost,
          state,
          acknowledge,
          asks,
          runningTools: new Set(),
          unkeyedToolIds: [],
          endedToolIds: new Set(),
          screens: screenToolCalls(turn, mcpServers.map((server) => server.name)),
          interruptTimer: null,
          stopQuietWatch: null,
          flushAssistantText,
          receiveModelVariants,
          steering: support.steer && turnSteering(support.steer, {
            open: () => state.promptSent && !state.settled && !state.stopped && !session.closing,
            commands: () => session.commands,
            initializeResult: () => session.initResult,
            env: spawnEnv,
            prompt: (text, images) => request("session/prompt", { sessionId: session.sessionId, prompt: [{ type: "text", text }, ...(images ?? [])] }, undefined, undefined, promptIdleTimeoutMs()),
            extension: (method, text, images) => request(method, { sessionId: session.sessionId, prompt: [{ type: "text", text }, ...(images ?? [])] }, STEER_REQUEST_TIMEOUT_MS),
          }),
        };

        const interrupt = () => {
          state.stopped = true;
          if (session.sessionId) {
            session.acp.send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: session.sessionId } });
            if (current.interruptTimer) clearTimeout(current.interruptTimer);
            current.interruptTimer = setTimeout(() => {
              state.cancelling = true;
              void endUncancelled(threadId, session).then((ended) => settle(threadId, session, ended, ended ? "cancelled" : "stop_failed"));
            }, 5_000);
            current.interruptTimer.unref?.();
          } else {
            closeSession(threadId, "stop");
          }
        };
        const owner = { stop: () => { state.stopped = true; closeSession(threadId, "stop"); }, interrupt, turnId, asks };
        if (retry) retry.take(owner); else active.set(threadId, owner);
        if (retry === undefined && retryOf === undefined) emit({ ...base(threadId, turnId), type: "turn.started" });
        session.current = current;
        const retryTurn = (next: SendTurnInput, ready?: Promise<void>, close?: string, cancelReady?: () => void) => {
          acknowledge(); state.settled = true; session.current = null; current.stopQuietWatch?.();
          if (current.interruptTimer) clearTimeout(current.interruptTimer);
          const preparing = new AcpRetryPreparation(active, threadId, turnId,
            () => { cancelReady?.(); if (sessions.get(threadId) === session) closeSession(threadId, "retry-preparation"); },
            ({ message, setup, unsent, ...end }) => {
              const flags = { ...(setup ? { setup } : {}), ...(unsent ? { unsent } : {}) };
              if (message !== undefined) emit({ ...base(threadId, turnId), type: "runtime.error", message, ...flags });
              emit({ ...base(threadId, turnId), type: "turn.completed", ...end, ...flags, cost: null });
            });
          if (close) closeSession(threadId, close);
          return preparing.run(async () => { await ready; preparing.check(); return sendTurn(next, turnId, mcpRetry, preparing); });
        };

        (async () => {
          let pendingSplitReceipt: PendingPromptSplitReceipt | null = null, modelsMissing = false;
          try {
            const handshake = async (): Promise<boolean> => {
              for (const child of retiring.get(threadId) ?? []) {
                const stopped = await retireChild(threadId, child);
                if (state.settled || session.closing) throw new Error("session closed");
                if (!stopped) {
                  closeSession(threadId, "replace-failed");
                  throw new Error(`${support.displayName} could not close its previous tool session. Try again.`);
                }
              }
              if (state.settled || session.closing) throw new Error("session closed");
              if (!session.initResult) {
                session.initResult = await session.host.once("initialize", () => request(
                  "initialize",
                  {
                    protocolVersion: 1,
                    ...(support.initializeMeta ? { _meta: support.initializeMeta } : {}),
                    clientInfo: ACP_CLIENT_INFO,
                    clientCapabilities: {
                      fs: {
                        readTextFile: support.clientFileSystem === true,
                        writeTextFile: support.clientFileSystem === true,
                      },
                      terminal: false,
                      ...(support.clientCapabilitiesMeta ? { _meta: support.clientCapabilitiesMeta } : {}),
                    },
                  },
                  INIT_TIMEOUT,
                ));
              }
              if (!skipSubscriptionAuthForLocalInject(turn.model) && !session.authenticated && !support.skipsAuthenticate?.(instanceId)) {
                const methods: Array<{ id?: string }> = Array.isArray(session.initResult?.authMethods)
                  ? session.initResult.authMethods
                  : [];
                const methodId = support.pickAuthMethod(methods, spawnEnv);
                if (methodId) {
                  try {
                    await session.host.once("authenticate", () => request("authenticate", { methodId }, INIT_TIMEOUT));
                    session.authenticated = true;
                  } catch (error) {
                    const failed = signIn.authenticateFailed(error, support.authFailure);
                    if (failed) throw failed;
                  }
                } else if (support.authFailure === "fail") {
                  throw new Error(support.loginNote);
                }
              }
              const images = turn.images ?? [];
              const accepts = session.initResult?.agentCapabilities?.promptCapabilities?.image === true ||
                support.acceptsUnadvertisedImages?.(session.initResult) === true;
              if (images.length && support.images === true && !accepts) {
                throw new Error(
                  `${support.displayName} is configured for image attachments, but this installed runtime does not advertise ACP image input. Update the ${support.displayName} CLI or send the message without an image.`,
                );
              }
              return accepts;
            };
            let runtimeAcceptsImages = await handshake();
            let init = session.initResult;
            const heldSystem = () => sessionSystem(support, init, instanceId, turn);

            await backgroundEnds.get(threadId); const cursor = turn.sessionReset || mcpRetry ? null : support.backgroundWork ? support.backgroundWork.resumeCursor(turn.resumeCursor, session.sessionId, session) : typeof turn.resumeCursor === "string" ? turn.resumeCursor : null;
            let promptTurn = turn;
            let rebuiltFromReplay = false; const staleBearer = bearers.changed(threadId, cursor, mcpServers);
            if (mcpRetry?.hadResumeCursor) {
              if (!mcpRetry.initialTurn.recoveryText?.trim()) {
                throw new Error(`${support.displayName} session could not be resumed and the turn carries no recovery text to rebuild from`);
              }
              const recovery = recoveryPromptFor({
                recoveryText: mcpRetry.initialTurn.recoveryText,
                currentText: mcpRetry.initialTurn.text,
                failure: "before-accept",
              });
              promptTurn = { ...turn, text: recovery.text };
              rebuiltFromReplay = recovery.replayed;
            }
            for (;;) {
              const liveSessionId = session.sessionId;
              if (liveSessionId !== null && session.sessionKey === liveSessionKey(sessionKey, heldSystem()) && (cursor === null || cursor === liveSessionId)) {
                break;
              }
              const selectionParams = narrowsNativeTools(turn.toolScope)
                ? support.toolScopeSessionParams!(turn, init, mcpServers.length > 0, { config: turnConfig, env, cwd }) : {};
              let loaded = false;
              if (cursor && !brokenSessions.has(cursor) && !staleBearer) {
                try {
                  await request(
                    support.resumeMethod === "resume" ? "session/resume" : "session/load",
                    { sessionId: cursor, cwd, mcpServers: support.mcpServersFromLaunch ? [] : acpSessionMcpServers(mcpServers, ownMcp, init, support.takesUnadvertisedHttpMcp, support.sessionToolBudget), ...selectionParams, ...support.sessionSetupParams?.(init, heldSystem()) },
                    support.sessionSetupTimeoutMs ?? LOAD_SESSION_TIMEOUT,
                    (result) => {
                      if (result) {
                        loaded = true;
                        session.sessionId = cursor;
                        session.sessionKey = liveSessionKey(sessionKey, heldSystem());
                        session.appliedConfig.clear();
                        receiveModelVariants(result, true);
                      }
                    },
                  );
                } catch (error) {
                  const classification = support.classifyError?.(error);
                  const missingSession = acpMissingSession(error, cursor);
                  if (classification === "invalid_credentials" || classification === "inactive_subscription"
                      || ((error as any)?.code === -32602 && !missingSession)
                      || extractAcpMcpInitFailure(error) !== null) throw error;
                }
              }
              if (loaded) break;
              if (cursor && liveSessionId === cursor) {
                session.current = null;
                closeSession(threadId, "reestablish");
                session = launchSession();
                sessions.set(threadId, session);
                session.current = current;
                runtimeAcceptsImages = await handshake();
                init = session.initResult;
                continue;
              }
              sessionAllows.delete(threadId);
              if (cursor) {
                if (!turn.recoveryText?.trim()) throw new Error(`${support.displayName} session could not be resumed and the turn carries no recovery text to rebuild from`);
                const recovery = recoveryPromptFor({
                  recoveryText: turn.recoveryText,
                  currentText: turn.text,
                  failure: "before-accept",
                });
                promptTurn = { ...turn, text: recovery.text };
                rebuiltFromReplay = recovery.replayed;
              }
              await request("session/new", { cwd, mcpServers: support.mcpServersFromLaunch ? [] : acpSessionMcpServers(mcpServers, ownMcp, init, support.takesUnadvertisedHttpMcp, support.sessionToolBudget), ...selectionParams, ...support.sessionSetupParams?.(init, heldSystem()) }, support.sessionSetupTimeoutMs ?? NEW_SESSION_TIMEOUT, (result) => {
                session.sessionId = typeof result?.sessionId === "string" ? result.sessionId : null;
                session.sessionKey = liveSessionKey(sessionKey, heldSystem());
                session.appliedConfig.clear();
                receiveModelVariants(result, true);
              });
              break;
            }
            const sessionId = session.sessionId;
            if (sessionId === null) throw new Error("session/new returned no sessionId"); bearers.opened(threadId, sessionId, mcpServers);
            let selectedModel: string | null = null;
            let sessionStarted = false;
            const emitSessionStarted = () => {
              if (sessionStarted) return;
              sessionStarted = true;
              const unreported = (mcpRetry?.detached ?? []).filter((item) => !mcpRetry!.reportedFailed.has(item.name));
              for (const item of unreported) mcpRetry!.reportedFailed.add(item.name);
              emit({
                ...base(threadId, turnId),
                type: "session.started",
                sessionId,
                model: selectedModel ?? init?._meta?.modelState?.currentModelId ?? cliTurn.model ?? null,
                ...(rebuiltFromReplay ? { rebuilt: true } : {}),
                ...(unreported.length
                  ? {
                      mcpFailed: unreported.map((item) => item.name),
                      mcpFailureReasons: Object.fromEntries(unreported.map((item) => [item.name, item.error])),
                    }
                  : {}),
              });
              for (const item of mcpRetry?.detached ?? []) {
                if (!item.auth || mcpRetry!.notifiedAuth.has(item.name)) continue;
                mcpRetry!.notifiedAuth.add(item.name);
                emit({
                  ...base(threadId, turnId),
                  type: "runtime.notice",
                  message: `The "${item.name}" MCP server refused its credentials (${item.error}) and was left out of this turn. Sign in again or update its API key in OpenMausBot (Plugins → MCP servers).`,
                });
              }
            };

            try {
              if (support.selectModel) {
                selectedModel = modelControls.modelOf(session.sessionConfigResult);
                // Committed before the setter runs: a failed switch still reports the session and respawns a stale process.
                const pick = pickSessionModel(support, {
                  configId: support.selectModel.configId, session, requested: turn, turn: cliTurn, variant, reportedModel,
                  catalog: catalog.models, launchedThisTurn,
                });
                if (pick.accountModels) catalog.accountModels = pick.accountModels;
                else if (launchedThisTurn && Boolean(cliTurn.model)) modelsMissing = true;
                staleProcess = pick.staleProcess;
                if (pick.notice) emit({ ...base(threadId, turnId), type: "runtime.notice", message: pick.notice, text: pick.noticeText });
                ({ turn: cliTurn, variant, reportedModel } = pick);
                current.turn = cliTurn;
                selectedModel = await modelControls.select(request, sessionId, INIT_TIMEOUT);
              }

              if (support.configureSession) {
                approvalUnconfirmed = support.sessionScopedApproval === true;
                await support.configureSession({
                  request: async (method, params, timeoutMs) => {
                    const result = await request(method, params, timeoutMs ?? SESSION_CONFIG_TIMEOUT);
                    if (method === "session/set_model" && params && typeof params === "object" &&
                        "modelId" in params && typeof params.modelId === "string") {
                      session.sessionConfigResult = {
                        ...session.sessionConfigResult,
                        models: { ...session.sessionConfigResult?.models, currentModelId: params.modelId },
                      };
                    }
                    if (method === "session/set_config_option" && Array.isArray(result?.configOptions)) {
                      session.sessionConfigResult = { ...session.sessionConfigResult, configOptions: result.configOptions };
                    }
                    return result;
                  },
                  sessionId,
                  instanceId,
                  env: spawnEnv,
                  config: turnConfig,
                  turn: cliTurn,
                  sessionModels: Array.isArray(session.sessionConfigResult?.models?.availableModels)
                    ? session.sessionConfigResult.models.availableModels
                    : [],
                  currentModelId: session.sessionConfigResult?.models?.currentModelId,
                  applied: session.appliedConfig,
                  configOptions: Array.isArray(session.sessionConfigResult?.configOptions)
                    ? session.sessionConfigResult.configOptions
                    : [],
                  notice: (message) => {
                    if (session.fallbackNotice === message) return;
                    session.fallbackNotice = message;
                    emit({ ...base(threadId, turnId), type: "runtime.notice", message });
                  },
                });
                approvalUnconfirmed = false;
                // initialize's currentModelId is the CLI default, not this turn's model.
                if (!selectedModel && cliTurn.model) selectedModel = cliTurn.model;
              }
              const option = variant === undefined ? null : requestedVariantOption();
              if (option && variant !== undefined && !session.appliedConfig.holds(option.configId, variant, option.currentValue)) {
                await request("session/set_config_option", { sessionId, configId: option.configId, value: variant }, SESSION_CONFIG_TIMEOUT, receiveModelVariants)
                  .catch((error) => { session.appliedConfig.clear(); throw error; });
                if (requestedVariantOption().currentValue !== variant) throw (session.appliedConfig.clear(), new Error(`${support.displayName} did not apply variant ${variant}`));
                session.appliedConfig.accepted(option.configId, variant);
              }
            } catch (error) {
              // session.started is the only place the resume cursor is recorded.
              emitSessionStarted();
              throw error;
            }
            emitSessionStarted();
            const { input: promptInput, note: contextNote, split } = turnPrompt(DRIVER_KIND, { threadId, sessionId }, turn, promptTurn, heldSystem(), ACP_PROMPT_RE_ANCHOR_TURNS);
            if (split) { state.usagePeak = split.previous?.peakUsed ?? split.previous?.lastUsed ?? null; pendingSplitReceipt = split; }
            const text = support.buildPromptText
              ? support.buildPromptText(promptInput)
              : promptInput.system
                ? `${promptInput.system}\n\n${promptInput.text}`
                : promptInput.text;
            const imageBlocks = support.images === true && runtimeAcceptsImages
              ? await readAcpImageBlocks(turn.images ?? [])
              : []; const media = await readAcpMediaLinks(support.mediaLinks === true && !turn.guestConfined ? turn.text : "", imageBlocks.reduce((sum, block) => sum + Math.floor(block.data.length * 3 / 4), 0), ACP_MEDIA_MAX_BYTES, cwd);
            if (support.modelVariants && !modelControls.confirms(cliTurn.model)) {
              throw new Error(`${support.displayName} changed model before the prompt`);
            }
            if (variant !== undefined && requestedVariantOption().currentValue !== variant) {
              throw new Error(`${support.displayName} changed variant before the prompt`);
            } const promptOutcome = await support.promptOutcome?.(instanceId, sessionId, selectedModel ?? cliTurn.model);
            if (state.settled || state.stopped || session.closing) throw new Error("turn stopped");
            state.promptSent = true; clock.promptSent(Date.now());
            if (!support.promptUnreachedModel) acknowledge();
            const promptIdleMs = promptIdleTimeoutMs();
            const quiet = startQuietWatch(threadId, session, current);
            const result = await request(
              "session/prompt",
              { sessionId, prompt: [{ type: "text", text: text + media.note }, ...imageBlocks, ...media.blocks, ...(contextNote ? [{ type: "text", text: contextNote }] : []), ...(support.promptNote ? [{ type: "text", text: support.promptNote }] : [])] },
              undefined,
              undefined,
              promptIdleMs,
              () => {
                const last = quiet.lastState();
                return `${support.displayName} sent nothing for ${formatQuietLimit(promptIdleMs)} with no tool running, so the turn was stopped as stuck` +
                  `${last ? ` (last seen: ${lastSeenPhrase(last, support.quietConnection)})` : ""}. Send the message again to retry.`;
              },
              );
            const harnessFailed = stderrFailureOf(session.host); if (harnessFailed) throw harnessFailed;
            const steersOut = current.steering?.promptAnswered();
            if (steersOut && !state.stopped) { current.flushAssistantText(); await steersOut; }
            if (pendingSplitReceipt) {
              commitPromptSplitReceipt(DRIVER_KIND, pendingSplitReceipt, { compacted: state.usageCompacted, last: state.usageLast, peak: state.usagePeak });
            }
            const answers = turnAnswers(support.steer, result, current.steering?.replies);
            if (current.steering?.failure !== undefined && !state.stopped) throw current.steering.failure;
            const runOf = (answer: unknown) => support.steer && "run" in support.steer ? support.steer.run?.(answer) : undefined;
            for (const [index, answer] of answers.entries()) {
              const run = runOf(answer);
              if (run !== undefined && answers.slice(index + 1).some((later) => runOf(later) === run)) continue;
              const tokens = promptTokenUsage(answer);
              if (tokens) emit({ ...base(threadId, turnId), type: "thread.token-usage.updated", ...tokens });
            }
            const final = answers.at(-1);
            const reason = final?.stopReason;
            const outcomeFailure = await promptOutcome?.(final);
            const replyMcpFailure = !state.producedItem && !state.deltaHoldingDone && !current.runningTools.size && !asks.size
              ? reportedMcpInitFailureFromReply(state.text, support.displayName)
              : undefined;
            const reported = outcomeFailure instanceof AcpReportedFailure && !outcomeFailure.mcpInitFailure && !outcomeFailure.acpUsageLimit && replyMcpFailure
              ? replyMcpFailure
              : (outcomeFailure ?? replyMcpFailure);
            if (reported) throw reported;
            if (reason === "end_turn") settle(threadId, session, true, null);
            else if (reason === "cancelled" || state.stopped) settle(threadId, session, true, "cancelled");
            else {
              emit({
                ...base(threadId, turnId),
                type: "runtime.error",
                ...acpStopFailure(final, support.displayName),
              });
              settle(threadId, session, false, reason ?? "failed");
            }
          } catch (raw) { const e = signIn.asked(raw) ?? raw;
            if (pendingSplitReceipt && state.promptSent && state.usageCompacted) {
              deletePromptSplitReceipt(DRIVER_KIND, pendingSplitReceipt.key);
            }
            if (!state.settled && !state.cancelling) {
              const mcpInitFailure = !state.producedItem && !state.deltaHoldingDone && !current.runningTools.size
                && !asks.size && !state.stopped && !session.closing
                ? extractAcpMcpInitFailure(e, state.text)
                : null;
              if (mcpInitFailure) {
                const currentCustom = turn.integrations?.custom;
                const isDetachableCustom = Boolean(
                  currentCustom
                  && !BUILTIN_ACP_MCP_SERVERS.has(mcpInitFailure.server)
                  && Object.hasOwn(currentCustom, mcpInitFailure.server),
                );
                const sanitizedReason = sanitizeMcpFailureReason(mcpInitFailure.reason) || "failed to initialize";
                const auth = isMcpAuthFailureReason(mcpInitFailure.reason);
                const initialTurn = mcpRetry?.initialTurn ?? turn;
                const initialCustomNames = mcpRetry?.initialCustomNames ?? Object.keys(currentCustom ?? {});
                const hadResumeCursor = mcpRetry?.hadResumeCursor
                  ?? (!turn.sessionReset && typeof turn.resumeCursor === "string" && turn.resumeCursor.length > 0);
                if (isDetachableCustom && (mcpRetry?.attempts ?? 0) < MAX_MCP_INIT_RETRIES
                    && (!hadResumeCursor || Boolean(initialTurn.recoveryText?.trim()))) {
                  const nextCustom = Object.fromEntries(
                    Object.entries(currentCustom!).filter(([name]) => name !== mcpInitFailure.server),
                  );
                  const detached: CustomMcpOffPromptEntry[] = [
                    ...(mcpRetry?.detached ?? []),
                    { name: mcpInitFailure.server, error: sanitizedReason, ...(auth ? { auth: true } : {}) },
                  ];
                  const rewrittenPrompts = rewriteDetachedCustomMcpPrompts(
                    initialTurn,
                    initialCustomNames,
                    Object.keys(nextCustom),
                    detached,
                  );
                  const nextTurn: SendTurnInput = {
                    ...turn,
                    ...rewrittenPrompts,
                    startupRecovery: undefined,
                    sessionReset: undefined,
                    resumeCursor: undefined,
                    integrations: {
                      ...turn.integrations,
                      custom: nextCustom,
                    },
                  };
                  acknowledge();
                  state.settled = true;
                  state.text = "";
                  state.heldTextDelta = "";
                  session.current = null;
                  current.stopQuietWatch?.();
                  if (current.interruptTimer) clearTimeout(current.interruptTimer);
                  if (pendingSplitReceipt) deletePromptSplitReceipt(DRIVER_KIND, pendingSplitReceipt.key);
                  active.delete(threadId);
                  sessionAllows.delete(threadId);
                  if (support.mcpServersFromLaunch || support.restartOnMcpChange || session.dead || session.closing || session.child.exitCode !== null) {
                    closeSession(threadId, "mcp-init-failed");
                  } else {
                    const poisonedSessionId = session.sessionId;
                    session.sessionId = null;
                    session.sessionKey = null;
                    session.sessionConfigResult = null;
                    session.fallbackNotice = undefined;
                    if (poisonedSessionId && session.initResult?.agentCapabilities?.sessionCapabilities?.close) {
                      void session.acp.request("session/close", { sessionId: poisonedSessionId }, 2_000).catch(() => {});
                    }
                  }
                  const nextRetry: McpInitRetryState = {
                    attempts: (mcpRetry?.attempts ?? 0) + 1,
                    initialTurn,
                    initialCustomNames,
                    hadResumeCursor,
                    detached,
                    reportedFailed: mcpRetry?.reportedFailed ?? new Set(),
                    notifiedAuth: mcpRetry?.notifiedAuth ?? new Set(),
                  };
                  void sendTurn(nextTurn, turnId, nextRetry).catch((retryErr) => {
                    emit({
                      ...base(threadId, turnId),
                      type: "runtime.error",
                      message: retryErr instanceof Error ? retryErr.message : String(retryErr),
                    });
                    emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "rpc_error", cost: null });
                  });
                  return;
                }
                // Unretried MCP init failure (built-in MCP, missing recoveryText, or retry cap reached):
                // discard synthetic reply text, retire the poisoned session id, and report any custom failures.
                if (pendingSplitReceipt) deletePromptSplitReceipt(DRIVER_KIND, pendingSplitReceipt.key);
                if (state.text) {
                  state.text = "";
                  state.heldTextDelta = "";
                }
                session.sessionId = null;
                session.sessionKey = null;
                const reportedSet = mcpRetry?.reportedFailed ?? new Set<string>();
                const unreported = [
                  ...(mcpRetry?.detached ?? []),
                  ...(isDetachableCustom ? [{ name: mcpInitFailure.server, error: sanitizedReason }] : []),
                ].filter((item) => !reportedSet.has(item.name));
                if (unreported.length) {
                  for (const item of unreported) reportedSet.add(item.name);
                  emit({
                    ...base(threadId, turnId),
                    type: "session.started",
                    sessionId: null,
                    model: cliTurn.model ?? null,
                    mcpFailed: unreported.map((item) => item.name),
                    mcpFailureReasons: Object.fromEntries(unreported.map((item) => [item.name, item.error])),
                  });
                }
              }
              if ((e as any)?.acpSessionBroken === true && session.sessionId) brokenSessions.add(session.sessionId);
              const untouched = retry === undefined && (retryOf === undefined || mcpRetry !== undefined) && !state.producedItem && !state.text && !current.runningTools.size && !asks.size && !state.stopped && !session.closing;
              if (untouched && (standIn || modelsMissing) && !state.promptSent && modelRefused(e)) {
                return void retryTurn({ ...turn, startupRecovery: undefined }, standIn ? startup.done() : undefined, standIn ? "stale-models" : "models-missing");
              }
              if (untouched && retryUnderToolLimit(e, { key: toolLimitKey, model: resolvedModel, engine: DRIVER_KIND,
                retry: () => retryTurn({ ...turn, startupRecovery: undefined, sessionReset: undefined, resumeCursor: session.sessionId ?? turn.resumeCursor }),
                failed: () => {} })) return;
              const message = e instanceof Error ? e.message : String(e);
              const code = support.classifyError?.(e) ?? (engineFailureKind(message) === "credits" ? "insufficient_funds" : undefined);
              const needsAuth = code === "invalid_credentials" || code === "inactive_subscription"
                || code === "insufficient_funds" || message === support.loginNote;
              const accountError = isAccountError(code);
              const transientBackoff = state.promptSent && untouched && !state.startupActivity && !current.steering?.steered && !needsAuth && !accountError ? transientEntityNotFoundBackoff(e, message) : null;
              if (transientBackoff) return void retryTurn({ ...turn, startupRecovery: undefined, sessionReset: undefined, resumeCursor: turn.sessionReset ? undefined : turn.resumeCursor }, transientBackoff.promise.then(() => undefined), "rpc-failure", transientBackoff.cancel);
              if (turn.startupRecovery && startupFailureRecoverable(e, message, code, { approvalUnconfirmed, promptSent: state.promptSent, promptUnreachedModel: support.promptUnreachedModel?.(e) === true })
                  && !needsAuth && !accountError && !state.startupActivity && !state.producedItem && !state.text
                  && !state.stopped && !session.closing && !asks.size && !current.runningTools.size) {
                // Quiesce first: the close must not publish a completion before the harness recovers.
                state.settled = true;
                session.current = null; current.stopQuietWatch?.();
                if (current.interruptTimer) clearTimeout(current.interruptTimer);
                closeSession(threadId, "startup-recovery");
                const stopped = session.host.links.size > 0 || await killCliTree(session.child).catch(() => false);
                if (current.interruptTimer) clearTimeout(current.interruptTimer);
                active.delete(threadId);
                if (stopped && !state.stopped) {
                  rejectStartup(new TurnNotStartedError(turnId, message));
                  return;
                }
                acknowledge();
                if (!state.stopped) emit({ ...base(threadId, turnId), type: "runtime.error", ...(engineFailure(support.displayName, message) ?? { message }) });
                emit({ ...base(threadId, turnId), type: "turn.completed", ok: state.stopped,
                  stopReason: state.stopped ? "cancelled" : "rpc_error", cost: null });
                return;
              }
              // After the person's Stop, a request the stop cut short is not an error.
              if (!state.stopped) emit({
                ...base(threadId, turnId), type: "runtime.error",
                ...acpRuntimeFailure(e, support.displayName, accountError ? { message: support.describeAccountError?.(code, cliTurn.model), text: support.accountErrorText?.(code) } : undefined),
                ...(needsAuth ? { setup: true } : {}), ...((e as any)?.acpPromptStall === true ? { stalled: true } : {}),
                ...((e as any)?.acpUsageLimit === true || (code === "quota_or_region_restriction" && LIMIT_WORDS.test(message)) ? support.limitFacts?.(message, cliTurn.model) ?? { limit: "engine" as const } : {}), // waited out, or the engine gave up: another AI can carry on
                ...(!state.promptSent ? { unsent: true as const } : {}),
              });
              // Never replay an accepted prompt (it may have run tools); evict before listeners start the next turn.
              if (signIn.is(e)) closeSession(threadId, "sign-in-required"); else if (!needsAuth && !accountError && ((e as any)?.acpPromptStall === true || (e as any)?.acpUsageLimit === true || (e as any)?.acpSessionFailure === true
                  || code === "upstream_outage") && session.child.exitCode === null && !session.closing) {
                closeSession(threadId, (e as any)?.acpPromptStall === true ? "prompt-stall" : "rpc-failure");
              } else if (approvalUnconfirmed && session.child.exitCode === null && !session.closing) {
                closeSession(threadId, "approval-unconfirmed");
              } else if (staleProcess && !state.promptSent && session.child.exitCode === null && !session.closing) {
                closeSession(threadId, "stale-models");
              }
              settle(threadId, session, state.stopped, state.stopped ? "cancelled" : needsAuth ? "auth_required" : (e as any)?.acpUsageLimit === true ? "quota" : "rpc_error");
            }
          }
        })();

        return startupAck ?? { turnId };
      };

      const snapshot = async (): Promise<ProviderSnapshot> => {
        const env = childEnv();
        if (support.snapshot) return support.snapshot(env, config, instanceId);
        const probe = await new Promise<{ version?: string; reason?: string; other?: true }>((resolve) => {
          execCli(config.cli, ["--version"], { timeout: 8000, env }, (err, stdout, stderr) => {
            if (err) {
              const failure = err as NodeJS.ErrnoException & { killed?: boolean };
              const reason = failure.code === "ENOENT"
                ? `\`${config.cli}\` isn't installed, or isn't on this app's PATH. Install it for the user running OpenMausBot or use Set CLI, then check again.`
                : failure.code === "EACCES" || failure.code === "EPERM"
                  ? `\`${config.cli}\` isn't executable. Check its file permissions, then check again.`
                  : failure.killed && failure.code == null
                    ? `\`${config.cli}\` version check timed out after 8 seconds. Check it in a terminal on the server, then try again.`
                    : `\`${config.cli}\` version check failed. Run it with --version on the server to diagnose the installation, then check again.`;
              // Do not echo arbitrary CLI output or its environment into Settings.
              resolve({ reason });
              return;
            }
            const version = versionFromProbe(stdout, stderr);
            resolve(!version ? { reason: `\`${config.cli}\` returned no version. Check the configured executable with --version, then try again.` } : support.cliVersion && !support.cliVersion.test(version) ? { reason: notThisCli(config.cli, support.displayName), other: true } : { version });
          });
        });
        if (!probe.version) return { state: "unavailable", reason: probe.reason, ...(probe.other ? { notEngineCli: true } : {}) };
        const authenticated = await support.isAuthenticated(env, config, instanceId, instanceEnvNames(input.environment, env)); return { state: "available", version: probe.version, authenticated, ...apiKeyAccount(env, support.credentialEnv, authenticated) };
      };

    /** Memory upkeep's one-shot: a fresh process and session, no MCP servers, an empty folder, and
     * every tool, file or permission request refused. */
      const generateMemoryText = async (prompt: string, options: TextGenerationOptions = {}): Promise<string> => {
        if (startupModelRefresh) await startupModelRefresh;
        const turnConfig: AcpConfig = { ...config, fullAuto: false };
        const env = childEnv(turnConfig);
        if (support.requireAuthenticationBeforeSpawn && !(await support.isAuthenticated(env, turnConfig, instanceId, instanceEnvNames(input.environment, env)))) {
          throw new Error(support.loginNote);
        }
        const cwd = mkdtempSync(join(await support.oneShotFolder?.() ?? tmpdir(), "omb-acp-memory-"));
        try {
          const turnModel = oneShotTurnModel(support, env, options, catalog.models);
          const turn = { threadId: `memory-text-${newId()}`, text: prompt, approvalMode: "ask", cwd, ...(turnModel ? { model: turnModel } : {}) } as SendTurnInput;
          const model = applyOneShotEnv(support, env, options, catalog.models, { fullAuto: false, cwd, threadId: turn.threadId, mcpServers: [], ...(turnModel ? { model: turnModel } : {}) });
          const launch: { command: string; args?: string[]; env?: Record<string, string | undefined>; ro?: readonly string[]; rw?: readonly string[] } = support.resolveCommand ? await support.resolveCommand(env, turnConfig, instanceId) : { command: turnConfig.cli };
          const spawnEnv = launch.env ?? env;
          return await runAcpOneShot({
            displayName: support.displayName,
            spawn: (...args) => { const child = spawnCli(...args); support.processStarted?.(child, instanceId); return child; }, kill: killCliTree, box: { allowEnv: instanceEnvNames(input.environment, spawnEnv), ro: launch.ro, rw: launch.rw },
            command: launch.command,
            argv: [...(launch.args ?? []), ...support.spawnArgs(turnConfig, turn)],
            env: spawnEnv,
            cwd,
            prompt,
            defaultModel: turnModel ?? catalog.models.default, model, ...(turnModel ? { configuredModel: turnModel } : {}),
            pickAuthMethod: (methods) => support.skipsAuthenticate?.(instanceId) ? null : support.pickAuthMethod(methods, spawnEnv),
            authRequired: turnModel && skipSubscriptionAuthForLocalInject(options.model ?? options.fallback?.model) ? false : !support.skipsAuthenticate?.(instanceId) && (support.authFailure === "fail-request" ? "if-requested" : support.authFailure === "fail"),
            loginNote: support.loginNote, signInRefused: support.skipsAuthenticate?.(instanceId) && support.signInRequest ? (error) => { const refused = support.signInRequest!.rpcError(error, instanceId); if (refused) support.signInRequest!.required(instanceId); return refused; } : undefined,
            clientCapabilitiesMeta: support.clientCapabilitiesMeta,
            ...(support.configureSession ? {
              configure: ({ request, sessionId, session }) => support.configureSession!({
                request,
                sessionId,
                instanceId,
                env: spawnEnv,
                config: turnConfig,
                turn,
                sessionModels: Array.isArray(session?.models?.availableModels) ? session.models.availableModels : [],
                currentModelId: session?.models?.currentModelId,
                configOptions: Array.isArray(session?.configOptions) ? session.configOptions : [],
                notice: () => undefined,
              }),
            } : {}),
            options,
          });
        } finally {
          // On Windows the engine can hold the folder a moment after exit.
          try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
        }
      };

      return {
        instanceId,
        driverKind: DRIVER_KIND,
        displayName: input.displayName,
        ...(support.backgroundText === false ? {} : { generateMemoryText }),
        enabled: input.enabled,
        get models() {
          return catalog.models;
        },
        get modelsUnconfirmed() {
          return catalog.unconfirmed;
        },
        get modelsUnreadable() {
          return catalog.unreadable;
        },
        refreshModels: support.resolveModels ? () => refreshModels(true) : undefined,
        ...(startupModelRefresh ? { startupModelRefresh } : {}),
        ...(support.deviceSignIn && deviceSignIn ? deviceAuthInstanceSurface(deviceSignIn, support.deviceSignIn) : {}), ...(support.browserSignIn && browserSignIn ? acpBrowserAuthInstanceSurface(browserSignIn, support.browserSignIn) : {}),
        snapshot,
        adapter: {
          provider: DRIVER_KIND,
          capabilities: acpCapabilities(support),
          sendTurn,
          interruptTurn: async (threadId, turnId) => { const owner = active.get(threadId); if (turnId === undefined || owner?.turnId === turnId) owner?.interrupt(); },
          ...(support.steer ? { steer: (threadId: string, text: string, images?: readonly TurnImageInput[]) =>
            deliverAcpImageSteer(support, sessions.get(threadId), text, images) } : {}),
          respondToRequest: async (threadId, requestId, decision) => {
            const turn = active.get(threadId);
            const finish = turn?.asks.get(requestId);
            if (!finish) return "unavailable";
            return finish(decision.behavior, "user", decision.message, decision.always === true);
          },
          hasSession: (threadId) => active.has(threadId),
          enginePid: (threadId) => (active.has(threadId) ? sessions.get(threadId)?.child.pid : undefined),
          stopAll: async () => {
            for (const { stop } of active.values()) stop();
            for (const threadId of Array.from(sessions.keys())) closeSession(threadId, "stopAll");
            for (const [threadId, children] of retiring) {
              for (const child of children) void retireChild(threadId, child);
            }
          },
          onEvent: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
        dispose: async () => {
          disposing = true;
          await deviceSignIn?.dispose(); await browserSignIn?.dispose();
          const disposingSessions = Array.from(sessions);
          for (const { stop } of active.values()) stop();
          for (const [threadId, session] of disposingSessions) {
            closeSession(threadId, "dispose");
            settle(threadId, session, true, "cancelled");
          }
          listeners.clear(); clocks.clear();
          // Engines lead sessions of their own, so nothing stops them once this server exits.
          await stopEngineTrees([...disposingSessions.map(([, session]) => session.child), ...[...retiring.values()].flatMap((children) => [...children]), ...leaving]);
        },
      };
    },
  };
}
