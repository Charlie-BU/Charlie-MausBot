import { expect, it, vi } from "vitest";
import type { ProactiveMatter } from "../shared/proactive-v2.ts";
import type { FollowupObservation } from "./followup-observations.ts";
import { checkFollowupRerun } from "./followup-github-action.ts";

const watch = { source: "github" as const, repository: "example/release", account: "mine", principal: "user" };
const url = "https://github.com/example/release/actions/runs/1";
const data = (conclusion: string, attempt = 1) => JSON.stringify({
  repository: watch.repository, workflow: "build",
  sha: "abc", status: "completed", conclusion, attempts: [{ attempt, jobs: [{ id: 77, name: "mac", status: "completed", conclusion }] }]
});
const matter = {
  id: "m", botId: "b", threadId: "t", title: "build", summary: "Mac failed", status: "active", version: 1,
  createdAt: 1, updatedAt: 2, evidence: [{ id: "1", source: "github", url, text: data("failure"), requires: [watch], at: 1 }],
  wakes: [], watches: [watch], trace: []
} satisfies ProactiveMatter;
const observation = (conclusion: string, attempt: number) => ({
  id: "1", source: "github", object: "example/release/actions/runs/1",
  account: "mine", url, text: data(conclusion, attempt), at: 2
} satisfies FollowupObservation);
const call = { slug: "GITHUB_RE_RUN_A_JOB_FROM_A_WORKFLOW_RUN", account: "mine", arguments: { owner: "example", repo: "release", job_id: 77 } };

it("re-reads the exact source on every accepted CI proposal and rejects a recovered or superseded attempt", async () => {
  const poll = vi.fn().mockResolvedValueOnce([observation("failure", 1)]).mockResolvedValueOnce([observation("success", 1)])
    .mockResolvedValueOnce([observation("failure", 2)]).mockResolvedValueOnce([observation("failure", 1),
    { ...observation("success", 1), object: "example/release/actions/runs/2", url: url.slice(0, -1) + "2" }]);
  expect(await checkFollowupRerun(call, [matter], poll)).toBeUndefined();
  expect(await checkFollowupRerun(call, [matter], poll)).toMatch(/changed/);
  expect(await checkFollowupRerun(call, [matter], poll)).toMatch(/changed/);
  expect(await checkFollowupRerun(call, [matter], poll)).toMatch(/newer/);
  expect(await checkFollowupRerun({ ...call, account: "another" }, [matter], poll)).toMatch(/account/);
  expect(poll).toHaveBeenCalledTimes(4);
  expect(poll).toHaveBeenCalledWith(watch, "abc");
});
