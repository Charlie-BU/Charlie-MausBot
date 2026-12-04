import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createProactiveV2 } from "../host/proactive-v2.ts";
import { requiredScope, serviceAllowed } from "../request-auth.ts";
import { createBotFollowupRoutes } from "./bot-followups-v2.ts";

it("limits trace and edits to the visible original thread and bot, and rejects stale edits", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "followup-routes-"));
  const bots = ["atlas", "juniper"];
  const engine = createProactiveV2({ dataDir, botIds: () => bots, deliver: () => false });
  try {
    const make = (bot: string, thread: string) => engine.apply(bot, thread, { title: thread, eventId: "1", reason: "User asked", evidence: [{ source: "chat", id: "source", text: thread }] });
    const shown = make("atlas", "mine"), hidden = make("atlas", "theirs"), other = make("juniper", "mine");
    let edit = false;
    const route = createBotFollowupRoutes({ engine, botExists: id => bots.includes(id), canReadThread: (_auth, _id, thread) => thread === "mine", canManage: () => edit });
    const request = async (path: string, method = "GET", body?: unknown) => {
      let result: { code: number; data: any } | undefined;
      const url = new URL(path, "http://localhost");
      const req = new IncomingMessage(new Socket());
      await route({ req, res: new ServerResponse(req), path: url.pathname, url, method, auth: { kind: "loopback", scopes: ["admin"] }, readBody: async () => body,
        json: (_res: unknown, code: number, data: unknown) => { result = { code, data }; },
      });
      return result!;
    };
    const base = "/api/bots/atlas/followups";
    expect(requiredScope("GET", base)).toBe("client");
    expect(serviceAllowed("GET", base)).toBe(false);
    expect((await request(base)).data).toMatchObject({ matters: [{ id: shown.id }], canManage: false });
    const brief = await request(base + "?view=summary&detail=" + hidden.id);
    expect(brief.data.detail).toBeNull();
    expect(brief.data.matters[0]).not.toHaveProperty("evidence");
    const opened = await request(base + "?view=summary&detail=" + shown.id);
    expect(opened.data.detail.evidence).toHaveLength(1);
    const patch = (id: string, version: number) => request(base + "/" + id, "PATCH", { status: "stopped", version });
    const remove = (id: string, version: number) => request(base + "/" + id, "DELETE", { version });
    expect(requiredScope("DELETE", base + "/" + shown.id)).toBe("client");
    expect(serviceAllowed("DELETE", base + "/" + shown.id)).toBe(false);
    expect((await remove(shown.id, shown.version)).code).toBe(403);
    expect((await patch(shown.id, shown.version)).code).toBe(403);
    edit = true;
    expect((await patch(hidden.id, hidden.version)).code).toBe(404);
    expect((await patch(other.id, other.version)).code).toBe(404);
    expect((await patch(shown.id, shown.version)).data.matter.status).toBe("stopped");
    expect((await patch(shown.id, shown.version)).code).toBe(409);
    expect((await request(base)).data.matters[0].trace.at(-1).kind).toBe("stopped");
    expect((await remove(hidden.id, hidden.version)).code).toBe(404);
    expect((await remove(other.id, other.version)).code).toBe(404);
    expect((await remove(shown.id, shown.version)).code).toBe(409);
    expect((await remove(shown.id, shown.version + 1)).data).toEqual({ deleted: true });
    expect((await remove(shown.id, shown.version + 1)).code).toBe(404);
    expect((await request(base)).data.matters).toEqual([]);
    expect(engine.get("atlas", hidden.id)).toEqual(hidden);
    expect(engine.get("juniper", other.id)).toEqual(other);
  } finally { engine.stop(); rmSync(dataDir, { recursive: true, force: true }); }
});
