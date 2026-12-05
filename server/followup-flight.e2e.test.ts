import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { ProactiveMatter } from "../shared/proactive-v2.ts";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { removeTempDir } from "./testing/cleanup.ts";

it("hands an attached itinerary to the vision turn, persists changes through the agents tool and delivers only the revised reminder privately", async () => {
  const folder = mkdtempSync(join(tmpdir(), "omb-followup-ticket-"));
  const calls = join(folder, "calls.json");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_TOOL_CALLS_FILE: calls });
  const base = fixture.info.url;
  const api = async (method: string, path: string, input?: unknown) => {
    const response = await fetch(base + path, {
      method, headers: { origin: base, "content-type": "application/json" },
      ...(input === undefined ? {} : { body: JSON.stringify(input) })
    });
    const data = await response.json() as {
      bot: { id: string; threadId: string };
      bots: { id: string; busy: boolean }[];
      matters: ProactiveMatter[];
      messages: { role: string; text?: string }[];
      notifications: { botId: string; body: string; kind: string }[];
    };
    expect(response.ok, JSON.stringify(data)).toBe(true);
    return data;
  };
  const script = (input: Record<string, unknown>) => writeFileSync(calls, JSON.stringify([{ server: "agents", name: "follow_up", input }]));
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Trips" });
    const { bot: other } = await api("POST", "/api/bots", { name: "Builds" });
    const read = async (id = bot.id): Promise<ProactiveMatter[]> => (await api("GET", "/api/bots/" + id + "/followups")).matters;
    const transcript = async (): Promise<Array<{ role: string; text?: string; tool?: unknown }>> => (await api("GET", "/api/threads/" + bot.threadId + "/messages?limit=100")).messages;
    const send = (text: string) => runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", base]);
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlVXnYAAAAASUVORK5CYII=", "base64");
    const receipt = await fetch(base + "/api/attachments", { method: "POST", headers: { origin: base, "content-type": "image/png" }, body: bytes });
    expect(receipt.status).toBe(201);
    const { path } = await receipt.json() as { path: string };
    const wakes = ["pack", "leave"].map((key, i) => ({ key, at: new Date(Date.now() + (i + 1) * 3600_000).toISOString(), text: key === "pack" ? "Pack for 3U8892." : "Original departure reminder." }));
    script({ action: "save", key: "outbound", title: "3U8892 to Chengdu", summary: "06:55 Beijing Capital T2; taxi time unconfirmed.", evidence: "Ticket to Chengdu.", wakes });
    await send('<attached-image path="' + path + '" name="ticket.png" />');
    const awaitItems = async (condition: (items: ProactiveMatter[]) => boolean) => {
      await expect.poll(async () => condition(await read()) ? "ok" : JSON.stringify((await transcript()).slice(-5)).slice(-1500), { timeout: 30_000 }).toBe("ok");
    };
    await awaitItems(items => items.length === 1);
    const item = (await read())[0]!;
    expect(item.trace).toContainEqual(expect.objectContaining({ kind: "created", detail: "Ticket to Chengdu." }));
    expect(item.wakes.map(w => w.key)).toEqual(["pack", "leave"]);
    expect(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt.message.content).toContainEqual(expect.objectContaining({ type: "image" }));
    expect(await read(other.id)).toEqual([]);
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((b: { id: string }) => b.id === bot.id)?.busy).toBe(false);
    script({
      action: "save", key: "pickup", matterId: item.id, expectedVersion: item.version, reason: "Already packed; pickup time changed.",
      summary: "Already packed. Pickup in a few seconds.", wakes: [{ key: "leave", at: new Date(Date.now() + 4000).toISOString(), text: "The updated taxi pickup is due. Take your ticket to T2." }]
    });
    await send("I am packed and the taxi pickup changed; please update the departure reminder.");
    await awaitItems(items => items[0]?.trace.some(t => t.kind === "delivered") === true);
    const messages = await transcript();
    expect(messages.filter(m => m.role === "bot" && m.text === "The updated taxi pickup is due. Take your ticket to T2.")).toEqual([expect.objectContaining({ proactive: true })]);
    expect(messages.filter(m => m.role === "bot" && m.text === "Original departure reminder.")).toHaveLength(0);
    expect((await api("GET", "/api/notifications")).notifications.some((n: { botId: string; body: string; kind: string }) => n.kind === "followup" && n.botId === bot.id && n.body.includes("updated taxi pickup"))).toBe(true);
    expect(await read(other.id)).toEqual([]);
    const [delivered] = await read();
    const matterPath = "/api/bots/" + bot.id + "/followups/" + delivered!.id;
    await api("DELETE", matterPath, { version: delivered!.version });
    expect(await read()).toEqual([]);
    const repeated = await fetch(base + matterPath, {
      method: "DELETE", headers: { origin: base, "content-type": "application/json" },
      body: JSON.stringify({ version: delivered!.version }),
    });
    expect(repeated.status).toBe(404);
    script({ action: "save", key: "yogurt", title: "Buy yogurt", summary: "Only asked for a reminder.",
      completeOnDelivery: true, wakes: [{ key: "yogurt", at: new Date(Date.now() + 4000).toISOString(), text: "Buy yogurt." }] });
    await send("Remind me to buy yogurt. That is all I need.");
    await awaitItems(items => items[0]?.status === "completed");
    const [completed] = await read();
    expect(completed!.trace.map(entry => entry.kind)).toEqual(["created", "delivered", "completed"]);
    script({ action: "reopen", key: "reopen-yogurt", matterId: completed!.id, expectedVersion: completed!.version });
    await send("Reopen the yogurt follow-up.");
    await awaitItems(items => items[0]?.status === "active");
    expect((await read())[0]).toMatchObject({ id: completed!.id, wakes: [] });
    expect((await transcript()).filter(message => message.role === "bot" && message.text === "Buy yogurt.")).toHaveLength(1);
  } finally { await fixture.close(); await removeTempDir(folder); }
}, 100_000);
