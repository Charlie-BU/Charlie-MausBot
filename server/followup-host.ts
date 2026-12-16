import { textPrefix } from "../shared/text-prefix.ts";
import { createProactiveV2 } from "./host/proactive-v2.ts";
import { createFollowupDiscovery, type DiscoverySource } from "./followup-discovery.ts";
import { createFollowupReview } from "./followup-review.ts";
import { checkFollowupRerun, githubRerun } from "./followup-github-action.ts";
import type { ProactiveWatch } from "../shared/proactive-v2.ts";
export { FOLLOWUP_PATH } from "./drivers/agents-followup-tool.ts";
import { chatFollowup, followupPrompt } from "./followup-chat.ts";
import { createFollowupObservations, type ObservationSource } from "./followup-observations.ts";
import { buildNotification } from "./notify.ts";
import { commandReceipt } from "./commands.ts";
import type { BotRecord, Store } from "./store.ts";
import { allowsTool } from "../shared/tool-scope.ts";
import type { ConnectorCall } from "../shared/outbound.ts";

interface Dependencies {
  dataDir: string;
  store: Store;
  cfg: Parameters<typeof createFollowupObservations>[0]["cfg"];
  privateDestination(botId: string, threadId: string): boolean;
  access(threadId: string, app: ObservationSource): ReturnType<Parameters<typeof createFollowupObservations>[0]["access"]>;
  busy(botId: string, threadId: string): boolean;
  held(botId: string): boolean;
  frozen(): boolean;
  maintenance(): boolean;
  connected(): boolean;
  appRefusal(source: ObservationSource): boolean;
  updated(bot: BotRecord, threadId: string): void;
  notify(notification: ReturnType<typeof buildNotification>): void;
  generate(botId: string, prompt: string, signal: AbortSignal): Promise<string | undefined>;
}

