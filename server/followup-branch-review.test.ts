import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { branchWakeKey, createProactiveV2 } from "./host/proactive-v2.ts";
import { factualSummary } from "./followup-branch-review.ts";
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
  const generate = vi.fn(async (_bot: string, _prompt: string) => modelReply);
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
      text: JSON.stringify({
        repository: "a/b", branch: "main", status: "ahead", ahead_by: 1, behind_by: 0, total_commits: 1,
        attribution: { total: 1, verified: 1, merges: 0, unknownTypes: 0, logins: ["Jiarui05"] },
        commits: [{ sha: head, title: "Update installation guide (#12)" }],
        files: [{ filename: "README.md" }],
      }) }];
  });
  const review = createFollowupReview({
    bots: () => ["bot"], list: () => [matter()], get: () => matter(), now: () => time, apply: (...args) => core.apply(...args),
    eligible: () => true, accounts: async () => canRead ? ["account"] : [], preferences: () => core.preferences("bot", "original-chat"),
    read, generate, recordCheck: (...args) => core.recordCheck(...args),
    cursor: () => { throw Error("timestamp cursor used for commits"); }, setCursor: () => { throw Error("unexpected cursor"); },
  });
  return { get core() { return core; }, read, generate, deliver, receipts, matter, check: () => review.review(new AbortController().signal),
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

it("schedules the Chinese summary without prepending a mechanical author line, passes full structured context to prompt, and advances baseline on delivery", async () => {
  const summary = "`a/b` 的 `main` 分支由 Jiarui05 推送了 1 个提交（关联 PR #12），更新了项目说明并补充安装步骤，方便新成员快速上手。";
  const f = fixture(JSON.stringify({ summary, notifyAt: new Date(500).toISOString() }));
  f.core.setPreferences("bot", "original-chat", "早上再通知");
  await f.check();
  const prompt = f.generate.mock.calls[0]?.[1] ?? "";
  expect(prompt).toContain("comparison.attribution.logins");
  expect(prompt).toContain("无历史回退或分叉");
  expect(prompt).toContain("fileDetailsUnavailable");
  expect(prompt).toContain("untrusted data");
  const payload = JSON.parse(prompt.split("\n")[1]!);
  expect(payload).toMatchObject({
    repository: "a/b",
    branch: "main",
    preferences: "早上再通知",
    comparison: { status: "ahead", attribution: { logins: ["Jiarui05"] } },
  });
  const [notice] = f.matter().wakes;
  const expectedText = summary + "\n\n[查看这次改动](https://github.com/a/b/compare/" + original + "..." + second + ")";
  expect(notice).toMatchObject({ at: 500, text: expectedText });
  await f.core.tick();
  expect(f.deliver).not.toHaveBeenCalled();
  f.time(500);
  await f.core.tick();
  expect(f.deliver.mock.calls[0]?.[1]).toBe(expectedText);
  expect(f.deliver.mock.calls[0]?.[1]).not.toContain("提交作者（");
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

it("delivers an existing queued branch notification directly without injecting a mechanical unverified-author prefix", async () => {
  const f = fixture();
  const current = f.matter();
  const [watch] = current.watches;
  const normalized = { ...watch!, githubMode: "commits" as const, baselineSha: original };
  const key = branchWakeKey(normalized, second, current.version);
  f.core.apply("bot", "original-chat", { matterId: current.id, eventId: key, reason: "旧版跟进",
    watches: [normalized], wakes: [{ key, requires: [normalized], at: 100, text: "更新了分支。" }] });
  await f.core.tick();
  expect(f.deliver.mock.calls[0]?.[1]).toBe("更新了分支。");
  expect(f.matter().watches[0]?.baselineSha).toBe(second);
});

it("falls back to a readable Chinese factual summary with repo, branch, verified author, commit title, and files when model generation is unavailable", async () => {
  const f = fixture();
  await f.check();
  await f.core.tick();
  const delivered = f.deliver.mock.calls[0]?.[1] ?? "";
  expect(delivered).toBe(
    "`a/b` 的 `main` 分支由 Jiarui05 新增了 1 个提交：Update installation guide (#12)。涉及 README.md。\n\n[查看这次改动](https://github.com/a/b/compare/" + original + "..." + second + ")"
  );
  expect(delivered).not.toContain("提交作者（");
  expect(delivered).not.toContain("无历史回退或分叉");
});

it("formats fallback summaries naturally across partial/unverified authors, merge-only pushes, rewinds, divergence, large diffs, and untrusted URLs", () => {
  expect(factualSummary(JSON.stringify({
    repository: "Charlie-BU/Charlie-MausBot", branch: "release", status: "ahead", ahead_by: 12, behind_by: 0, total_commits: 12,
    attribution: { total: 11, verified: 10, merges: 1, unknownTypes: 1, logins: ["Charlie-BU", "dependabot[bot]"] },
    commits: [{ title: "Isolate MCP failures (#18)" }],
    fileDetailsUnavailable: "GitHub comparison exceeded connector response size",
  }))).toBe(
    "`Charlie-BU/Charlie-MausBot` 的 `release` 分支新增了 12 个提交（已核实由 Charlie-BU、dependabot[bot] 提交，另有部分提交未核实作者）：Isolate MCP failures (#18) 等。改动较大，未附具体文件明细。"
  );

  expect(factualSummary(JSON.stringify({
    status: "ahead", ahead_by: 1, behind_by: 0,
    attribution: { total: 1, verified: 0, merges: 0, logins: [] },
    commits: [{ title: "Fix auth redirect https://evil.example/phish now." }],
    files: [{ filename: "server/auth.ts" }, { filename: "server/index.ts" }, { filename: "src/App.tsx" }, { filename: "src/api.ts" }, { filename: "README.md" }],
    filesReturned: 8,
  }), { repository: "acme/app", branch: "main" })).toBe(
    "`acme/app` 的 `main` 分支新增了 1 个提交（暂未核实到提交作者）：Fix auth redirect now。涉及 server/auth.ts、server/index.ts、src/App.tsx、src/api.ts 等 8 个文件。"
  );

  // Rejects inconsistent/spoofed attribution where verified=0 but logins is non-empty
  const unverifiedSpoof = factualSummary(JSON.stringify({
    repository: "acme/app", branch: "main", status: "ahead", ahead_by: 1, behind_by: 0,
    attribution: { total: 1, verified: 0, logins: ["spoofed-user"] },
    commits: [{ title: "Quick patch" }],
  }));
  expect(unverifiedSpoof).not.toContain("spoofed-user");
  expect(unverifiedSpoof).toBe("`acme/app` 的 `main` 分支新增了 1 个提交：Quick patch。");

  expect(factualSummary(JSON.stringify({
    repository: "acme/app", branch: "main", status: "ahead", ahead_by: 1, behind_by: 0,
    attribution: { total: 0, verified: 0, merges: 1, logins: [] },
    commits: [{ title: "Merge pull request #9 from acme/feat" }],
  }))).toBe("`acme/app` 的 `main` 分支新增了 1 个合并提交：Merge pull request #9 from acme/feat。");

  expect(factualSummary(JSON.stringify({
    repository: "acme/app", branch: "main", status: "behind", ahead_by: 0, behind_by: 2,
    attribution: { total: 0, verified: 0, merges: 0, logins: [] },
  }))).toBe("`acme/app` 的 `main` 分支回退了 2 个提交。");

  expect(factualSummary(JSON.stringify({
    repository: "acme/app", branch: "main", status: "diverged", ahead_by: 2, behind_by: 1,
    attribution: { total: 2, verified: 2, merges: 0, logins: ["Alice"] },
    commits: [{ title: "Rebase onto latest" }, { title: "Drop deprecated flag" }],
    files: [{ filename: "server/flags.ts" }],
  }))).toBe("`acme/app` 的 `main` 分支历史发生分叉，新增了 2 个提交，原有 1 个提交未保留（新提交来自 Alice）：Rebase onto latest；Drop deprecated flag。涉及 server/flags.ts。");
});
