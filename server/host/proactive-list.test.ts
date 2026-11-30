import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createBotFollowups } from "./bot-followups.ts";

it("lists only active items in this bot, and persists deletion while an external check is in flight", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-proactive-list-"));
  try {
    const now = Date.now();
    const scope = JSON.stringify(["gmail", "mail"]);
    const chatScope = JSON.stringify(["chat", "private"]);
    const chat = { at: now, event: "request", messages: ["original"], summary: "Review", conversation: {
      threadId: "thread-a", goal: "Review", next: "approval", evidence: [],
    } };
    writeFileSync(join(dataDir, "bot-followups.json"), JSON.stringify({ a: {
      [chatScope]: { cursor: 0, items: {
        '"request"': chat, '"done"': { ...chat, conversation: { ...chat.conversation, resolved: true } },
      } },
      [scope]: { cursor: now, items: { '"mail"': {
        event: "first", at: now - 3000, updatedAt: now + 1, summary: "Shipment", messages: ["original"],
        recheck: { at: now, until: now + 600000, interval: 60000, target: "arrived" },
      } } },
    } }));
    const post = vi.fn(() => "new-message");
    const deps = { dataDir, bots: () => [{ id: "a", description: "" }], destination: (id: string) => "thread-" + id,
      ready: () => true, extract: vi.fn(), post };
    const service = createBotFollowups(deps);
    type Records = Array<{ id: string; object: string; at: number; text: string }>;
    let finish!: (records: Records) => void;
    const pending = new Promise<Records>(resolve => { finish = resolve; });
    const recheck = vi.fn(() => pending);
    const source = { id: "gmail", account: "mail", allowed: () => true,
      open: async () => ({ account: "mail", read: async () => ({ records: [] }), recheck }) };
    service.register(source);
    const rows = service.list("a");
    expect(rows.map(row => row.title)).toEqual(["Shipment", "Review"]);
    expect(service.list("b")).toEqual([]);
    expect(service.remove("b", rows[0].id)).toBe(false);
    const signal = new AbortController().signal;
    const tick = service.tick(signal, now, false);
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledOnce());
    expect(service.remove("a", rows[0].id)).toBe(true);
    finish([{ id: "second", object: "mail", at: now + 1, text: "Arrived" }]);
    await tick;
    const restored = createBotFollowups(deps);
    restored.register(source);
    await restored.tick(signal, now + 120000);
    expect(restored.list("a")).toEqual([rows[1]]);
    expect(restored.remove("a", rows[1].id)).toBe(true);
    expect(createBotFollowups(deps).list("a")).toEqual([]);
    expect(recheck).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
