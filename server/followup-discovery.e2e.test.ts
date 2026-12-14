import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createFollowupDiscovery } from "./followup-discovery.ts";
import { launchVerificationServer } from "../scripts/control-omb.ts";
import type { ProactiveMatter } from "../shared/proactive-v2.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { startFakeConnectedApps } from "./testing/fake-connected-apps.ts";

it("discovers a first matter without a chat, links a second mail thread for re-review and honors stop", async () => {
  const folder = mkdtempSync(join(tmpdir(), "omb-first-followup-"));
  const broker = await startFakeConnectedApps();
  broker.accounts.gmail = [{ id: "release-mail", status: "ACTIVE" }, { id: "unrelated-mail", status: "ACTIVE" }];
  broker.emails = [
    { messageId: "deployment-mail", threadId: "build-1", messageTimestamp: new Date().toISOString(), sender: "ci@example.test", subject: "Deployment stalled", preview: { body: "The package has failed twice. A maintainer must review." } },
    { messageId: "private-mail", threadId: "unrelated-1", messageTimestamp: new Date().toISOString(), sender: "family@example.test", subject: "Dinner plans", preview: { body: "PRIVATE_UNRELATED_DISPOSITION" } },
  ];
  const script = join(folder, "text.json"), log = join(folder, "log");
  writeFileSync(script, JSON.stringify({
    "Plan bounded first-time discovery": JSON.stringify({ filters: [{ source: "gmail", term: "Deployment" }] }),
    "Discover new actionable matters": JSON.stringify({ items: [{ index: 0, title: "Stalled deployment", summary: "Deployment packaging failed twice.", reason: "Assigned release needs attention.", message: "Deployment needs maintainer review." }] }),
    "Assess new read-only source records": JSON.stringify({ action: "ignore", evidence: [], reason: "No change." }),
  }));
  const fixture = await launchVerificationServer({
    OMB_COMPOSIO_BROKER_URL: broker.url, OMB_COMPOSIO_BROKER_TOKEN: broker.token, FAKE_CLAUDE_MODE: "happy",
    FAKE_CLAUDE_TEXT_ROUTES: script, FAKE_CLAUDE_TEXT_LOG: log
  });
  const url = fixture.info.url;
  const api = async (method: string, path: string, input?: unknown) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(input ? { body: JSON.stringify(input) } : {}) });
    const result = await response.json() as { bot: { id: string; threadId: string }; bots: { id: string }[]; matters: ProactiveMatter[]; messages: { role: string; text?: string }[] };
    expect(response.ok, JSON.stringify(result)).toBe(true); return result;
  };
  try {
    for (const b of (await api("GET", "/api/bots")).bots) await api("PATCH", "/api/bots/" + b.id, { composio: false });
    const { bot: release } = await api("POST", "/api/bots", { name: "Release" });
    const { bot: finance } = await api("POST", "/api/bots", { name: "Finance" });
    await api("PATCH", "/api/bots/" + finance.id, { description: "Payroll", composio: true, connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["unrelated-mail"] } } });
    await api("PATCH", "/api/bots/" + release.id, { description: "Deployment", composio: true, connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["release-mail"] } } });
    const list = async (id: string) => (await api("GET", "/api/bots/" + id + "/followups")).matters;
    await expect.poll(async () => (await list(release.id))[0]?.trace.some(t => t.kind === "delivered"), { timeout: 40_000 }).toBe(true);
    const [matter] = await list(release.id);
    expect(matter!.watches[0]).toMatchObject({ source: "gmail", account: "release-mail", object: "build-1" });
    expect(matter!.evidence[0]!.text).toContain("Deployment stalled");
    const routes = JSON.parse(readFileSync(script, "utf8")) as Record<string, string>;
    routes["Discover new actionable matters"] = JSON.stringify({ items: [{ index: 0, relatedMatterId: matter!.id, reason: "A separate status message changes the same release decision." }] });
    routes["Assess new read-only source records"] = JSON.stringify({
      action: "notify", evidence: [0], reason: "A separate provider confirmed recovery.",
      summary: "Recovered; review is no longer needed.", message: "Correction: the deployment recovered."
    });
    writeFileSync(script, JSON.stringify(routes));
    broker.emails.push({ messageId: "recovery", threadId: "separate-status-thread", messageTimestamp: new Date().toISOString(), sender: "hosting@example.test", subject: "Deployment recovered", preview: { body: "Deployment for the same package has succeeded." } });
    await api("PATCH", "/api/bots/" + release.id, { description: "Deployment status" });
    await expect.poll(async () => (await list(release.id))[0]?.trace.filter(t => t.kind === "delivered").length, { timeout: 40_000 }).toBe(2);
    const after = await list(release.id);
    expect(after).toHaveLength(1);
    expect(after[0]!.id).toBe(matter!.id);
    expect(after[0]!.summary).toContain("Recovered");
    expect(after[0]!.watches.map(w => w.object).sort()).toEqual(["build-1", "separate-status-thread"]);
    expect(after[0]!.evidence.filter(e => e.url?.endsWith("separate-status-thread"))).toHaveLength(1);
    await api("PATCH", "/api/bots/" + release.id + "/followups/" + matter!.id, { status: "stopped", version: after[0]!.version });
    broker.emails.push({ messageId: "post-stop", threadId: "third-mail-thread", messageTimestamp: new Date().toISOString(), sender: "ci@example.test", subject: "Deployment archived", preview: { body: "The package is now archived." } });
    await api("PATCH", "/api/bots/" + release.id, { description: "Deployment status and outcomes" });
    await expect.poll(() => readFileSync(log, "utf8").includes("Deployment archived"), { timeout: 30_000 }).toBe(true);
    expect((await list(release.id)).map(m => [m.status, m.trace.filter(t => t.kind === "delivered").length])).toEqual([["stopped", 2]]);
    expect(await list(finance.id)).toEqual([]);
    expect((await api("GET", "/api/threads/" + release.threadId + "/messages")).messages.filter(m => m.role === "user")).toHaveLength(0);
    expect(readFileSync(log, "utf8")).not.toContain("PRIVATE_UNRELATED_DISPOSITION");
    expect(broker.calls.filter(c => c.tool === "GMAIL_FETCH_EMAILS" && c.item.account === "unrelated-mail")).toHaveLength(0);
  } finally { await fixture.close(); await broker.close(); await removeTempDir(folder); }
}, 90_000);

