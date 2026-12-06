import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { startFakeConnectedApps } from "./testing/fake-connected-apps.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import type { ProactiveMatter } from "../shared/proactive-v2.ts";

it.each([false, true])("revisits scoped Gmail evidence and delivers once when the full body is shortened: %s", async (shortened) => {
  const folder = mkdtempSync(join(tmpdir(), "omb-followup-mail-"));
  const broker = await startFakeConnectedApps();
  broker.shortenGmailBody = shortened;
  broker.accounts.gmail = [{ id: "mail-primary", status: "ACTIVE" }, { id: "another-account", status: "ACTIVE" }];
  const calls = join(folder, "calls.json"), review = join(folder, "review.json"), textLog = join(folder, "review-log");
  writeFileSync(calls, JSON.stringify([{
    name: "follow_up", server: "agents", input: {
      action: "save", key: "claude-account", title: "Claude Pro access", summary: "Earlier advice needs an active Claude account. Refund and renewal remain distinct.",
      reason: "Advice depends on the subscription and account.", evidence: "Prior advice: use the Pro login.",
      watches: [{ source: "gmail", account: "mail-primary", query: "from:(anthropic.com)" }],
    }
  }]));
  writeFileSync(review, JSON.stringify({
    "Assess new read-only source records": JSON.stringify({
      action: "notify", evidence: [0], reason: "Account suspension changes the advice.",
      summary: "Pro login advice is suspended; refund and renewal are unknown.", message: "Update to my earlier advice: the account was suspended. Refund and renewal remain unconfirmed."
    })
  }));
  const fixture = await launchVerificationServer({
    OMB_COMPOSIO_BROKER_URL: broker.url, OMB_COMPOSIO_BROKER_TOKEN: broker.token,
    FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_TEXT_ROUTES: review, FAKE_CLAUDE_TEXT_LOG: textLog
  });
  const base = fixture.info.url;
  const get = async (path: string) => (await fetch(base + path, { headers: { origin: base } })).json() as Promise<{
    bots: { id: string; threadId: string }[]; matters: ProactiveMatter[]; messages: { text?: string }[];
  }>;
  try {
    const [bot] = (await get("/api/bots")).bots;
    const matters = async (): Promise<ProactiveMatter[]> => (await get("/api/bots/" + bot.id + "/followups")).matters;
    broker.emails = [{
      messageId: "suspend-1", threadId: "account-status", messageTimestamp: new Date().toISOString(), sender: "notices@anthropic.com",
      subject: "Account suspended", preview: { body: "Account suspended; no date of reinstatement." }
    }];
    await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Can I use Claude Code with my subscription?", "--url", base]);
    const transcript = async () => (await get("/api/threads/" + bot.threadId + "/messages?limit=100")).messages;
    await expect.poll(async () => (await matters())[0]?.trace.some(t => t.kind === "delivered") ? "delivered" :
      JSON.stringify({ matters: await matters(), calls: broker.calls.slice(-4) }).slice(0, 3200), { timeout: 35_000 }).toBe("delivered");
    const [matter] = await matters();
    expect(matter!.evidence.find(e => e.source === "gmail")).toMatchObject({ text: expect.stringContaining("Account suspended; no date of reinstatement."), url: expect.stringContaining("account-status") });
    expect((await transcript()).filter((m: { text?: string }) => m.text?.startsWith("Update to my earlier advice:"))).toHaveLength(1);
    expect(broker.calls.filter(c => c.tool === "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID").map(c => c.item.account)).toEqual(["mail-primary"]);
    expect(broker.calls.filter(c => c.tool === "GMAIL_FETCH_EMAILS" && JSON.stringify(c.arguments).includes("from:(anthropic.com)")).map(c => c.item.account)).toEqual(["mail-primary"]);
  } finally { await fixture.close(); await broker.close(); await removeTempDir(folder); }
}, 85_000);
