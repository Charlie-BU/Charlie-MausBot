import { textPrefix } from "../shared/text-prefix.ts";
import { FollowupReadError, followupStage } from "./followup-diagnostics.ts";
import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import { connectorAccessDecision } from "../shared/connector-scopes.ts";
import { allowsTool } from "../shared/tool-scope.ts";
import * as composio from "./composio.ts";
import type { AppConfig } from "./config.ts";
import { CALENDAR_LIST_TOOL, CALENDARS_TOOL, calendarsFromData, emailsFromData, GMAIL_FETCH_TOOL, GMAIL_MESSAGE_TOOL, GMAIL_THREAD_TOOL, gmailBodyFromData, messageGone, ShortenedAnswerError, ToolAnswerError, nextPageOf, toolData } from "./connected-reads.ts";
import { parseMcpResponse } from "./connector-tools-list.ts";
import { evaluateConnectorTools } from "./connector-verdict.ts";
import { projectApiKey } from "./composio-session.ts";
import { compareBranch, GITHUB_COMPARE_TOOL, type CommitBranch } from "./followup-github-branch.ts";
import { GITHUB_TOOLS, repoName } from "./share-github-repo.ts";
import type { BotRecord } from "./store.ts";

export type ObservationSource = "gmail" | "github" | "googlecalendar";
export type GitHubObservationMode = "actions" | "commits";
export interface FollowupObservation {
  branchName?: string;
  branchBase?: string;
  branchHead?: string;
  source: ObservationSource;
  account: string;
  object: string;
  requiredTools?: string[];
  principal?: string;
  id: string;
  at: number;
  text: string;
  url?: string;
}
export interface ObservationWindow {
  since: number;
  until: number;
  repositories: readonly string[];
  commitBranch?: CommitBranch;
  headSha?: string;
  branch?: string;
  workflow?: string;
  mail?: boolean;
  calendar?: boolean;
  accounts?: readonly string[];
  principal?: string;
  query?: string;
  object?: string;
  headersOnly?: boolean;
}
interface Dependencies {
  cfg: AppConfig;
  bot(id: string): Pick<BotRecord, "composio" | "connectorScopes" | "connectorTools" | "toolScope"> | null | undefined;
  access(botId: string, app: ObservationSource): { cfg?: AppConfig; as?: composio.BrokerAccess; server?: "composio" | "own_apps" } | null;
  relay?: typeof composio.relayMcp;
}
const RUNS = "GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY";
const JOBS = "GITHUB_LIST_JOBS_FOR_A_WORKFLOW_RUN_ATTEMPT";
const ARTIFACTS = "GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS";
const mandatoryTools = { gmail: [GMAIL_FETCH_TOOL], googlecalendar: [CALENDAR_LIST_TOOL, CALENDARS_TOOL], github: [RUNS, JOBS] };
function toolsFor(app: ObservationSource, mode?: GitHubObservationMode) {
  return app === "github" && mode === "commits" ? [GITHUB_TOOLS.branch, GITHUB_COMPARE_TOOL] : mandatoryTools[app];
}
type Args = Record<string, string | number | boolean>;
type Read = (slug: string, args: Args) => Promise<unknown>;
type Row = Record<string, unknown>;
const row = (v: unknown): Row => typeof v === "object" && v !== null && !Array.isArray(v) ? v as Row : {};
function rows(data: unknown, key: string): Row[] {
  const list = row(data)[key] ?? row(row(data).response_data)[key];
  if (!Array.isArray(list)) throw new Error("Incomplete connector response: " + key);
  return list.map(row);
}
async function pages(read: Read, slug: string, args: Args, consume: (data: unknown) => void, tokenKey: string) {
  const seen = new Set<string>();
  let token: string | undefined;
  do {
    const data = await read(slug, token ? { ...args, [tokenKey]: token } : args);
    consume(data);
    token = nextPageOf(data);
    if (token && (seen.has(token) || seen.size >= 100)) throw new Error("Incomplete connector pagination");
    if (token) seen.add(token);
  } while (token);
}
async function githubPages(read: Read, slug: string, args: Args, key: string) {
  const items: Row[] = [];
  const seen = new Set<unknown>();
  for (let page = 1; page <= 100; page++) {
    const data = await read(slug, { ...args, page, per_page: 25 });
    const batch = rows(data, key);
    for (const item of batch) {
      if (item.id !== undefined && seen.has(item.id)) throw new Error("Unstable GitHub pagination");
      seen.add(item.id);
      items.push(item);
    }
    const total = row(data).total_count ?? row(row(data).response_data).total_count;
    if (typeof total === "number" && items.length >= total) return items;
    if (batch.length < 25) {
      if (typeof total === "number") throw new Error("Incomplete GitHub pagination");
      return items;
    }
  }
  throw new Error("Incomplete GitHub pagination");
}

