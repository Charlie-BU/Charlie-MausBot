import { describe, expect, it, vi } from "vitest";
import { ShortenedAnswerError } from "./connected-reads.ts";
import type { AppConfig } from "./config.ts";
import { GITHUB_COMPARE_TOOL } from "./followup-github-branch.ts";
import { createFollowupObservations, readFollowupWindow } from "./followup-observations.ts";
import { GITHUB_TOOLS } from "./share-github-repo.ts";

const base = "4b9c574".padEnd(40, "0");
const head = "8705b22".padEnd(40, "1");
const target = { owner: "example", repo: "project" };
const branch = "feature/12-04";
const ref = { name: branch, commit: { sha: head } };
const win = { since: 10_000, until: 20_000, repositories: ["example/project"] };
const comparison = {
  status: "ahead", total_commits: 1, ahead_by: 1, behind_by: 0, base_commit: { sha: base },
  commits: [{ sha: head, commit: { message: "Document the release\n\nAn extended body" } }],
  files: [{ filename: "changes.md", status: "added", additions: 7, deletions: 0, patch: "intentionally omitted" }],
};
describe("GitHub branch observations", () => {
  it("resolves the actual default branch and installs a silent full-sha baseline using no Actions tools", async () => {
    const read = vi.fn(async (slug: string) => {
      if (slug === GITHUB_TOOLS.repository) return { details: { default_branch: branch } };
      if (slug === GITHUB_TOOLS.branch) return { response_data: ref };
      throw new Error(slug);
    });
    const load = (baseline?: string) => readFollowupWindow("github", "a", { ...win, commitBranch: { baseline } }, read);
    const [first] = await load();
    expect(first).toMatchObject({ branchName: branch, branchHead: head, url: "https://github.com/example/project/commit/" + head });
    expect(first).not.toHaveProperty("branchBase");
    expect(await load(head)).toEqual([first]);
    expect(read.mock.calls.map(([slug]) => slug)).toEqual([GITHUB_TOOLS.repository, GITHUB_TOOLS.branch, GITHUB_TOOLS.repository, GITHUB_TOOLS.branch]);
  });

  it("pins comparisons to two immutable SHAs and summarizes commits and files without exposing the patch", async () => {
    const read = vi.fn(async (slug: string, args: Record<string, unknown>) => {
      if (slug === GITHUB_TOOLS.branch) {
        expect(args).toEqual({ ...target, branch });
        return ref;
      }
      expect(slug).toBe(GITHUB_COMPARE_TOOL);
      expect(args).toEqual({ ...target, basehead: base.slice(0, 7) + "..." + head, page: 1, per_page: 10 });
      return { data: comparison };
    });
    const load = (until: number) => readFollowupWindow("github", "mine", { ...win, until, commitBranch: { branch, baseline: base.slice(0, 7) } }, read);
    const [change] = await load(win.until);
    expect(change).toMatchObject({ branchHead: head, branchBase: base, at: win.until, url: "https://github.com/example/project/compare/" + base + "..." + head });
    expect(JSON.parse(change!.text)).toMatchObject({ total_commits: 1, commits: [{ title: "Document the release" }], files: [{ filename: "changes.md", additions: 7 }] });
    expect(change!.text).not.toContain("intentionally omitted");
    expect((await load(win.until + 100))[0]!.id).toBe(change!.id);
  });

  it("distinguishes a rewind from a new commit and rejects inconsistent or truncated evidence", async () => {
    const load = (response: unknown) => readFollowupWindow("github", "mine", { ...win, commitBranch: { branch, baseline: base } }, async slug => slug === GITHUB_TOOLS.branch ? ref : response);
    const [rewind] = await load({ ...comparison, status: "behind", ahead_by: 0, behind_by: 2, total_commits: 0, commits: [], files: [] });
    expect(rewind).toMatchObject({ branchBase: base, branchHead: head });
    expect(JSON.parse(rewind!.text)).toMatchObject({ status: "behind", behind_by: 2 });
    await expect(load({ ...comparison, commits: [] })).rejects.toThrow("Incomplete GitHub");
    await expect(load({ ...comparison, base_commit: { sha: head } })).rejects.toThrow("comparison base");
    await expect(load({ ...comparison, commits: [{ sha: base, commit: { message: "stale" } }] })).rejects.toThrow("comparison head");
  });

  it("still reports a verified branch movement if the first comparison page exceeds the connector size limit", async () => {
    const read = vi.fn(async (slug: string, args: Record<string, unknown>) => {
      if (slug === GITHUB_TOOLS.branch) return { ...ref, commit: { sha: head, commit: { message: "Large change" } } };
      expect(slug).toBe(GITHUB_COMPARE_TOOL);
      if (args.page === 1) throw new ShortenedAnswerError("Composio returned a preview");
      expect(args).toMatchObject({ page: 2, per_page: 1, basehead: base + "..." + head });
      return { ...comparison, commits: [], files: undefined };
    });
    const [entry] = await readFollowupWindow("github", "mine", { ...win, commitBranch: { branch, baseline: base } }, read);
    expect(entry).toMatchObject({ branchBase: base, branchHead: head });
    const evidence = JSON.parse(entry!.text);
    expect(evidence).toMatchObject({ total_commits: 1, commits: [{ sha: head, title: "Large change" }], fileDetailsUnavailable: expect.any(String) });
    expect(evidence).not.toHaveProperty("files");
  });

  it("authorizes only the selected mode's exact reads for the bound account and principal", () => {
    const source = createFollowupObservations({
      cfg: {} as AppConfig, access: () => ({ as: { url: "https://unused.example", token: "private-test-principal" } }),
      bot: () => ({ connectorScopes: { apps: { github: "read" }, accounts: { github: ["mine"] } },
        connectorTools: { github: { tools: [GITHUB_TOOLS.branch, GITHUB_COMPARE_TOOL] } } }),
    });
    const principal = source.principal("bot", "github");
    expect(principal).toBeTruthy();
    expect(source.permitsAll("bot", "github", "mine", [], principal, "commits")).toBe(true);
    expect(source.permitsAll("bot", "github", "other", [], principal, "commits")).toBe(false);
    expect(source.permitsAll("bot", "github", "mine", [], "other-principal", "commits")).toBe(false);
    expect(source.permitsAll("bot", "github", "mine", [GITHUB_TOOLS.repository], principal, "commits")).toBe(false);
    expect(source.permitsAll("bot", "github", "mine", [], principal, "actions")).toBe(false);
  });
});
