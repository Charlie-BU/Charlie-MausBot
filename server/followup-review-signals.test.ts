import { afterEach, expect, it, vi } from "vitest";
import type { ProactiveMatter } from "../shared/proactive-v2.ts";
import { createFollowupReview, reviewPrompt } from "./followup-review.ts";

afterEach(() => vi.useRealTimers());

it("coalesces source signals and wakes only the matching bot and account", async () => {
  vi.useFakeTimers();
  const createdAt = Date.now() - 60_000;
  const matters: ProactiveMatter[] = [["sales","team"],["sales","other"],["design","team"]].map(([botId, account]) => ({
    botId: botId!, threadId: "private", id: account!, version: 1, status: "active",
    title: "Travel", summary: "", createdAt, updatedAt: createdAt, evidence: [], trace: [], wakes: [],
    watches: [{ source: "gmail", account }],
  }));
  const reads: string[][] = [];
  const service = createFollowupReview({
    bots: () => ["sales","design"], list: bot => matters.filter(m => m.botId === bot),
    get: (bot,id) => matters.find(m => m.botId === bot && m.id === id) ?? null,
    eligible: () => true, accounts: async () => ["team","other"],
    read: async (matter,watch) => { reads.push([matter.botId, watch.account!]); return []; },
    cursor: () => createdAt, recordCheck: () => {}, setCursor: () => {}, preferences: () => "",
    apply: () => { throw Error("unexpected update"); }, generate: async () => { throw Error("unexpected model call"); },
  });
  try {
    service.start();
    await vi.advanceTimersByTimeAsync(5);
    expect(reads).toHaveLength(3);
    reads.length = 0;
    service.sourceChanged("sales","gmail","team");
    service.sourceChanged("sales","gmail","team");
    service.sourceChanged("design","gmail","unrelated");
    await vi.advanceTimersByTimeAsync(2000);
    expect(reads).toEqual([["sales","team"]]);
  } finally { service.stop(); }
});

it("reports only actual deliveries as messages the person has already seen", () => {
  const matter: ProactiveMatter = {
    botId: "build", threadId: "private", id: "release", version: 2, status: "active",
    title: "Release", summary: "Choose whether to retry", createdAt: 10, updatedAt: 20, evidence: [], wakes: [], watches: [],
    trace: [
      { at: 10, eventId: "sent", kind: "delivered", detail: "Packaging failed. Retry?" },
      { at: 20, eventId: "linked", kind: "updated", detail: "Matched a recovery message, pending review" },
    ],
  };
  const prompt = reviewPrompt(matter, [], 21);
  expect(prompt).toContain("Packaging failed. Retry?");
  expect(prompt).not.toContain("Matched a recovery message");
  expect(prompt).toContain("drop resolved or superseded history");
});

it("retries unavailable existing watches without losing their window and keeps ignored changes quiet", async () => {
  let now = 100_000;
  let cursor = 50_000;
  const matter: ProactiveMatter = {
    botId: "owner", threadId: "private", id: "existing", version: 1, status: "active",
    title: "Approval", summary: "Watch for a decision", createdAt: cursor, updatedAt: cursor, evidence: [], trace: [], wakes: [],
    watches: [{ source: "gmail", account: "work" }],
  };
  const recorded = vi.fn();
  const outcome = vi.fn();
  const read = vi.fn().mockRejectedValueOnce(new Error("temporary provider failure")).mockResolvedValue([{
    source: "gmail", id: "minor", account: "work", object: "ticket", at: 75_000, text: "Routine receipt",
  }]);
  const generate = vi.fn().mockResolvedValue(JSON.stringify({ action: "ignore", evidence: [], reason: "Routine receipt" }));
  const apply = vi.fn(() => { throw Error("Ignored evidence cannot create an update"); });
  const reviewer = createFollowupReview({
    bots: () => [matter.botId], list: () => [matter], get: () => matter, eligible: () => true,
    accounts: async () => ["work"], outcome, read, generate, apply, now: () => now, cursor: () => cursor,
    recordCheck: recorded, setCursor: (_bot, _id, _watch, through) => { cursor = through; }, preferences: () => "",
  });
  const signal = new AbortController().signal;
  await reviewer.review(signal);
  expect(recorded.mock.lastCall?.[3]).toMatchObject({ status: "unavailable" });
  expect(cursor).toBe(50_000);
  now = recorded.mock.lastCall?.[3].retryAt - 1;
  await reviewer.review(signal);
  expect(read).toHaveBeenCalledTimes(1);
  now += 1;
  await reviewer.review(signal);
  expect(read.mock.lastCall?.[2]).toBe(50_000);
  expect(outcome.mock.calls.map(call => call.slice(1))).toEqual([[expect.any(String), false], [outcome.mock.calls[0]?.[1], true]]);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
  expect(cursor).toBe(now);
  expect(recorded.mock.lastCall?.[3]).toMatchObject({ status: "checked" });
});

it("logs only the stage, source, HTTP status and a generated correlation ID", async () => {
  const { FollowupReadError, logFollowupFailure } = await import("./followup-diagnostics.ts");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    logFollowupFailure("gmail", "review", new FollowupReadError("read", "Sensitive message, credential and account", 503));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe("[followups] check unavailable");
    expect(JSON.parse(String(warn.mock.calls[0]?.[1]))).toEqual({
      source: "gmail", stage: "read", status: 503, attempt: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  } finally {
    warn.mockRestore();
  }
});

it("accepts review decisions with summaries up to storage limit and advances the cursor", async () => {
  const now = 200_000;
  let cursor = 100_000;
  let matter: ProactiveMatter = {
    botId: "owner", threadId: "private", id: "inbox", version: 1, status: "active",
    title: "Important mail", summary: "x".repeat(3100), createdAt: cursor, updatedAt: cursor, evidence: [], trace: [], wakes: [],
    watches: [{ source: "gmail", account: "work" }],
  };
  const longSummary = "summary ".repeat(600).trim();
  const longMessage = "update ".repeat(320).trim();
  const recorded = vi.fn();
  const apply = vi.fn((_bot, _thread, change) => {
    matter = { ...matter, version: matter.version + 1, summary: change.summary ?? matter.summary };
    return matter;
  });
  const reviewer = createFollowupReview({
    bots: () => [matter.botId], list: () => [matter], get: () => matter, eligible: () => true,
    accounts: async () => ["work"],
    read: async () => [{ source: "gmail", id: "msg-1", account: "work", object: "thr-1", at: 150_000, text: "Domain expires soon" }],
    generate: async () => JSON.stringify({ action: "notify", evidence: [0], reason: "Domain expiration alert", summary: longSummary, message: longMessage }),
    apply, now: () => now, cursor: () => cursor,
    recordCheck: recorded, setCursor: (_bot, _id, _watch, through) => { cursor = through; }, preferences: () => "",
  });
  await reviewer.review(new AbortController().signal);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0]?.[2]).toMatchObject({ summary: longSummary });
  expect(cursor).toBe(now);
  expect(recorded.mock.lastCall?.[3]).toMatchObject({ status: "checked" });
});
