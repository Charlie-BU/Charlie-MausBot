import { describe, expect, it, vi } from "vitest";
import type { ProactiveMatter, ProactiveWatch } from "../shared/proactive-v2.ts";
import { chatFollowup } from "./followup-chat.ts";
import { effectiveCommitBranch, effectiveGithubMode, legacyBranchBaseline } from "./followup-github-watch.ts";
import { proactiveWatchKey } from "./host/proactive-v2.ts";

const repo = "example/project";
const watch: ProactiveWatch = { source: "github", repository: repo, ref: "main", principal: "person", account: "me" };
const fullSha = "b".repeat(40);
function matter(overrides: Partial<ProactiveMatter> = {}): ProactiveMatter {
  return { id: "m", botId: "b", threadId: "t", version: 1, status: "active", createdAt: 1, updatedAt: 3,
    title: "默认分支的改动提醒", summary: "从当前提交 4b9c574 起算。", evidence: [], trace: [], watches: [watch], wakes: [], ...overrides };
}

describe("GitHub follow-up compatibility", () => {
  it("recognizes a bare repository, named CI goal, and SHA-pinned or workflow selector", () => {
    expect(effectiveGithubMode(watch)).toBe("commits");
    expect(effectiveGithubMode(watch, { title: "跟进 Actions", summary: "" })).toBe("actions");
    expect(effectiveGithubMode(watch, { title: "跟进 CI 构建结果", summary: "有新的提交" })).toBe("actions");
    expect(effectiveGithubMode({ ...watch, ref: "4b9c574" })).toBe("actions");
    expect(effectiveGithubMode({ ...watch, ref: "4b9c574" }, { title: "跟进仓库", summary: "从当前提交 4b9c574 起算。" })).toBe("commits");
    expect(effectiveGithubMode({ ...watch, workflow: "build" }, matter())).toBe("actions");
    const evidence = [{ source: "github", url: "https://github.com/example/project/actions/runs/12", id: "r", text: "", at: 2 }];
    expect(effectiveGithubMode(watch, { title: "status", summary: "", evidence })).toBe("actions");
    expect(effectiveGithubMode(watch, matter({ evidence }))).toBe("commits");
  });
  it("keeps legacy and Actions keys, while commit tracking has an independent identity across baseline changes", () => {
    const key = proactiveWatchKey(watch);
    expect(proactiveWatchKey({ ...watch, githubMode: "actions" })).toBe(key);
    const commitKey = proactiveWatchKey({ ...watch, githubMode: "commits" });
    expect(commitKey).not.toBe(key);
    expect(proactiveWatchKey({ ...watch, githubMode: "commits", baselineSha: fullSha })).toBe(commitKey);
  });
  it("recovers the manually reported position ahead of an original starting SHA", () => {
    expect(legacyBranchBaseline(matter(), watch)).toBe("4b9c574");
    const trace = [{ eventId: "chat-edit", kind: "updated" as const, detail: "我已把 `8705b22` 记为本次补报的位置，避免重复提醒。", at: 2 }];
    expect(legacyBranchBaseline(matter({ trace }), watch)).toBe("8705b22");
    expect(legacyBranchBaseline(matter({ trace, watches: [watch, { ...watch, repository: "different/repo" }] }), watch)).toBeUndefined();
    expect(legacyBranchBaseline(matter({ summary: "讨论过 8705b22" }), watch)).toBeUndefined();
  });
  it("distinguishes a legacy baseline in ref from a branch explicitly named like a SHA", () => {
    const pinned = { ...watch, ref: "4b9c574" };
    expect(effectiveCommitBranch(pinned)).toBeUndefined();
    expect(legacyBranchBaseline(matter({ watches: [pinned], summary: "" }), pinned)).toBe("4b9c574");
    expect(effectiveCommitBranch({ ...pinned, githubMode: "commits" })).toBe("4b9c574");
  });
});

function chat(saved: ProactiveMatter[] = []) {
  const accounts = vi.fn(async () => ["me"]);
  const resolveBranch = vi.fn(async () => ({ branch: "main", head: fullSha }));
  const apply = vi.fn(() => matter());
  const deps = { eligible: () => true, principal: () => "person", accounts, resolveBranch, apply, reopen: vi.fn(() => matter()),
    list: () => saved, preferences: () => "", setPreferences: () => {} };
  const call = (fields: object = {}) => chatFollowup(deps, "b", "t", "turn", {
    action: "save", key: "repository", title: "跟进仓库", summary: "跟进更新",
    watches: [{ source: "github", repository: repo }], ...fields,
  });
  return { call, apply, accounts, resolveBranch };
}

describe("GitHub chat registration", () => {
  it("captures the actual default branch HEAD before the tool reports success", async () => {
    const { call, accounts, apply, resolveBranch } = chat();
    await call();
    expect(accounts).toHaveBeenCalledWith("b", "t", "github", "commits");
    expect(resolveBranch).toHaveBeenCalledWith("b", "t", expect.objectContaining({ repository: repo, account: "me", principal: "person" }));
    expect(apply).toHaveBeenCalledWith("b", "t", expect.objectContaining({ watches: [{ ...watch, githubMode: "commits", baselineSha: fullSha }] }));
  });
  it("does not save an unverified baseline or accept a model-supplied one", async () => {
    const { call, apply, resolveBranch } = chat();
    resolveBranch.mockResolvedValue({ branch: "main", head: "1111111" });
    await expect(call()).rejects.toThrow("verify");
    await expect(call({ watches: [{ source: "github", repository: repo, baselineSha: fullSha }] })).rejects.toThrow();
    expect(apply).not.toHaveBeenCalled();
  });
  it("preserves an edited historical selector and its cursor identity", async () => {
    const { call, apply, resolveBranch } = chat([matter()]);
    await call({ matterId: "m", expectedVersion: 1, watches: [{ source: "github", repository: repo, ref: "main", githubMode: "commits" }] });
    expect(resolveBranch).not.toHaveBeenCalled();
    expect(apply).toHaveBeenCalledWith("b", "t", expect.objectContaining({ watches: [watch] }));
  });
  it("keeps separate selectors when adding Actions to a historical branch follow before its first review", async () => {
    const { call, apply } = chat([matter()]);
    await call({ matterId: "m", expectedVersion: 1, watches: [
      { source: "github", repository: repo, ref: "main", githubMode: "commits" },
      { source: "github", repository: repo, ref: "main", githubMode: "actions" },
    ] });
    expect(apply).toHaveBeenCalledWith("b", "t", expect.objectContaining({ watches: [
      { ...watch, githubMode: "commits", baselineSha: "4b9c574" }, { ...watch, githubMode: "actions" },
    ] }));
  });
  it("registers explicit Actions without looking up a branch SHA", async () => {
    const { call, apply, resolveBranch, accounts } = chat();
    await call({ watches: [{ source: "github", repository: repo, githubMode: "actions", workflow: "build" }] });
    expect(resolveBranch).not.toHaveBeenCalled();
    expect(accounts).toHaveBeenCalledWith("b", "t", "github", "actions");
    expect(apply).toHaveBeenCalledWith("b", "t", expect.objectContaining({ watches: [expect.objectContaining({ githubMode: "actions", workflow: "build" })] }));
  });
});
