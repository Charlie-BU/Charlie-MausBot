import { z } from "zod";
import type { ProactiveV2 } from "../host/proactive-v2.ts";
import type { CloudOwner } from "../cloud-owner-lines.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import type { RouteContext } from "./table.ts";

const botId = z.string().regex(/^[\w-]{1,128}$/u);
const item = z.object({ kind: z.enum(["matter", "preference"]), id: z.string().min(1).max(512) });
const incoming = z.object({ bot: botId, key: item, snapshot: z.unknown() });
interface MoveFollowupsDeps {
  engine?: ProactiveV2;
  bot(id: string): BotRecord | undefined | null;
  owner(auth: RequestAuth): CloudOwner | null;
  scope?: ReadonlySet<string>;
}
export async function moveFollowupsRoute(deps: MoveFollowupsDeps, ctx: RouteContext): Promise<boolean> {
  const { req, res, path, method, url, auth, json, readBody } = ctx;
  if (path !== "/api/cloud-send/followups" && path !== "/api/cloud-send/followups/owner") return false;
  res.setHeader("cache-control", "no-store");
  const answer = (status: number, body: unknown) => { json(res, status, body); return true; };
  const engine = deps.engine;
  if (!engine) return answer(404, { error: "Follow-up transfer unavailable" });
  const desktop = auth.kind === "loopback" && !auth.trust && !auth.companionDevice;
  if (!desktop && !deps.owner(auth)) return answer(403, { error: "Only the owner can move private follow-ups" });
  if (path.endsWith("/owner")) {
    if (method !== "POST") return answer(405, { error: "Method not allowed" });
    const data = z.object({ bot: botId, owner: z.boolean() }).safeParse(await readBody(req, 4096));
    if (!data.success) return answer(400, { error: "Invalid follow-up ownership change" });
    if (!deps.bot(data.data.bot) || (deps.scope && !deps.scope.has(data.data.bot))) return answer(404, { error: "Bot not found" });
    engine.setOwner(data.data.bot, data.data.owner);
    return answer(200, { owner: data.data.owner });
  }
  if (method === "GET") {
    const bot = url.searchParams.get("bot") ?? "";
    if (!botId.safeParse(bot).success || !deps.bot(bot) || (deps.scope && !deps.scope.has(bot))) return answer(404, { error: "Bot not found" });
    if (!url.searchParams.has("kind")) return answer(200, { keys: engine.transferKeys(bot), owner: engine.owns(bot) });
    const key = item.safeParse(Object.fromEntries(url.searchParams));
    if (!key.success) return answer(400, { error: "Invalid follow-up transfer key" });
    const snapshot = engine.exportTransfer(bot, key.data);
    return snapshot ? answer(200, { snapshot }) : answer(404, { error: "Follow-up not found" });
  }
  if (method !== "POST") return answer(405, { error: "Method not allowed" });
  if (!deps.owner(auth)) return answer(403, { error: "Only the destination owner can import follow-ups" });
  const body = incoming.safeParse(await readBody(req, 16 * 1024 * 1024));
  if (!body.success) return answer(400, { error: "Invalid follow-up transfer" });
  const bot = deps.bot(body.data.bot);
  if (!bot || (deps.scope && !deps.scope.has(bot.id))) return answer(409, { error: "Follow-up bot has not arrived" });
  try {
    const { key, snapshot } = body.data;
    const identity = key.kind === "matter"
      ? z.object({ kind: z.literal("matter"), matter: z.object({ id: z.literal(key.id) }) })
      : z.object({ kind: z.literal("preference"), threadId: z.literal(key.id) });
    if (!identity.safeParse(snapshot).success) return answer(400, { error: "Follow-up transfer key does not match" });
    const accepted = engine.importTransfer(bot.id, snapshot, threadId => threadId === bot.threadId || Boolean(bot.tasks?.some(task => task.threadId === threadId)));
    return answer(200, { accepted });
  } catch (error) { return answer(400, { error: error instanceof Error ? error.message : "Invalid follow-up transfer" }); }
}