async function workflowDependencies(run: Row, target: Args, read: Read) {
  if (typeof run.path !== "string" || !/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(run.path) ||
      typeof run.head_sha !== "string" || !/^[a-f0-9]{40}$/i.test(run.head_sha)) return undefined;
  let data: Row;
  try {
    data = row(await read(GITHUB_TOOLS.content, { ...target, ref: run.head_sha, path: run.path }));
  } catch (error) {
    if (error instanceof ToolAnswerError && /\b(?:404|not found|no commit found)\b/i.test(error.message)) return undefined;
    throw error;
  }
  const file = row(data.response_data ?? data.details ?? data);
  if (file.encoding !== "base64" || typeof file.content !== "string" || file.content.length > 320_000) return undefined;
  let jobs: Row;
  try {
    jobs = row(row(parseYaml(Buffer.from(file.content, "base64").toString("utf8"), { maxAliasCount: 20 })).jobs);
  } catch {
    return undefined;
  }
  return Object.entries(jobs).flatMap(([name, value]) => {
    const needs = row(value).needs;
    return typeof needs === "string" || Array.isArray(needs) && needs.every(n => typeof n === "string")
      ? [{ job: name, needs }] : [];
  });
}

export async function readFollowupWindow(source: ObservationSource, account: string, window: ObservationWindow, read: Read, mayRead: (slug: string) => boolean = () => true): Promise<FollowupObservation[]> {
  const observations: FollowupObservation[] = [];
  function emit(object: string, revision: string, at: number, text: string, url?: string, branch?: Pick<FollowupObservation, "branchName" | "branchHead" | "branchBase">) {
    const id = createHash("sha256").update(JSON.stringify([source, account, object, revision])).digest("hex");
    observations.push({ source, account, object, id, at, text, ...branch, ...(url ? { url } : {}) });
  }
  if (source === "gmail") {
    const query = [window.object ? undefined : window.query?.trim(), "after:" + (Math.floor(window.since / 1000) - 1), "before:" + (Math.ceil(window.until / 1000) + 1)].filter(Boolean).join(" ");
    const matching = new Map<string, ReturnType<typeof emailsFromData>[number]>();
    const collect = (data: unknown) => {
      for (const mail of emailsFromData(data)) {
        if (window.object && mail.threadId !== window.object) continue;
        if (!mail.at) throw new Error("Gmail message is missing its received time");
        if (mail.at < window.since || mail.at > window.until) continue;
        matching.set(mail.id, mail);
      }
    };
    if (window.object && mayRead(GMAIL_THREAD_TOOL)) {
      collect(await read(GMAIL_THREAD_TOOL, { user_id: "me", thread_id: window.object }));
    } else {
      await pages(read, GMAIL_FETCH_TOOL, { user_id: "me", query, max_results: 15, include_payload: false, verbose: false }, collect, "page_token");
    }
    for (const mail of matching.values()) {
      let excerpt = mail.preview;
      if (!window.headersOnly && (window.object || window.query?.trim()) && mayRead(GMAIL_MESSAGE_TOOL)) {
        let data: unknown;
        try {
          data = await read(GMAIL_MESSAGE_TOOL, { user_id: "me", message_id: mail.id, format: "full" });
        } catch (error) {
          if (error instanceof ToolAnswerError && messageGone(error.message)) continue;
          if (!(error instanceof ShortenedAnswerError)) throw error;
        }
        // Some notifications are image-only. Their subject and preview still carry evidence.
        try { excerpt = textPrefix(gmailBodyFromData(data), 6000); } catch { /* use the provider preview */ }
      }
      emit(mail.threadId, mail.id, mail.at, [mail.from, mail.subject, excerpt].join("\n"), "https://mail.google.com/mail/#all/" + encodeURIComponent(mail.threadId));
    }
  } else if (source === "googlecalendar") {
    const calendars = new Set<string>();
    await pages(read, CALENDARS_TOOL, {}, data => {
      for (const calendar of calendarsFromData(data)) if (calendar.read) calendars.add(calendar.id);
    }, "page_token");
    for (const calendarId of calendars) {
      if (window.object && !window.object.startsWith(calendarId + "/")) continue;
      await pages(read, CALENDAR_LIST_TOOL, { calendarId, updatedMin: new Date(window.since).toISOString(), showDeleted: true, maxResults: 50, ...(!window.object && window.query ? { q: window.query } : {}) }, data => {
        for (const event of rows(data, "items")) {
          if (window.object && window.object !== calendarId + "/" + event.id) continue;
          const at = Date.parse(String(event.updated));
          if (!Number.isFinite(at) || !event.id) throw new Error("Calendar event lacks its revision");
          if (at < window.since || at > window.until) continue;
          const text = JSON.stringify({ calendarId, id: event.id, title: event.summary, status: event.status, start: event.start, end: event.end, location: event.location, description: textPrefix(String(event.description ?? ""), 1600) });
          emit(calendarId + "/" + event.id, String(event.etag ?? event.updated), at, text, typeof event.htmlLink === "string" && event.htmlLink.startsWith("https://calendar.google.com/") ? event.htmlLink : undefined);
        }
      }, "pageToken");
    }
  } else {
    if (window.headSha && !/^[a-f0-9]{7,40}$/i.test(window.headSha)) throw new Error("Invalid GitHub commit");
    for (const repository of new Set(window.repositories)) {
      const target = repoName(repository);
      if (!target || repository !== target.owner + "/" + target.repo) throw new Error("Invalid GitHub repository");
      if (window.commitBranch) {
        const result = await compareBranch(target, window.commitBranch, read, mayRead);
        const { object, branchName, branchHead, branchBase, text, url } = result;
        emit(object, [branchBase, branchHead].join("..."), window.until, text, url, { branchName, branchHead, ...(branchBase ? { branchBase } : {}) });
        continue;
      }
      // A queued job can change while the run's updated_at stays unchanged.
      const since = new Date(window.since - 7 * 86400_000).toISOString();
      const runs = await githubPages(read, RUNS, { ...target, ...(window.branch ? { branch: window.branch } : {}), ...(window.headSha?.length === 40 ? { head_sha: window.headSha } : { created: ">=" + since }) }, "workflow_runs");
      for (const run of runs) {
        if (window.object && window.object !== repository + "/actions/runs/" + run.id) continue;
        if (window.workflow && ![run.name, run.path, String(run.path).split("/").at(-1), String(run.workflow_id)].includes(window.workflow)) continue;
        if (window.headSha && !String(run.head_sha).toLowerCase().startsWith(window.headSha.toLowerCase())) continue;
        const updated = Date.parse(String(run.updated_at));
        if (!Number.isFinite(updated) || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)) throw new Error("Invalid GitHub workflow response");
        if (run.status === "completed" && updated < window.since || updated > window.until) continue;
        const runId = Number(run.id);
        const args = { ...target, run_id: runId };
        const artifacts = mayRead(ARTIFACTS) ? await githubPages(read, ARTIFACTS, args, "artifacts") : undefined;
        const dependencies = mayRead(GITHUB_TOOLS.content) ? await workflowDependencies(run, target, read) : undefined;
        const attempts = [];
        for (let attempt = Math.max(1, Number(run.run_attempt) - 1); attempt <= Number(run.run_attempt); attempt++) {
          const jobs = await githubPages(read, JOBS, { ...args, attempt_number: attempt }, "jobs");
          attempts.push({ attempt, jobs: jobs.map(job => {
            // Use the job's own creation time; an older attempt's start would overstate a rerun's wait.
            const age = window.until - Date.parse(String(job.created_at));
            const queuedMinutes = job.status === "queued" && !job.runner_name
              ? [720, 120, 30].find(minutes => age >= minutes * 60_000) : undefined;
            const steps = Array.isArray(job.steps) ? job.steps.map(row) : undefined;
            return { name: job.name, id: job.id, status: job.status, conclusion: job.conclusion, runner: job.runner_name,
              created: job.created_at, started: job.started_at, queuedAtLeastMinutes: queuedMinutes, stepCount: steps?.length,
              unfinishedSteps: steps?.filter(s => s.conclusion !== "success" && s.conclusion !== "skipped")
                .map(s => ({ name: s.name, status: s.status, conclusion: s.conclusion })) };
          }) });
        }
        const text = JSON.stringify({ repository, workflow: run.name, sha: run.head_sha, branch: run.head_branch, status: run.status, conclusion: run.conclusion, dependencies, artifacts: artifacts?.map(a => ({ name: a.name, expired: a.expired })), attempts });
        emit(repository + "/actions/runs/" + runId, text, updated, text, "https://github.com/" + repository + "/actions/runs/" + runId);
      }
    }
  }
  return observations.sort((a,b) => a.at - b.at || a.id.localeCompare(b.id));
}