it("discovers only literal GitHub repositories named in the role or saved preferences", async () => {
  const read = vi.fn(async () => []);
  const discovery = createFollowupDiscovery({
    targets: () => [{ botId: "release", threadId: "private", role: "Builds for org/tools",
      preferences: "请关注 ACME/widget-next 的构建。", sources: ["github"], personalAssistant: false }],
    accounts: async () => ["work"], principal: () => "owner", read,
    generate: async () => JSON.stringify({ filters: ["acme/widget", "acme/widget-next", "org/tools", "elsewhere/tools"]
      .map(repository => ({ source: "github", repository })) }),
    list: () => [], apply: () => { throw Error("unexpected matter"); }, cursor: () => null, setCursor: () => {}, linked: () => {},
  });
  await discovery.discover(new AbortController().signal);
  expect(read.mock.calls).toHaveLength(2);
  expect(read).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ repository: "acme/widget-next", account: "work" }), expect.anything(), expect.anything(), expect.anything());
  expect(read).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ repository: "org/tools" }), expect.anything(), expect.anything(), expect.anything());
});

it("considers organization token requests without Gmail's Important label in a personal inbox", async () => {
  const target = { botId: "owner", threadId: "private", role: "Follow up on important mail", sources: ["gmail" as const], personalAssistant: true, preferences: "" };
  const read = vi.fn(async () => []);
  const generate = vi.fn(async () => JSON.stringify({ importantInbox: true, filters: [] }));
  const discovery = createFollowupDiscovery({
    targets: () => [target], accounts: async () => ["mine"], principal: () => "owner", read, generate,
    list: () => [], apply: () => { throw Error("unexpected matter"); }, cursor: () => null, setCursor: () => {}, linked: () => {},
  });
  await discovery.discover(new AbortController().signal);
  expect(read).toHaveBeenCalledWith(target, expect.objectContaining({
    query: "in:inbox is:unread {is:important (from:github.com subject:organization subject:token)}",
  }), expect.any(Number), expect.any(Number), expect.any(AbortSignal));
  read.mockClear();
  generate.mockResolvedValue(JSON.stringify({ importantInbox: false, filters: [] }));
  target.preferences = "Do not monitor the inbox";
  await discovery.discover(new AbortController().signal);
  expect(read).not.toHaveBeenCalled();
});

it("separates plan and scan failures and ignores cancelled work", async () => {
  const outcome = vi.fn();
  const controller = new AbortController();
  const discovery = createFollowupDiscovery({
    targets: () => [{ botId: "owner", threadId: "private", role: "Mail", preferences: "", sources: ["gmail"], personalAssistant: true }],
    accounts: async () => ["mine"], principal: () => "owner", outcome,
    generate: vi.fn().mockRejectedValueOnce(Error("private")).mockResolvedValue('{"importantInbox":true,"filters":[]}'),
    read: vi.fn().mockRejectedValueOnce(Error("private")).mockResolvedValueOnce([]).mockImplementation(async () => {
      controller.abort();
      throw Error("cancelled");
    }),
    list: () => [], apply: () => { throw Error("unexpected matter"); }, cursor: () => null, setCursor: () => {}, linked: () => {},
  });
  for (let i = 0; i < 4; i++) await discovery.discover(controller.signal);
  const results = outcome.mock.calls.map(([, key, ok]) => [key, ok]);
  const failures = results.filter(([, ok]) => !ok);
  expect(failures).toEqual([["plan", false], [expect.stringMatching(/^[a-f0-9]{64}$/), false]]);
  const scanKey = failures[1]![0];
  expect(results.filter(([key]) => key === scanKey)).toEqual([[scanKey, false], [scanKey, true]]);
});
