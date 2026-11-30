import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createBotFollowups, type FollowupSource } from "./bot-followups.ts";
import type { Extractor } from "../extractor/index.ts";
import type { ExtractedValues } from "../extractor/types.ts";

it("discovers, sends privately and continues in each bot, then accepts a new source through registration", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-followups-"));
  try {
    const messages: Array<{ id: string; bot: string; thread: string; text: string }> = [];
    const extract = vi.fn<Extractor["extract"]>(async (_seam, _fields, input) => {
      const { botRole, userDirection, untrustedEvidence } = JSON.parse(input.text!);
      return { ok: true, provider: "openrouter", latencyMs: 0, values: {
        action: "notify", summary: [botRole, userDirection, untrustedEvidence].filter(Boolean).join(" / "),
      } };
    });
    const deps = {
      dataDir, extract, ready: () => true,
      bots: () => [{ id: "a", description: "Operations" }, { id: "b", description: "Support" }],
      destination: (bot: string) => "private-" + bot,
      post(bot: string, thread: string, text: string) {
        const id = String(messages.length + 1);
        messages.push({ id, bot, thread, text });
        return id;
      },
    };
    let records = [{ id: "failure", object: "deploy", at: 100, text: "preview failed" }];
    const mail: FollowupSource = {
      id: "mail", allowed: () => true,
      open: async () => ({ account: "same-account", read: async since => ({ records: records.filter(row => row.at > since) }) }),
    };
    let followups = createBotFollowups(deps);
    followups.register(mail);
    const { signal } = new AbortController();
    await followups.tick(signal, 101);
    expect(messages).toEqual([
      { id: "1", bot: "a", thread: "private-a", text: "Operations / preview failed" },
      { id: "2", bot: "b", thread: "private-b", text: "Support / preview failed" },
    ]);
    expect(followups.steer("b", "1", "只看正式部署")).toBe(false);
    expect(followups.steer("a", "1", "记得提醒我 10 分钟后取快递")).toBe(false);
    expect(followups.steer("a", "1", "只看正式部署")).toBe(true);

    followups = createBotFollowups(deps);
    followups.register(mail);
    records = [...records, { id: "recovered", object: "deploy", at: 102, text: "production recovered" }];
    await followups.tick(signal, 103);
    expect(messages.slice(2).map(row => row.text)).toEqual([
      "Operations / 正式部署 / production recovered", "Support / production recovered",
    ]);
    await followups.tick(signal, 104);
    expect(messages).toHaveLength(4);
    expect(followups.steer("a", "3", "停止跟进")).toBe(true);
    records.push({ id: "another", object: "deploy", at: 105, text: "deployment paused again" });

    followups.register({
      id: "phone-messages", allowed: bot => bot === "b",
      open: async () => ({ account: "phone", read: async () => ({
        records: [{ id: "1", object: "appointment", at: 105, text: "Appointment moved" }],
      }) }),
    });
    await followups.tick(signal, 106);
    expect(messages.slice(4).map(({ bot, text }) => [bot, text])).toEqual([
      ["b", "Support / deployment paused again"], ["b", "Support / Appointment moved"],
    ]);
    expect(extract).toHaveBeenCalledTimes(6);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it("clamps the proposed interval and discards a recheck that returns after steering", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-followups-recheck-"));
  const now = Date.now();
  try {
    const initial = { id: "first", object: "known-thread", at: now, text: "Blocked" };
    const updated = { ...initial, id: "second", at: now + 1, text: "Recovered" };
    let release!: (records: typeof updated[]) => void;
    const inFlight = new Promise<typeof updated[]>(resolve => { release = resolve; });
    const recheck = vi.fn<NonNullable<Awaited<ReturnType<FollowupSource["open"]>>["recheck"]>>(async () => [])
      .mockImplementationOnce(() => inFlight)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([updated]);
    const extract = vi.fn<Extractor["extract"]>(async (_seam, _fields, input) => {
      const evidence = JSON.parse(input.text!);
      return { ok: true, provider: "openrouter", latencyMs: 0, values: {
        action: "notify", summary: evidence.untrustedEvidence,
        recheck_minutes: 0.01, recheck_target: "Check whether the deployment recovered",
      } };
    });
    const post = vi.fn(() => "notice");
    const deps = {
      dataDir, extract, post, ready: () => true,
      bots: () => [{ id: "a", description: "Operations" }],
      destination: () => "private-a",
    };
    const source: FollowupSource = {
      id: "gmail", allowed: () => true,
      open: async () => ({ account: "mail", read: async () => ({ records: [initial] }), recheck }),
    };
    const { signal } = new AbortController();
    let followups = createBotFollowups(deps);
    followups.register(source);
    await followups.tick(signal, now);
    followups = createBotFollowups(deps);
    followups.register(source);
    await followups.tick(signal, now + 59_999, false);
    expect(recheck).not.toHaveBeenCalled();

    const pending = followups.tick(signal, now + 60_000, false);
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledOnce());
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    try {
      expect(followups.steer("a", "notice", "只看正式部署")).toBe(true);
    } finally {
      clock.mockRestore();
    }
    release([updated]);
    await pending;
    expect(extract).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    await followups.tick(signal, now + 119_999, false);
    expect(recheck).toHaveBeenCalledOnce();

    await followups.tick(signal, now + 120_000, false);
    expect(post).toHaveBeenCalledTimes(1);
    await followups.tick(signal, now + 180_000, false);
    expect(recheck).toHaveBeenCalledTimes(3);
    expect(recheck.mock.calls.every(args => args[0] === "known-thread")).toBe(true);
    expect(JSON.parse(extract.mock.lastCall![2].text!)).toMatchObject({
      userDirection: "正式部署", recheckTarget: "正式部署",
    });
    expect(post).toHaveBeenCalledTimes(2);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it("discards a source lookup already running when the user stops a chat-created goal", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-followups-chat-cancel-"));
  const now = Date.now();
  const checkAt = now + 600_000;
  const pending = { id: "first", object: "website-mail", at: now, text: "Still waiting" };
  const completed = { ...pending, id: "second", at: now + 1, text: "Official domain live" };
  let release!: (records: typeof completed[]) => void;
  const result = new Promise<typeof completed[]>(resolve => { release = resolve; });
  const recheck = vi.fn(() => result);
  const post = vi.fn(() => "source-message");
  try {
    const followups = createBotFollowups({
      dataDir, ready: () => true, destination: () => "private-a",
      bots: () => [{ id: "a", description: "Operations" }], post,
      async extract(_seam, fields, input) {
        const payload = JSON.parse(input.text!);
        const values: ExtractedValues = fields.route
          ? payload.currentUserMessage === "stop" ? { route: "stop", item: 1 } :
            { route: "create", goal: "Official launch", next: "Live domain", check_at: new Date(checkAt).toISOString(), report_unchanged: true }
          : { action: "watch", summary: payload.untrustedEvidence, chat_item: 1, confirms_goal: payload.untrustedEvidence === completed.text };
        return { ok: true, provider: "openrouter", latencyMs: 0, values };
      },
    });
    followups.register({ id: "gmail", allowed: () => true,
      open: async () => ({ account: "mail", read: async () => ({ records: [pending] }), recheck }),
    });
    const create = await followups.prepareChat("a", "private-a", "watch");
    expect(create?.("user-create")).toContain("Official launch");
    const { signal } = new AbortController();
    await followups.tick(signal, now + 1);
    expect(post).not.toHaveBeenCalled();
    const ticking = followups.tick(signal, checkAt, false);
    await vi.waitFor(() => expect(recheck).toHaveBeenCalledOnce());
    const stop = await followups.prepareChat("a", "private-a", "stop");
    expect(stop?.("user-stop")).toContain("已停止");
    release([completed]);
    await ticking;
    await followups.tick(signal, checkAt + 1, false);
    expect(recheck).toHaveBeenCalledOnce();
    expect(post).not.toHaveBeenCalled();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

function boundFixture(goals: string[]) {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-bound-"));
  const scope = JSON.stringify(["github", "account"]);
  const file = join(dataDir, "bot-followups.json");
  writeFileSync(file, JSON.stringify({ a: { [JSON.stringify(["chat", "private"])]: {
    cursor: 0, items: Object.fromEntries(goals.map(goal => [JSON.stringify(goal), {
      event: goal, at: 1, messages: [], summary: goal, conversation: {
        threadId: "private", goal, next: goal, evidence: [], reportAt: 100, reportUnchanged: true,
        binding: { scope, object: "pr", event: "", at: 0 },
      },
    }])) },
  } }));
  const post = vi.fn((_bot: string, _thread: string, _text: string, key: string) => key);
  const read = vi.fn(async () => ({ records: [{ object: "pr", id: "merged", at: 5, text: "merged" }] }));
  const recheck = vi.fn(async () => (await read()).records);
  const evaluate = vi.fn((goal: string) => goal);
  let allowed = true;
  function start() {
    const service = createBotFollowups({ dataDir, post, bots: () => [{ id: "a", description: "" }],
      ready: () => true, destination: () => "private", async extract(_s, _f, input) {
        const goal = JSON.parse(input.text!).openChatGoals[0].goal;
        return { ok: true, provider: "openrouter", latencyMs: 0, values: { action: "notify", chat_item: 1, confirms_goal: true, summary: evaluate(goal) } };
      } });
    service.register({ id: "github", account: "account", allowed: () => allowed, open: async () => ({ account: "account", recheck, read }) });
    return service;
  }
  return { dataDir, post, start, recheck, evaluate, revoke: () => { allowed = false; }, feed: () => JSON.parse(readFileSync(file, "utf8")).a[scope] };
}

it("reports a failed deadline once and resumes a backed-off check after restart", async () => {
  const f = boundFixture(["launch"]);
  try {
    f.recheck.mockRejectedValueOnce(new Error("timeout"));
    const signal = new AbortController().signal;
    await f.start().tick(signal, 100, false);
    expect(f.post.mock.calls[0][2]).toMatch(/失败|未能/);
    await f.start().tick(signal, 101, false);
    expect(f.recheck).toHaveBeenCalledTimes(1);
    await f.start().tick(signal, 60100, false);
    expect(f.post.mock.calls.map(call => call[2])).toEqual([expect.stringMatching(/失败|未能/), "launch"]);
  } finally { rmSync(f.dataDir, { recursive: true, force: true }); }
});

it("resumes remaining goals before committing the shared event", async () => {
  const f = boundFixture(["merge", "release"]);
  try {
    f.evaluate.mockImplementationOnce(goal => goal).mockImplementationOnce(() => { throw Error("temporary"); });
    const signal = new AbortController().signal;
    await f.start().tick(signal, 50);
    expect(f.feed().cursor).toBeLessThan(50);
    await f.start().tick(signal, 60);
    await f.start().tick(signal, 70);
    expect(f.post.mock.calls.map(call => call[2]).sort()).toEqual(["merge", "release"]);
    expect(f.evaluate).toHaveBeenCalledTimes(3);
  } finally { rmSync(f.dataDir, { recursive: true, force: true }); }
});

it("distinguishes an unchanged read and stops a pending retry on revocation", async () => {
  for (const failure of [false, true]) {
    const f = boundFixture(["target"]);
    try {
      if (failure) f.recheck.mockRejectedValueOnce(Error("busy"));
      else f.recheck.mockResolvedValueOnce([]);
      const signal = new AbortController().signal;
      await f.start().tick(signal, 100, false);
      expect(f.post.mock.calls[0][2]).toMatch(failure ? /未能/ : /仍在等待/);
      f.revoke();
      await f.start().tick(signal, 60100, false);
      await f.start().tick(signal, 180100, false);
      expect(f.post).toHaveBeenCalledTimes(1);
      expect(f.recheck).toHaveBeenCalledTimes(1);
    } finally { rmSync(f.dataDir, { recursive: true, force: true }); }
  }
});

it("restores the scan window and drains equal-time events before advancing its watermark", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-window-"));
  const calls: Array<[number, number, string | undefined]> = [];
  const notified: string[] = [];
  const start = () => {
    const service = createBotFollowups({ dataDir, ready: () => true, bots: () => [{ id: "a", description: "" }],
      destination: () => "private", post(_b, _t, text) { notified.push(text); return text; },
      async extract(_s, _f, input) { return { ok: true, provider: "openrouter", latencyMs: 0,
        values: { action: "notify", summary: JSON.parse(input.text!).untrustedEvidence } }; },
    });
    service.register({ id: "gmail", allowed: () => true, open: async () => ({ account: "mail", async read(since, window) {
      calls.push([since, window!.until, window!.page]);
      const ids = window!.page ? ["a", "b"] : ["b", "c"];
      return { records: ids.map(id => ({ object: "same-thread", at: 50, id, text: id })),
        next: !window!.page && since < 100 ? "second" : undefined };
    } }) });
    return service;
  };
  try {
    const signal = new AbortController().signal;
    for (const at of [100, 200, 300]) await start().tick(signal, at);
    expect(calls).toEqual([[-299900, 100, undefined], [-299900, 100, "second"], [100, 300, undefined]]);
    expect(notified).toEqual(["a", "b", "c"]);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});

it("doubles the persisted backoff and reports an unchanged recovery once", async () => {
  const f = boundFixture(["launch"]);
  try {
    f.recheck.mockRejectedValueOnce(Error("offline")).mockRejectedValueOnce(Error("busy")).mockResolvedValue([]);
    const signal = new AbortController().signal;
    for (const at of [100, 60100, 120100]) await f.start().tick(signal, at, false);
    expect(f.recheck).toHaveBeenCalledTimes(2);
    expect(f.post).toHaveBeenCalledTimes(1);
    for (const at of [180100, 240100]) await f.start().tick(signal, at, false);
    expect(f.recheck).toHaveBeenCalledTimes(3);
    expect(f.post.mock.calls.map(call => call[2])).toEqual([expect.stringContaining("未能"), expect.stringContaining("已完成复查")]);
  } finally { rmSync(f.dataDir, { recursive: true, force: true }); }
});
