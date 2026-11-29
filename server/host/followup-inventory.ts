import * as composio from "../composio.ts";
import type { AppConfig } from "../config.ts";
import type { Store } from "../store.ts";
import { connectorAccessDecision, isReadOnlyAction } from "../../shared/connector-scopes.ts";
import { evaluateConnectorTools } from "../connector-verdict.ts";
import { GMAIL_MESSAGE_TOOL, GMAIL_THREAD_TOOL, GMAIL_PROFILE_TOOL } from "../connected-reads.ts";
import { objectReader } from "./connected-followups.ts";
import type { FollowupSource } from "./bot-followups.ts";
import type { createProactive } from "./proactive.ts";

interface InventoryDeps {
  cfg: AppConfig;
  store: Pick<Store, "bot">;
  followupDestination(botId: string): string | undefined;
  email(botId: string, threadId: string): FollowupInventoryRow[];
  mcp(botId: string, eligible: () => boolean): Promise<FollowupInventoryRow[]>;
  customMcp(botId: string): boolean;
  phonePaired(): boolean;
  appRefused(app: string): boolean;
  pinnedReads: ReturnType<typeof createProactive>["pinnedReads"];
}

export interface FollowupInventoryRow {
  incomplete?: boolean;
  app: string; account: string; discovery: boolean; recheck: boolean; gaps: string[]; required: string[]; source: FollowupSource;
}
export async function connectedFollowupInventory(deps: InventoryDeps, botId: string): Promise<{ complete: boolean; entries: FollowupInventoryRow[] }> {
  const { cfg, store, followupDestination } = deps;
  const threadId = followupDestination(botId);
  if (!threadId) return { entries: [], complete: true };
  const native = deps.email(botId, threadId);
  native.push(...await deps.mcp(botId, () => Boolean(followupDestination(botId)) && deps.customMcp(botId)));
  if (deps.phonePaired()) native.push({ app: "phone", account: "", discovery: false, recheck: false, required: [],
    gaps: ["Messages and WhatsApp expose send only", "Calendar and other device reads require an active owner turn"],
    source: { id: "phone", allowed: () => false, open: async () => { throw new Error("Phone background reads unavailable"); } } });
  const nativeComplete = native.every(row => !row.incomplete);
  if (!composio.configured(cfg)) return { entries: native, complete: nativeComplete };
  const { services, complete } = await composio.connectedServicesInventory(cfg)
    .catch(() => ({ services: {} as Awaited<ReturnType<typeof composio.connectedServices>>, complete: false }));
  let catalogAvailable = true;
  const catalog = await composio.listConnectorTools(cfg).catch(() => {
    catalogAvailable = false;
    return {} as Awaited<ReturnType<typeof composio.listConnectorTools>>;
  });
  const connectedApps = Object.entries(services).filter(([, service]) => service.connected).flatMap(([app, service]) => {
    const active = service.accounts.filter(a => /^active$/i.test(a.status));
    return (service.accounts.length ? active.map(a => a.id) : [""]).map(accountId => {
      const bot = () => store.bot(botId);
      const scopes = bot()?.connectorScopes, toolGrant = bot()?.connectorTools, appSwitch = bot()?.composio;
      const current = () => scopes === bot()?.connectorScopes && toolGrant === bot()?.connectorTools && appSwitch === bot()?.composio && !deps.appRefused(app) && Boolean(followupDestination(botId));
      const permits = (slug: string) => {
        const b = bot();
        return Boolean(current() && b && b.composio !== false && !deps.appRefused(app) && isReadOnlyAction(slug, app) &&
          connectorAccessDecision(b.connectorScopes, [{ slug, account: accountId }], [app]).ok &&
          evaluateConnectorTools([slug], b.connectorTools, [app]).allowed);
      };
      const connected = async () => {
        const inventory = await composio.connectedServicesInventory(cfg);
        if (!inventory.complete) throw new Error("Connection inventory unavailable");
        const latest = inventory.services[app];
        return current() && latest?.connected === true && (accountId ? latest.accounts.some(a => a.id === accountId && /^active$/i.test(a.status)) : latest.accounts.length === 0);
      };
      const session = deps.pinnedReads(botId, accountId, tool => permits(tool) && current());
      const reader = objectReader(app, catalog[app] ?? [], permits, async (tool, args) => {
        if (!permits(tool) || !await connected() || !permits(tool)) throw new Error("Read access changed");
        return session.readObject(tool, args);
      }, app === "github" && catalogAvailable && !catalog.github?.length);
      const gmail = app === "gmail";
      const gmailRead = gmail && permits("GMAIL_FETCH_EMAILS");
      const gmailCheck = gmail && permits(GMAIL_THREAD_TOOL) && permits(GMAIL_MESSAGE_TOOL);
      const enabled = complete && Boolean(accountId && (gmail ? gmailRead || gmailCheck : reader.read || reader.recheck));
      const source: FollowupSource = {
        id: app, account: accountId, allowed: id => id === botId && enabled && current(),
        resolveBranch: reader.resolveBranch,
        reference(text) {
          if (!reader.recheck) return;
          if (app === "github" && permits("GITHUB_GET_A_PULL_REQUEST")) {
            const match = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d*)\b/.exec(text);
            if (match) return match[1] + "#" + match[2];
          }
          if (app === "railway") {
            const match = /https:\/\/railway\.(?:com|app)\/project\/[\w-]+\/service\/[\w-]+\?[^\s]*?\bid=([\w-]+)/.exec(text);
            return match?.[1];
          }
        },
        async open() {
          if (!await connected()) throw new Error("Connection unavailable");
          if (!gmail) return { account: accountId, current, connected,
            read: reader.read ?? (async () => ({ records: [] })), recheck: reader.recheck };
          const account = permits(GMAIL_PROFILE_TOOL) ? await session.address() : "";
          const observation = (email: Awaited<ReturnType<typeof session.emails>>["emails"][number]) => ({
            id: email.id, object: email.threadId, at: email.at,
            text: [email.from, email.subject, email.preview].join("\n"),
            url: "https://mail.google.com/mail/?authuser=" + encodeURIComponent(account) + "#all/" + encodeURIComponent(email.threadId),
          });
          return {
            account: accountId, legacyAccount: account && active.length === 1 ? account : undefined, current, connected,
            ...(gmailCheck ? {
              async recheck(threadId: string, after: { at: number; event: string; seen?: string[] }) {
                const messages = await session.thread(threadId);
                if (!current()) return [];
                const unread = messages.filter(message => message.at > after.at || (message.at === after.at && !(after.seen ?? [after.event]).includes(message.id)))
                  .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
                const records = [];
                for (const message of unread) {
                  if (!current()) break;
                  const email = await session.message(message.id);
                  if (email?.threadId === threadId) records.push(observation(email));
                }
                return records;
              },
            } : {}),
            async read(since, window) {
              if (!gmailRead) return { records: [] };
              const { emails, more, next } = await session.emails(since, 120, window);
              return { more, next, records: emails.map(observation) };
            },
          };
        },
      };
      const advertised = catalog[app] ?? [];
      const readTools = advertised.filter(t => isReadOnlyAction(t.name, app));
      const readable = readTools.filter(t => permits(t.name));
      const gaps = [];
      if (!complete) gaps.push("Connection inventory incomplete");
      if (!accountId) gaps.push("No stable connected account ID");
      if (!gmail && advertised.length && !readTools.length) gaps.push("Only write tools advertised: " + advertised.map(t => t.name).join(", "));
      if (!gmail && readTools.length && !readable.length) gaps.push("Bot has no read grant for this app/account");
      if (!gmail && !reader.read) gaps.push(readable.length ? "Missing compatible collection reader" : "No permitted collection read tool advertised");
      if (!gmail && !reader.recheck) gaps.push("Missing permitted object read by stable ID");
      if (gmail && !gmailRead) gaps.push("Missing GMAIL_FETCH_EMAILS grant");
      if (gmail && !gmailCheck) gaps.push("Missing Gmail thread or message read grant");
      return { app, account: accountId, gaps, discovery: complete && Boolean(accountId && (gmail ? gmailRead : reader.read)),
        recheck: complete && Boolean(accountId && (gmail ? gmailCheck : reader.recheck)),
        required: gmail ? ["GMAIL_FETCH_EMAILS", GMAIL_THREAD_TOOL, GMAIL_MESSAGE_TOOL] : reader.needs,
        source };
    });
  });
  return { entries: [...native, ...connectedApps], complete: nativeComplete && complete && catalogAvailable };
}
