import { expect, it } from "vitest";
import { launchCloudSendFixture } from "../scripts/testing/cloud-send-fixture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

it("keeps other members' private bots out of the shared engine's sign-in notice", async () => {
  const fixture = await launchCloudSendFixture({
    onePasswordToken: "ops_fake-team-sign-in",
    team: { id: "team-sign-in", name: "Acme", env: { FAKE_CLAUDE_MODE: "not-logged-in" } },
  });
  const controller = new AbortController();
  const streams: Promise<void>[] = [];
  try {
    const team = fixture.team!;
    async function listen(token: string) {
      const response = await fetch(`${team.base}/api/events`, {
        headers: { ...fixture.edge, authorization: `Bearer ${token}`, accept: "text/event-stream" },
        signal: controller.signal,
      });
      expect(response.status).toBe(200);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = "";
      streams.push((async () => {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          text += decoder.decode(value, { stream: true });
        }
      })().catch((error) => { if (!controller.signal.aborted) throw error; }));
      await expect.poll(() => text, { timeout: 10_000 }).toContain('"hello"');
      return () => text;
    }
    const owner = (await team.pair({ email: "ada@acme.test", role: "owner" })).token!;
    const privateBot = await team.as(owner, "POST", "/api/bots", { name: "Private payroll" });
    expect(privateBot.status).toBe(201);
    const member = (await team.pair({ email: "rui@acme.test", role: "member" })).token!;
    const visible = await team.as(member, "GET", "/api/bots?messages=0");
    expect(visible.status).toBe(200);
    expect(JSON.stringify(visible.body)).not.toContain(privateBot.body.bot.name);
    const created = await team.as(member, "POST", "/api/bots", { name: "Scout" });
    expect(created.status).toBe(201);
    const { id } = created.body.bot;
    const task = await team.as(member, "POST", `/api/bots/${id}/tasks`, { title: "Private conversation" });
    expect(task.status).toBe(201);
    const { threadId } = task.body.task;
    const other = (await team.pair({ email: "lin@acme.test", role: "member" })).token!;
    const [forOwner, forMember, forOther] = await Promise.all([listen(owner), listen(member), listen(other)]);
    const sent = await team.as(member, "POST", `/api/bots/${id}/messages`, { threadId, text: "Summarize my notes." });
    expect(sent.status).toBe(202);
    const notices = async () => {
      const response = await team.as(member, "GET", `/api/threads/${threadId}/messages?view=chat&limit=20`);
      return response.body.messages.flatMap((m: { tool?: { name: string; setup?: boolean } }) =>
        m.tool?.setup && m.tool.name.startsWith("notice:") ? [m.tool.name] : []);
    };
    await expect.poll(notices, { timeout: 30_000 }).toHaveLength(1);
    const [notice] = await notices();
    expect(notice).not.toContain(privateBot.body.bot.name);
    expect(notice).toContain("Scout can't run: it has no backup.");
    const alerts = await team.as(member, "GET", "/api/notifications");
    expect(alerts.status).toBe(200);
    expect(alerts.body.notifications).toContainEqual(expect.objectContaining({
      kind: "notice", threadId, botId: id, body: notice.slice("notice: ".length),
    }));
    expect(JSON.stringify(alerts.body)).not.toContain(privateBot.body.bot.name);
    await expect.poll(() => forMember().split("\n").some(line =>
      line.includes('"notify"') && line.includes(threadId) && line.includes("Scout can't run")), { timeout: 10_000 }).toBe(true);
    expect(forMember()).not.toContain(privateBot.body.bot.name);
    for (const token of [owner, other]) {
      const others = await team.as(token, "GET", "/api/notifications");
      expect(others.status).toBe(200);
      expect(JSON.stringify(others.body)).not.toContain(threadId);
      expect(JSON.stringify(others.body)).not.toContain("Scout");
      for (const query of ["limit=20", "view=chat&limit=20"]) {
        const denied = await team.as(token, "GET", `/api/threads/${threadId}/messages?${query}`);
        expect(denied.status).toBe(404);
        expect(JSON.stringify(denied.body)).not.toContain("Scout");
      }
    }
    // An owner can see a bot's profile, but not another person's conversation or notification.
    for (const events of [forOwner(), forOther()]) {
      expect(events).not.toContain(threadId);
      expect(events).not.toContain("Scout can't run");
      expect(events).not.toContain("Summarize my notes.");
      expect(events.split("\n").filter(line => line.includes('"notify"')).join("")).not.toContain("Scout");
    }
    expect(forOther()).not.toContain("Scout");
    const reopened = await team.as(member, "GET", `/api/threads/${threadId}/messages?limit=20`);
    expect(reopened.status).toBe(200);
    expect(JSON.stringify(reopened.body)).toContain(notice);
    expect(JSON.stringify(reopened.body)).not.toContain(privateBot.body.bot.name);
  } finally {
    controller.abort();
    await Promise.allSettled(streams);
    await fixture.close();
  }
}, hostTimeout(120_000));
