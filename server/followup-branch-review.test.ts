import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { branchWakeKey, createProactiveV2 } from "./host/proactive-v2.ts";
import { createFollowupReview } from "./followup-review.ts";

const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });
const original = "a".repeat(40);
const second = "b".repeat(40);
const third = "c".repeat(40);
function fixture(modelReply?: string) {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-branch-"));
  cleanups.push(() => rmSync(dataDir, { force: true, recursive: true }));
  let time = 100;
  let head = second;
  let canRead = true;
  const receipts = new Map<string, number>();
  const deliver = vi.fn((key: string, _text: string) => { receipts.set(key, time); return true; });
  function boot() {
    const core = createProactiveV2({
      dataDir, now: () => time, botIds: () => ["bot"], authorize: async () => canRead, deliveredAt: key => receipts.get(key),
      deliver: (_bot, matter, wake, key) => { expect(matter.threadId).toBe("original-chat"); return deliver(key, wake.text); },
    });
    cleanups.push(core.stop);
    return core;
  }
  let core = boot();
  const initial = core.apply("bot", "original-chat", { eventId: "chat-register", reason: "登记跟进", title: "分支改动",
    summary: "从当前提交 " + original.slice(0, 7) + " 起算", watches: [{ source: "github", repository: "a/b", account: "account", ref: "main" }] });
  const matter = () => core.get("bot", initial.id)!;
  const read = vi.fn(async (_m, watch) => {
    expect(watch.githubMode).toBe("commits");
    const base = watch.baselineSha === original.slice(0, 7) ? original : watch.baselineSha;
    const changed = base !== head;
    return [{ account: "account", source: "github", object: "a/b/branches/main", branchName: "main", branchHead: head,
      branchBase: changed ? base : undefined, requiredTools: ["GITHUB_GET_A_BRANCH"], at: time, id: head,
      url: "https://github.com/a/b/compare/" + base + "..." + head,
      text: JSON.stringify({status: "ahead", ahead_by: 1, behind_by: 0, attribution: { total: 1, verified: 1, logins: ["Jiarui05"] }, files: [{ filename: "README.md" }]}) }];
  });
  const review = createFollowupReview({
    bots: () => ["bot"], list: () => [matter()], get: () => matter(), now: () => time, apply: (...args) => core.apply(...args),
    eligible: () => true, accounts: async () => canRead ? ["account"] : [], preferences: () => core.preferences("bot", "original-chat"),
    read, generate: async () => modelReply, recordCheck: (...args) => core.recordCheck(...args),
    cursor: () => { throw Error("timestamp cursor used for commits"); }, setCursor: () => { throw Error("unexpected cursor"); },
  });
  return { get core() { return core; }, read, deliver, receipts, matter, check: () => review.review(new AbortController().signal),
    restart() { core.stop(); core = boot(); }, time(at: number) { time = at; }, head(sha: string) { head = sha; }, access(value: boolean) { canRead = value; } };
}

it("delivers each branch change once after restart and compares subsequent pushes from the delivered SHA", async () => {
  const f = fixture();
  await f.check();
  expect(f.matter().watches[0]?.baselineSha).toBe(original);
  expect(f.matter().wakes[0]?.text).toContain(original + "..." + second);
  f.core.apply("bot", "original-chat", { eventId: "chat-edit", matterId: f.matter().id, reason: "调整其他提醒", wakes: [] });
  expect(f.matter().wakes).toHaveLength(1);
  f.restart();
  f.head(third);
  await f.check();
  expect(f.read).toHaveBeenCalledTimes(1);
  f.deliver.mockReturnValueOnce(false);
  await f.core.tick();
  expect(f.matter().watches[0]?.baselineSha).toBe(original);
  f.time(15_000);
  await f.core.tick();
  expect(f.matter().watches[0]?.baselineSha).toBe(second);
  await f.check();
  expect(f.matter().wakes[0]?.text).toContain(second + "..." + third);
  await f.core.tick();
  await f.check();
  expect(f.receipts.size).toBe(2);
  expect(f.matter().wakes).toHaveLength(0);
  expect(f.matter().watches[0]?.baselineSha).toBe(third);
});

it("withholds a revoked notification and removes pending deliveries when its watch is removed", async () => {
  const f = fixture();
  await f.check();
  f.access(false);
  await f.core.tick();
  expect(f.deliver).not.toHaveBeenCalled();
  expect(f.matter().watches[0]?.baselineSha).toBe(original);
  f.access(true);
  await f.check();
  expect(f.matter().wakes).toHaveLength(1);
  f.core.apply("bot", "original-chat", { eventId: "chat-remove", matterId: f.matter().id, reason: "取消跟进", watches: [] });
  await f.core.tick();
  expect(f.matter().wakes).toHaveLength(0);
  expect(f.deliver).not.toHaveBeenCalled();
});


it("schedules the Chinese summary, keeps its canonical comparison, and advances the baseline only on delivery", async () => {
  const f = fixture(JSON.stringify({ summary: "更新了项目说明，补充安装步骤。", notifyAt: new Date(500).toISOString() }));
  f.core.setPreferences("bot", "original-chat", "早上再通知");
  await f.check();
  const [notice] = f.matter().wakes;
  expect(notice).toMatchObject({ at: 500, text: "更新了项目说明，补充安装步骤。\n\n[查看这次改动](https://github.com/a/b/compare/" + original + "..." + second + ")" });
  await f.core.tick();
  expect(f.deliver).not.toHaveBeenCalled();
  f.time(500);
  await f.core.tick();
  expect(f.deliver.mock.calls[0]?.[1].split("\n")[0]).toBe("提交作者（已核实 1/1 条） Jiarui05");
  expect(f.matter().watches[0]?.baselineSha).toBe(second);
});

it("recovers a recorded chat receipt across transfer and restart without resending", async () => {
  const f = fixture();
  await f.check();
  f.deliver.mockImplementationOnce(key => { f.receipts.set(key, 100); return false; });
  await f.core.tick();
  const transfer = f.core.exportTransfer("bot", { kind: "matter", id: f.matter().id });
  expect(transfer).toMatchObject({ matter: { wakes: [], watches: [{ baselineSha: second }] } });
  f.restart();
  f.access(false);
  f.time(11_000);
  await f.core.tick();
  expect(f.deliver).toHaveBeenCalledTimes(1);
  expect(f.matter()).toMatchObject({ wakes: [], watches: [{ baselineSha: second }] });
});

it("labels an existing queued branch notification whose evidence predates attribution", async () => {
  const f = fixture();
  const current = f.matter();
  const [watch] = current.watches;
  const normalized = { ...watch!, githubMode: "commits" as const, baselineSha: original };
  const key = branchWakeKey(normalized, second, current.version);
  f.core.apply("bot", "original-chat", { matterId: current.id, eventId: key, reason: "旧版跟进",
    watches: [normalized], wakes: [{ key, requires: [normalized], at: 100, text: "更新了分支。" }] });
  await f.core.tick();
  expect(f.deliver.mock.calls[0]?.[1].split("\n")[0]).toBe("提交作者无法核实（核实范围未知）");
  expect(f.matter().watches[0]?.baselineSha).toBe(second);
});