export function createFollowupHost(deps: Dependencies) {
  const { store } = deps;
  function privateFollowupThread(botId: string, threadId: string): boolean {
    const bot = store.bot(botId);
    return !!bot && !bot.home && !bot.movedTo && followupMatters.owns(botId) && !store.groupByThread(threadId) && deps.privateDestination(botId, threadId);
  }
  function privateFollowupChat(botId: string, threadId: string): boolean {
    return privateFollowupThread(botId, threadId) && allowsTool(store.bot(botId)?.toolScope, { kind: "mcp", server: "agents", name: "follow_up" });
  }
  function followupReader(botId: string, threadId: string) {
    return createFollowupObservations({
      cfg: deps.cfg, bot: id => store.bot(id), access: (id, app) =>
        id === botId && privateFollowupChat(id, threadId) && !deps.frozen() && !deps.appRefusal(app) ? deps.access(threadId, app) : null
    });
  }
  const followupBots = () => store.bots.map(bot => bot.id);
  const followupMatters = createProactiveV2({
    dataDir: deps.dataDir, botIds: followupBots, active: id => !store.bot(id)?.home && !store.bot(id)?.movedTo && !deps.frozen(),
    deliveredAt: key => commandReceipt("proactive.deliver", key)?.at,
    validDestination: (botId, matter) => privateFollowupChat(botId, matter.threadId),
    authorize: async (botId, matter, wake) => {
      const reader = followupReader(botId, matter.threadId);
      for (const w of wake.requires ?? []) {
        if (!w.account || !(await reader.accounts(botId, followupAccount(w.source), w.requiredTools, w.principal, w.githubMode)).includes(w.account)) return false;
      }
      return true;
    },
    canDeliver: (botId, matter, wake) => {
      const reader = followupReader(botId, matter.threadId);
      return (wake.requires ?? []).every(w => !!w.account && reader.permitsAll(botId, followupAccount(w.source), w.account, w.requiredTools, w.principal, w.githubMode));
    },
    changed: () => followupReviews.poke(),
    deliver: (botId, matter, wake, key) => deliver(botId, matter.threadId, wake.text, key),
  });
  function deliver(botId: string, threadId: string, text: string, key: string) {
    const bot = store.bot(botId);
    if (!bot || !privateFollowupChat(botId, threadId) || deps.frozen() || deps.maintenance() ||
      deps.held(botId) || deps.busy(botId, threadId)) return false;
    const kind = "proactive.deliver";
    if (commandReceipt(kind, key)) return true;
    store.appendMessage(threadId, { role: "bot", kind: "text", text, proactive: true }, { kind, key });
    deps.updated(bot, threadId);
    store.patchTask(botId, threadId, { unread: true });
    deps.notify(buildNotification("followup", bot, threadId, text, { avatarUrl: bot.avatarUrl }));
    return true;
  }
  function outcome({ botId, threadId }: { botId: string; threadId: string }, key: string, success: boolean) {
    if (!privateFollowupChat(botId, threadId) || deps.frozen() || deps.maintenance() || deps.held(botId)) return;
    try {
      followupMatters.checkOutcome(botId, threadId, key, success, receipt =>
        deliver(botId, threadId, "部分主动跟进已连续检查失败，提醒可能延迟。我会自动重试，请先手动核对重要更新。", receipt));
    } catch {
      console.warn("[followups] health check unavailable");
    }
  }
  const followupAccount = (source: string) => source === "calendar" ? "googlecalendar" as const : source === "github" ? "github" as const : "gmail" as const;
  const readFollowupSource = (m: { botId: string; threadId: string }, w: ProactiveWatch, since: number, until: number, signal: AbortSignal, headersOnly = false) => followupReader(m.botId, m.threadId).poll(m.botId, {
    since, until, headersOnly, object: w.object, repositories: w.source === "github" && w.repository ? [w.repository] : [], headSha: w.ref && /^[a-f\d]{7,40}$/i.test(w.ref) ? w.ref : undefined,
    commitBranch: w.githubMode === "commits" ? { branch: w.ref, baseline: w.baselineSha } : undefined,
    branch: w.ref && !/^[a-f\d]{7,40}$/i.test(w.ref) ? w.ref : undefined, workflow: w.workflow,
    accounts: w.account ? [w.account] : [], principal: w.principal, mail: w.source === "gmail" || w.source === "parcel", calendar: w.source === "calendar", query: w.query,
  }, signal);
  const generateFollowup = deps.generate;
  const followupDiscovery = createFollowupDiscovery({
    targets() {
      if (deps.maintenance() || deps.frozen() || !deps.connected()) return [];
      return store.bots.flatMap(bot => {
        if (bot.composio === false || deps.held(bot.id) || !privateFollowupChat(bot.id, bot.threadId)) return [];
        const personalAssistant = !!bot.defaultBot;
        const role = textPrefix([bot.title, bot.description, bot.soul].filter(Boolean).join("\n"), 4000);
        const preferences = followupMatters.preferences(bot.id, bot.threadId);
        if (!personalAssistant && !role.trim() && !preferences.trim()) return [];
        const sources = (["gmail", "calendar", "github"] as DiscoverySource[]).filter(source => {
          const app = followupAccount(source);
          return !deps.appRefusal(app) && (!!bot.connectorScopes?.apps[app] || !!bot.connectorTools?.[app]);
        });
        return sources.length ? [{
          botId: bot.id, threadId: bot.threadId, personalAssistant, role, sources,
          preferences
        }] : [];
      });
    },
    accounts: (t, w) => followupReader(t.botId, t.threadId).accounts(t.botId, followupAccount(w.source), w.requiredTools, w.principal, w.githubMode),
    principal: (t, s) => followupReader(t.botId, t.threadId).principal(t.botId, followupAccount(s)),
    list: t => followupMatters.list(t.botId, { threadId: t.threadId }), read: (t, w, since, until, signal) => readFollowupSource(t, w, since, until, signal, true), generate: generateFollowup, outcome,
    apply: followupMatters.apply, cursor: followupMatters.discoveryCursor, setCursor: followupMatters.setDiscoveryCursor,
    linked: (bot, source, account) => followupReviews.sourceChanged(bot, followupAccount(source), account),
  });
  const followupReviews = createFollowupReview({
    bots: followupBots, list: id => followupMatters.list(id, { watchedOnly: true }),
    hasWork: () => !deps.maintenance() && !deps.frozen() && followupBots().some(id =>
      !deps.held(id) && followupMatters.hasWatches(id, tid => privateFollowupChat(id, tid))), get: followupMatters.get, apply: followupMatters.apply,
    recordCheck: followupMatters.recordCheck, cursor: followupMatters.cursor, setCursor: followupMatters.setCursor, preferences: followupMatters.preferences,
    eligible: matter => privateFollowupChat(matter.botId, matter.threadId) && !deps.held(matter.botId) && !deps.frozen() && !deps.maintenance(),
    accounts: (m, w) => followupReader(m.botId, m.threadId).accounts(m.botId, followupAccount(w.source), w.requiredTools, w.principal, w.githubMode),
    read: readFollowupSource, generate: generateFollowup, outcome,
    discovery: followupDiscovery,

  });
  const discoveryConfig = new Map<string, string>();
  store.onChange(change => {
    if (change.type === "bot") {
      const bot = store.bot(change.botId);
      if (bot) {
        const config = JSON.stringify([bot.title, bot.description, bot.soul, bot.composio, bot.connectorScopes, bot.connectorTools, bot.toolScope]);
        if (discoveryConfig.get(bot.id) !== config) {
          discoveryConfig.set(bot.id, config);
          followupReviews.poke(true);
        }
      }
    }
    if (change.type === "bot.deleted") discoveryConfig.delete(change.botId);
    if (change.type === "bot.deleted") followupMatters.deleteBot(change.botId);
    if (change.type === "thread.deleted") for (const id of followupBots()) followupMatters.deleteThread(id, change.threadId);
  });

  async function chat(eligible: () => boolean, botId: string, threadId: string, messageId: string, body: unknown) {
    const result = await chatFollowup({
      eligible, preferences: followupMatters.preferences, setPreferences: followupMatters.setPreferences, list: id => followupMatters.list(id, { threadId }), apply: followupMatters.apply,
      principal: (id, tid, source) => followupReader(id, tid).principal(id, followupAccount(source)),
      accounts: (id, tid, source, mode) => followupReader(id, tid).accounts(id, followupAccount(source), [], undefined, mode),
      resolveBranch: async (id, tid, watch) => {
        const at = Date.now();
        const [row] = await readFollowupSource({ botId: id, threadId: tid }, watch, at, at, AbortSignal.timeout(40_000));
        if (!row?.branchHead || !row.branchName) throw Error("GitHub branch HEAD unavailable");
        return { branch: row.branchName, head: row.branchHead };
      }
    }, botId, threadId, messageId, body);
    if (body && typeof body === "object" && "action" in body && body.action !== "list") followupReviews.poke(true);
    return result;
  }

  async function verifyGithubAction(connectorCalls: ConnectorCall[], botId: string, threadId: string, fromPerson: boolean, active: () => void) {
    for (const call of connectorCalls.filter(githubRerun)) {

      const matters = followupMatters.list(botId, { threadId });
      let verified = false;
      const failure = await checkFollowupRerun(call, matters, (watch, sha) => {
        if (!fromPerson) throw Error("A person must confirm this follow-up action in its private chat.");
        verified = true;
        return followupReader(botId, threadId).poll(botId, {
          since: Date.now() - 7 * 86400_000, until: Date.now(), repositories: [watch.repository!], headSha: sha,
          workflow: watch.workflow, accounts: [watch.account!], principal: watch.principal,
        }, AbortSignal.timeout(40_000));
      });
      if (verified && matters.some(m => followupMatters.get(botId, m.id)?.version !== m.version)) throw Error("The follow-up changed during verification. Review its latest state.");
      if (failure) throw Error(failure);
      active();
    }
  }
  function prompt(botId: string, threadId: string) {
    return followupPrompt(followupMatters.list(botId, { threadId, activeOnly: true }), followupMatters.preferences(botId, threadId));
  }
  return { followupMatters, followupReviews, privateFollowupThread, privateFollowupChat, chat, prompt, verifyGithubAction };
}
