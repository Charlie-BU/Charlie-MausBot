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
});