export function createFollowupObservations(deps: Dependencies) {
  const relay = deps.relay ?? composio.relayMcp;
  function permits(botId: string, app: ObservationSource, account: string, slug: string) {
    const bot = deps.bot(botId);
    const access = deps.access(botId, app);
    return Boolean(access && bot && bot.composio !== false &&
      allowsTool(bot.toolScope, { kind: "mcp", server: access.server ?? "composio", name: slug }) &&
      connectorAccessDecision(bot.connectorScopes, [{ slug, account }], [app]).ok &&
      evaluateConnectorTools([slug], bot.connectorTools, [app]).allowed);
  }
  function principal(botId: string, app: ObservationSource): string | undefined {
    const access = deps.access(botId, app);
    if (!access) return undefined;
    const cfg = access.cfg ?? deps.cfg;
    const key = !access.as && projectApiKey(cfg);
    const broker = key ? undefined : access.as ?? composio.brokerAccess();
    if (!broker && !key) return undefined;
    const identity = key ? ["project", key, cfg.composio?.userId] : ["broker", broker?.url, broker?.token];
    return createHash("sha256").update(JSON.stringify([access.server ?? "composio", ...identity])).digest("hex");
  }
  function permitsAll(botId: string, app: ObservationSource, account: string, requiredTools: readonly string[] = [], expected?: string, githubMode?: GitHubObservationMode): boolean {
    const identity = principal(botId, app);
    return !!identity && (!expected || identity === expected) && [...toolsFor(app, githubMode), ...requiredTools]
      .every(slug => slug.startsWith(app.toUpperCase() + "_") && permits(botId, app, account, slug));
  }
  async function accounts(botId: string, app: ObservationSource, requiredTools: readonly string[] = [], expected?: string, githubMode?: GitHubObservationMode): Promise<string[]> {
    const access = deps.access(botId, app);
    if (!access || !deps.bot(botId) || deps.bot(botId)?.composio === false) return [];
    const identity = principal(botId, app);
    if (!identity || expected && identity !== expected) return [];
    const active = await followupStage("accounts", () => composio.activeAccountsForRead(access.cfg ?? deps.cfg, access.as, app));
    return active.filter(account => permitsAll(botId, app, account, requiredTools, identity, githubMode));
  }
  async function poll(botId: string, window: ObservationWindow, signal = AbortSignal.timeout(120_000)) {
    if (!Number.isFinite(window.since) || !Number.isFinite(window.until) || window.until < window.since) throw new Error("Invalid observation window");
    const sources: ObservationSource[] = [];
    if (window.mail) sources.push("gmail");
    if (window.calendar) sources.push("googlecalendar");
    if (window.repositories.length) sources.push("github");
    const found: FollowupObservation[] = [];
    for (const app of sources) {
      const access = deps.access(botId, app);
      if (!access) throw new Error("Observation source unavailable");
      const cfg = access.cfg ?? deps.cfg;
      const identity = window.principal ?? principal(botId, app);
      if (!identity) throw new Error("Observation identity unavailable");
      const githubMode = window.commitBranch ? "commits" : "actions";
      const firstTool = toolsFor(app, githubMode)[0]!;
      const active = await accounts(botId, app, [], identity, githubMode);
      for (const account of window.accounts ?? active) {
        if (!active.includes(account)) throw new FollowupReadError("accounts", "Observation account unavailable");
        function check(slug: string) {
          signal.throwIfAborted();
          const latest = deps.access(botId, app);
          if (!latest || !permitsAll(botId, app, account, [slug], identity, githubMode)) {
            throw new FollowupReadError("accounts", "Observation grant changed");
          }
        }
        const toolsUsed = new Set<string>();
        const initialize = await followupStage("initialize", () => relay(cfg, { jsonrpc: "2.0", id: "followup-init", method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "mausbot-followups", version: "1" } } }, undefined, () => check(firstTool), signal, access.as));
        if (initialize.status !== 200) throw new FollowupReadError("initialize", "Could not initialize observation source", initialize.status);
        const session = initialize.transportSessionId;
        await followupStage("initialize", () => relay(cfg, { jsonrpc: "2.0", method: "notifications/initialized" }, session, () => check(firstTool), signal, access.as));
        const read: Read = async (slug, args) => {
          check(slug);
          toolsUsed.add(slug);
          const id = "followup-read";
          const reply = await followupStage("transport", () => relay(cfg, { jsonrpc: "2.0", id, method: "tools/call", params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: slug, arguments: args, account }] } } }, session, () => check(slug), signal, access.as));
          check(slug);
          if (reply.status !== 200) throw new FollowupReadError("read", "Observation read failed for " + slug, reply.status);
          const frame = await followupStage("rpc", async () => {
            const frame = parseMcpResponse(new TextDecoder().decode(reply.bytes), id);
            if (!frame || frame.error) throw new Error("Missing or rejected JSON-RPC response");
            return frame;
          });
          try {
            return toolData(slug, frame);
          } catch (error) {
            if (error instanceof ToolAnswerError || error instanceof ShortenedAnswerError) throw error;
            throw new FollowupReadError("tool-answer", "Unexpected connector tool answer");
          }
        };
        const observations = await followupStage("read", async () => {
          try {
            return await readFollowupWindow(app, account, window, read, slug => permits(botId, app, account, slug));
          } catch (error) {
            if (error instanceof ToolAnswerError || error instanceof ShortenedAnswerError) {
              throw new FollowupReadError("tool-answer", "Connector refused or shortened the read", error instanceof ToolAnswerError ? error.status : undefined);
            }
            throw error;
          }
        });
        if (!(await accounts(botId, app, [...toolsUsed], identity, githubMode)).includes(account)) throw new FollowupReadError("accounts", "Observation account disconnected");
        for (const slug of toolsUsed) check(slug);
        found.push(...observations.map(observation => ({ ...observation, principal: identity, requiredTools: [...toolsUsed].sort() })));
      }
    }
    return found;
  }
  return { accounts, permitsAll, principal, poll };
}
