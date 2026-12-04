import type { ProactiveV2 } from "../host/proactive-v2.ts";
import type { ProactiveMatter } from "../../shared/proactive-v2.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

interface FollowupRoutes {
  engine: Pick<ProactiveV2, "list" | "listSummaries" | "get" | "setStatus">;
  botExists(botId: string): boolean;
  canReadThread(auth: RequestAuth, botId: string, threadId: string): boolean;
  canManage(auth: RequestAuth, botId: string): boolean;
}

export function createBotFollowupRoutes(deps: FollowupRoutes): RouteHandler {
  return async ({ auth, req, res, method, path, url, json, readBody }) => {
    const match = /^\/api\/bots\/([\w-]+)\/followups(?:\/([\w-]+))?$/.exec(path);
    if (!match) return PASS;
    const [, botId, id] = match;
    if (!deps.botExists(botId)) return json(res, 404, { error: "Bot not found" });
    const visible = (item: Pick<ProactiveMatter, "botId" | "threadId">) => item.botId === botId && deps.canReadThread(auth, botId, item.threadId);
    if (method === "GET" && !id) {
      if (url.searchParams.get("view") === "summary") {
        const matters = deps.engine.listSummaries(botId).filter(visible);
        const open = url.searchParams.get("detail");
        const detail = open && matters.some(row => row.id === open) ? deps.engine.get(botId, open) : null;
        return json(res, 200, { matters, detail, canManage: deps.canManage(auth, botId) });
      }
      return json(res, 200, { matters: deps.engine.list(botId).filter(visible), canManage: deps.canManage(auth, botId) });
    }
    if (method !== "PATCH" || !id) return PASS;
    const body = await readBody(req) as { status?: unknown; version?: unknown } | null;
    const item = deps.engine.get(botId, id);
    if (!item || !visible(item)) return json(res, 404, { error: "Follow-up not found" });
    if (!deps.canManage(auth, botId)) return json(res, 403, { error: "You cannot change this follow-up." });
    const status = body?.status;
    if ((status !== "stopped" && status !== "completed") || !Number.isSafeInteger(body?.version)) {
      return json(res, 400, { error: "A valid status and version are required." });
    }
    if (body?.version !== item.version) return json(res, 409, { error: "This follow-up has changed. Refresh and try again." });
    return json(res, 200, { matter: deps.engine.setStatus(botId, id, status, undefined, item.version) });
  };
}
