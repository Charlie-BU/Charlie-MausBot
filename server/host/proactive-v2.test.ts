import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProactiveV2, proactiveWatchKey, type ProactiveV2 } from "./proactive-v2.ts";
import type { ProactiveChange, ProactiveWake } from "../../shared/proactive-v2.ts";

import { createFollowupReview } from "../followup-review.ts";

const cleanup: Array<() => void> = [];
afterEach(() => { while (cleanup.length) cleanup.pop()!(); });
function fixture(extra: Partial<Parameters<typeof createProactiveV2>[0]> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "omb-proactive-"));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const botIds = ["alpha", "beta"];
  let time = 100;
  const deliver = vi.fn<Parameters<typeof createProactiveV2>[0]["deliver"]>(() => true);
  const onError = vi.fn();
  function boot() {
    const core = createProactiveV2({ dataDir, botIds: () => botIds, deliver, now: () => time, onError, ...extra });
    cleanup.push(core.stop);
    return core;
  }
  const core = boot();
  return { core, boot, dataDir, botIds, deliver, onError, time: (at: number) => { time = at; } };
}
const change = (eventId: string, fields: Partial<ProactiveChange> = {}): ProactiveChange => ({
  eventId, reason: "The booked ticket includes a departure time.", title: "Flight to Chengdu", ...fields,
});
const wake = (key: string, at: number, expiresAt?: number): ProactiveWake => ({ key, at, text: key, expiresAt });
const add = (core: ProactiveV2, fields: Partial<ProactiveChange> = {}) => core.apply("alpha", "private:alpha", change("ticket/1", fields));

describe("bot-private proactive follow-ups", () => {
  it("migrates existing reminder rows without inferring terminal intent", async () => {
    const f = fixture();
    const legacy = add(f.core, { wakes: [wake("legacy", 120)] });
    f.core.stop();
    const directory = join(f.dataDir, "proactive-v2");
    const db = new DatabaseSync(join(directory, readdirSync(directory)[0]!));
    try { db.exec("ALTER TABLE matters DROP COLUMN completeOnDelivery"); }
    finally { db.close(); }
    const restarted = f.boot();
    f.time(120);
    await restarted.tick();
    expect(restarted.get("alpha", legacy.id)).toMatchObject({ status: "active", wakes: [],
      trace: [{ kind: "created" }, { kind: "delivered" }] });
  });

  it("completes only an opted-in reminder after a successful retry and reopens the same history", async () => {
    const f = fixture();
    f.deliver.mockReturnValueOnce(false);
    const fields = { completeOnDelivery: true, wakes: [wake("buy-yogurt", 120)] };
    const a = add(f.core, fields);
    const legacy = f.core.apply("alpha", a.threadId, change("legacy", { wakes: [wake("old-reminder", 121)] }));
    const ongoing = f.core.apply("alpha", a.threadId, change("ongoing", {
      ...fields, wakes: [wake("watch-reminder", 121)], watches: [{ source: "github", repository: "acme/app" }],
    }));
    f.time(120);
    await f.core.tick();
    expect(f.core.get("alpha", a.id)?.status).toBe("active");
    expect(f.core.get("alpha", ongoing.id)?.status).toBe("active");
    f.core.stop();
    const restarted = f.boot();
    f.time(10_120);
    await restarted.tick();
    expect(restarted.get("alpha", legacy.id)?.status).toBe("active");
    const completed = restarted.get("alpha", a.id)!;
    expect(completed.status).toBe("completed");
    expect(completed.trace.map(t => t.kind)).toEqual(["created", "deferred", "delivered", "completed"]);
    expect(() => restarted.reopen("alpha", "other-thread", a.id, completed.version, "reopen")).toThrow("not found");
    expect(() => restarted.reopen("alpha", a.threadId, a.id, a.version, "reopen")).toThrow("changed");
    const reopen = () => restarted.reopen("alpha", a.threadId, a.id, completed.version, "reopen");
    const reopened = reopen();
    expect(reopen()).toEqual(reopened);
    expect(reopened).toMatchObject({ id: a.id, status: "active", wakes: [] });
    expect(reopened.trace.map(t => t.kind)).toEqual([...completed.trace.map(t => t.kind), "resumed"]);
    restarted.apply("alpha", a.threadId, change("reschedule", { matterId: a.id, expectedVersion: reopened.version, ...fields }));
    await restarted.tick();
    expect(restarted.get("alpha", a.id)?.status).toBe("active");
    expect(f.deliver.mock.calls.filter(([, matter]) => matter.id === a.id)).toHaveLength(2);
  });

  it("does not complete on expiry, withheld delivery or a concurrent change to ongoing work", async () => {
    let release!: (allowed: boolean) => void;
    const authorize = new Promise<boolean>(resolve => { release = resolve; });
    const f = fixture({ authorize: () => authorize, validDestination: (_bot, matter) => matter.title !== "Withheld" });
    const pure = { completeOnDelivery: true };
    const expired = add(f.core, { ...pure, wakes: [wake("expired", 110, 120)] });
    const withheld = f.core.apply("alpha", expired.threadId, change("withheld", { ...pure, title: "Withheld", wakes: [wake("withheld", 120)] }));
    const pending = f.core.apply("alpha", expired.threadId, change("pending", {
      ...pure, wakes: [{ ...wake("waiting", 120), requires: [{ source: "github" }] }],
    }));
    f.time(120);
    const inFlight = f.core.tick();
    f.core.apply("alpha", pending.threadId, change("new-work", {
      matterId: pending.id, expectedVersion: pending.version, summary: "There is more work after this reminder.",
    }));
    release(true);
    await inFlight;
    expect(f.deliver).not.toHaveBeenCalled();
    await f.core.tick();
    expect(f.deliver).toHaveBeenCalledTimes(1);
    expect(f.core.list("alpha").every(m => m.status === "active")).toBe(true);
    expect(f.core.get("alpha", expired.id)?.trace.at(-1)?.kind).toBe("expired");
    expect(f.core.get("alpha", withheld.id)?.trace.at(-1)?.kind).toBe("withheld");
  });

  it("deletes a matter during delivery authorization and blocks stale work after restart", async () => {
    let authorizeDelivery!: (allowed: boolean) => void;
    const gate = new Promise<boolean>(resolve => { authorizeDelivery = resolve; });
    const authorize = vi.fn(() => gate);
    const f = fixture({ authorize });
    const watch = { source: "github", repository: "acme/app", account: "private" } as const;
    const fields = { watches: [watch], wakes: [{ ...wake("deleted", 120), requires: [watch] }] };
    const a = add(f.core, fields);
    const key = proactiveWatchKey(watch);
    f.core.setCursor("alpha", a.id, key, 100);
    f.core.recordCheck("alpha", a.id, key, { at: 100, status: "checked", detail: "Read successfully" });
    const kept = f.core.apply("alpha", a.threadId, change("keep", { wakes: [wake("kept", 125)] }));
    f.time(120);
    const ticking = f.core.tick();
    expect(authorize).toHaveBeenCalledTimes(1);
    f.core.deleteMatter("alpha", a.id, a.version);
    authorizeDelivery(true);
    await ticking;
    expect(f.deliver).not.toHaveBeenCalled();
    f.core.stop();
    const restarted = f.boot();
    expect(restarted.get("alpha", a.id)).toBeNull();
    expect(restarted.cursor("alpha", a.id, key)).toBeNull();
    expect(restarted.hasWatches("alpha", () => true)).toBe(false);
    expect(() => add(restarted, fields)).toThrow("not found");
    expect(() => restarted.apply("alpha", a.threadId, change("late-review", { matterId: a.id, expectedVersion: a.version }))).toThrow("not found");
    expect(restarted.list("alpha")).toEqual([kept]);
    expect(restarted.nextWakeAt()).toBe(125);
    f.time(125);
    await restarted.tick();
    expect(f.deliver.mock.calls.map(([, , item]) => item.key)).toEqual(["kept"]);
  });

  it("keeps unrelated bots physically separate and isolates threads, replay IDs, and stale decisions", () => {
    const f = fixture();
    const evidence = { source: "gmail:work", id: "notice/1", text: "alpha-only-suspension" };
    const a = add(f.core, { evidence: [evidence] });
    const b = f.core.apply("beta", "private:beta", change("ticket/1", { summary: "beta-only-receipt" }));
    expect(f.core.get("beta", a.id)).toBeNull();
    expect(f.core.list("beta").map(item => item.id)).toEqual([b.id]);
    expect(() => f.core.apply("beta", "private:alpha", change("other", { matterId: a.id }))).toThrow("not found");
    expect(() => f.core.apply("alpha", "other-thread", change("other", { matterId: a.id }))).toThrow("not found");
    const update = change("refund-check", { matterId: a.id, expectedVersion: 1, evidence: [evidence, { ...evidence, id: "notice/2", text: "Unconfirmed refund" }] });
    f.core.apply("alpha", a.threadId, update);
    expect(f.core.apply("alpha", a.threadId, update)).toMatchObject({ version: 2, evidence: [{ id: "notice/1" }, { id: "notice/2" }] });
    expect(() => f.core.apply("alpha", a.threadId, { ...update, eventId: "stale" })).toThrow("has changed");
    expect(f.core.list("alpha")[0]!.trace.map(t => t.eventId)).toEqual(["ticket/1", "refund-check"]);
    f.core.stop();
    const directory = join(f.dataDir, "proactive-v2");
    const files = readdirSync(directory).map(file => readFileSync(join(directory, file)));
    expect(files).toHaveLength(2);
    expect(files.filter(file => file.includes("alpha-only-suspension"))).toHaveLength(1);
    expect(files.filter(file => file.includes("beta-only-receipt"))).toHaveLength(1);
    expect(files.some(file => file.includes("alpha-only-suspension") && file.includes("beta-only-receipt"))).toBe(false);
  });

  it("sends a packing reminder, replaces the departure time, and cancels the rest on arrival", () => {
    const f = fixture();
    const a = add(f.core, { wakes: [wake("pack", 120, 190), wake("leave", 200, 250)] });
    expect(f.core.nextWakeAt()).toBe(120);
    f.time(120); f.core.tick(); f.core.tick();
    expect(f.deliver.mock.calls.map(([, , wake]) => wake.key)).toEqual(["pack"]);
    f.core.apply("alpha", a.threadId, change("cab-delayed", { matterId: a.id, wakes: [wake("pack", 120), wake("leave", 225, 250)] }));
    expect(f.core.nextWakeAt()).toBe(225);
    f.time(200); f.core.tick();
    expect(f.deliver).toHaveBeenCalledTimes(1);
    f.core.setStatus("alpha", a.id, "completed", "Already at the airport");
    f.time(230); f.core.tick();
    expect(f.core.get("alpha", a.id)?.trace.map(t => t.kind)).toEqual(["created", "delivered", "updated", "completed"]);
    expect(f.core.nextWakeAt()).toBeNull();
  });

  it("retains replay-safe delivery across an ambiguous receipt and host restart", () => {
    const f = fixture();
    const visible = new Set<string>();
    f.deliver.mockImplementation((_botId, _matter, _wake, id) => {
      const first = !visible.has(id);
      visible.add(id);
      if (first) throw new Error("chat written, acknowledgement interrupted");
      return true;
    });
    const a = add(f.core, { wakes: [wake("leave", 200, 20_000)] });
    f.time(210); f.core.tick();
    expect(f.onError).toHaveBeenCalledTimes(1);
    expect(f.core.nextWakeAt()).toBe(10_210);
    f.core.stop();
    const restarted = f.boot();
    f.time(10_210); restarted.tick();
    expect(f.deliver).toHaveBeenCalledTimes(2);
    expect(visible.size).toBe(1);
    expect(restarted.get("alpha", a.id)?.trace.map(t => t.kind)).toEqual(["created", "deferred", "delivered"]);
    expect(restarted.nextWakeAt()).toBeNull();
  });

  it("suppresses stale reminders after a long sleep and a stopped bot's outstanding delivery", () => {
    const f = fixture();
    const a = add(f.core, { wakes: [wake("board", 110, 160), wake("later", 400)] });
    f.time(350); f.core.tick();
    expect(f.deliver).not.toHaveBeenCalled();
    expect(f.core.get("alpha", a.id)?.trace.at(-1)?.kind).toBe("expired");
    f.core.setStatus("alpha", a.id, "stopped");
    expect(() => f.core.apply("alpha", a.threadId, change("stale-email", { matterId: a.id, wakes: [wake("again", 400)] }))).toThrow("closed");
    f.time(500); f.core.tick();
    expect(f.deliver).not.toHaveBeenCalled();
  });

  it("keeps quiet evidence, allows a final report, and clears active watches on completion", () => {
    const f = fixture();
    const a = add(f.core, { watches: [{ source: "github", repository: "acme/app" }], wakes: [wake("check", 120)] });
    f.core.apply("alpha", a.threadId, change("run/2", { matterId: a.id, evidence: [{ source: "github", id: "job/mac", text: "queued" }] }));
    expect(f.deliver).not.toHaveBeenCalled();
    f.core.apply("alpha", a.threadId, change("published", { matterId: a.id, status: "completed", wakes: [wake("done", 100)] }));
    f.core.tick();
    expect(f.deliver.mock.calls.map(([, , wake]) => wake.text)).toEqual(["done"]);
    expect(f.core.get("alpha", a.id)).toMatchObject({ status: "completed", wakes: [], watches: [] });
  });

  it("completes immediately and delivers the result once when quiet hours end, even after restart", async () => {
    const f = fixture({ authorize: async () => true });
    const watch = { source: "github" as const, repository: "acme/widget", account: "work" };
    const matter = add(f.core, { title: "CI build result", watches: [watch], wakes: [wake("obsolete", 150)] });
    const due = 500;
    const review = createFollowupReview({
      bots: () => ["alpha"], list: id => f.core.list(id), get: f.core.get, apply: f.core.apply,
      cursor: f.core.cursor, setCursor: f.core.setCursor, recordCheck: f.core.recordCheck,
      now: () => 100, eligible: () => true, accounts: async () => ["work"],
      preferences: () => "Report the result after quiet hours.",
      read: async () => [{ object: "run", id: "success", source: "github", account: "work", at: 100, text: "Build succeeded" }],
      generate: async () => JSON.stringify({ action: "complete", evidence: [0], reason: "Build succeeded",
        summary: "Published", message: "The build succeeded.", notifyAt: new Date(due).toISOString() }),
    });
    await review.review(new AbortController().signal);
    expect(f.core.get("alpha", matter.id)).toMatchObject({ status: "completed", watches: [], wakes: [{ at: due }] });
    f.core.stop();
    const restarted = f.boot();
    f.time(due - 1);
    await restarted.tick();
    expect(f.deliver).not.toHaveBeenCalled();
    f.time(due);
    await restarted.tick();
    await restarted.tick();
    expect(f.deliver.mock.calls.map(([, , wake]) => wake.text)).toEqual(["The build succeeded."]);
  });

  it("rejects invalid evidence links and duplicate stages without changing the pending schedule", () => {
    const f = fixture();
    const a = add(f.core, { wakes: [wake("pack", 120)] });
    for (const fields of [
      { evidence: [{ source: "gmail", id: "click", text: "claim", url: "javascript:alert(1)" }] },
      { wakes: [wake("leave", 200), wake("leave", 201)] },
      { wakes: [wake("leave", 200, 199)] },
    ]) {
      expect(() => f.core.apply("alpha", a.threadId, change("invalid", { matterId: a.id, ...fields }))).toThrow("Invalid");
    }
    expect(f.core.nextWakeAt()).toBe(120);
    expect(f.core.get("alpha", a.id)?.version).toBe(1);
  });

  it("retains only cursors belonging to current watches, across retries, versions and restarts", () => {
    const f = fixture();
    const watch = { source: "github" as const, repository: "acme/app", account: "work" };
    const key = proactiveWatchKey(watch);
    const a = add(f.core, { watches: [watch] });
    f.core.setCursor("alpha", a.id, key, 21);
    f.core.setCursor("alpha", a.id, key, 20);
    expect(f.core.cursor("beta", a.id, key)).toBeNull();
    f.core.stop();
    const restarted = f.boot();
    expect(restarted.cursor("alpha", a.id, key)).toBe(21);
    restarted.apply("alpha", a.threadId, change("switch-account", { matterId: a.id, watches: [{ ...watch, account: "personal" }] }));
    restarted.setCursor("alpha", a.id, key, 24);
    expect(restarted.cursor("alpha", a.id, key)).toBeNull();
    expect(() => restarted.setStatus("alpha", a.id, "stopped", undefined, a.version)).toThrow("has changed");
  });

  it("updates visible health and records only outage/recovery transitions without invalidating the planner", () => {
    const f = fixture();
    const watch = { source: "github" as const, repository: "acme/app" };
    const a = add(f.core, { watches: [watch] });
    const key = proactiveWatchKey(watch);
    for (const [at, status] of [[101, "checked"], [102, "unavailable"], [103, "unavailable"], [104, "checked"]] as const) {
      f.core.recordCheck("alpha", a.id, key, { at, status, detail: status });
    }
    f.core.recordCheck("alpha", a.id, key, { at: 100, status: "unavailable", detail: "stale failure" });
    expect(f.core.get("alpha", a.id)).toMatchObject({
      version: a.version, checks: [{ status: "checked", at: 104 }], trace: [{ kind: "created" }, { kind: "unavailable" }, { kind: "recovered" }],
    });
    f.core.apply("alpha", a.threadId, change("remove-watch", { matterId: a.id, watches: [] }));
    expect(f.core.get("alpha", a.id)?.checks).toEqual([]);
  });

  it("moves private drafts, preferences, traces and cursors only into their own conversation, retaining newer destination work", () => {
    const f = fixture(), target = fixture();
    const watch = { source: "gmail" as const, query: "from:support" };
    const key = proactiveWatchKey(watch);
    const a = add(f.core, { draft: "Cost estimate", watches: [watch], wakes: [wake("deliver", 101), wake("later", 5000)] });
    f.core.setCursor("alpha", a.id, key, 104);
    f.core.setPreferences("alpha", a.threadId, "Only final results");
    f.core.recordCheck("alpha", a.id, key, { at: 101, status: "checked", detail: "No new emails" });
    f.time(102); f.core.tick();
    const accepts = (thread: string) => thread === a.threadId;
    for (const part of f.core.transferKeys("alpha")) {
      const input = f.core.exportTransfer("alpha", part);
      expect(() => target.core.importTransfer("beta", input, accepts)).toThrow("another conversation");
      expect(() => target.core.importTransfer("alpha", input, () => false)).toThrow("another conversation");
      target.core.importTransfer("alpha", input, accepts);
      target.core.importTransfer("alpha", input, accepts);
    }
    expect(target.core.get("alpha", a.id)).toEqual(f.core.get("alpha", a.id));
    expect(target.core.preferences("alpha", a.threadId)).toBe("Only final results");
    expect(target.core.preferences("alpha", "another")).toBe("");
    expect(target.core.cursor("alpha", a.id, key)).toBe(104);
    const src = f.core.exportTransfer("alpha", { kind: "matter", id: a.id });
    target.core.apply("alpha", a.threadId, change("new", { matterId: a.id, draft: "Revised estimate" }));
    target.core.importTransfer("alpha", src, accepts);
    expect(target.core.get("alpha", a.id)?.draft).toBe("Revised estimate");
    expect(target.core.nextWakeAt()).toBe(5000);
    target.core.deleteThread("alpha", a.threadId);
    expect(target.core.transferKeys("alpha")).toEqual([]);
  });

  it("keeps deferred wake times, new destination checks and discovery cursors when a transfer is replayed", async () => {
    const source = fixture(), target = fixture();
    source.deliver.mockReturnValue(false);
    const watch = { source: "gmail" as const, account: "work" };
    const key = proactiveWatchKey(watch);
    const matter = add(source.core, { watches: [watch], wakes: [wake("notice", 100)] });
    await source.core.tick();
    source.core.setDiscoveryCursor("alpha", "empty-thread", key, 122);
    const snapshots = source.core.transferKeys("alpha").map(part => source.core.exportTransfer("alpha", part));
    for (const snapshot of snapshots) target.core.importTransfer("alpha", snapshot, () => true);
    expect(target.core.nextWakeAt()).toBe(10_100);
    expect(target.core.discoveryCursor("alpha", "empty-thread", key)).toBe(122);
    target.core.recordCheck("alpha", matter.id, key, { at: 210, status: "checked", detail: "No new messages" });
    target.core.setCursor("alpha", matter.id, key, 212);
    target.core.setDiscoveryCursor("alpha", "empty-thread", key, 215);
    for (const snapshot of snapshots) target.core.importTransfer("alpha", snapshot, () => true);
    expect(target.core.cursor("alpha", matter.id, key)).toBe(212);
    expect(target.core.discoveryCursor("alpha", "empty-thread", key)).toBe(215);
    expect(target.core.get("alpha", matter.id)?.checks?.[0]?.at).toBe(210);
    source.core.setCursor("alpha", matter.id, key, 305);
    source.core.recordCheck("alpha", matter.id, key, { at: 300, status: "unavailable", detail: "Offline" });
    target.core.importTransfer("alpha", source.core.exportTransfer("alpha", { kind: "matter", id: matter.id }), () => true);
    expect(target.core.get("alpha", matter.id)?.checks?.[0]?.at).toBe(300);
    expect(target.core.cursor("alpha", matter.id, key)).toBe(305);
    source.core.setOwner("alpha", false);
    source.core.stop();
    const restarted = source.boot();
    expect(restarted.nextWakeAt()).toBeNull();
    expect(() => restarted.apply("alpha", matter.threadId, change("after"))).toThrow("other home");
    expect(restarted.get("alpha", matter.id)?.draft).toBe(matter.draft);
    restarted.setOwner("alpha", true);
    expect(restarted.nextWakeAt()).toBe(10_100);
  });

  it("carries a committed chat receipt and automatic completion into a transfer", async () => {
    const source = fixture({ deliveredAt: () => 105 }), target = fixture();
    const matter = add(source.core, { completeOnDelivery: true, wakes: [wake("remind", 100)] });
    const snapshot = source.core.exportTransfer("alpha", { kind: "matter", id: matter.id });
    target.core.importTransfer("alpha", snapshot, () => true);
    await target.core.tick();
    expect(target.deliver).not.toHaveBeenCalled();
    expect(target.core.get("alpha", matter.id)).toMatchObject({ status: "completed", wakes: [],
      trace: [{ kind: "created" }, { kind: "delivered", at: 105 }, { kind: "completed", at: 105 }] });
  });

  it("rechecks source authority on a completed matter and withholds a revoked notification", async () => {
    const authorize = vi.fn(async () => false);
    const f = fixture({ authorize });
    const watch = { source: "gmail" as const, account: "work", query: "suspension" };
    const a = add(f.core, { watches: [watch] });
    f.core.apply("alpha", a.threadId, change("notice", { matterId: a.id, status: "completed", wakes: [{ ...wake("update-final", 100), requires: [watch] }] }));
    await f.core.tick();
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(f.deliver).not.toHaveBeenCalled();
    expect(f.core.get("alpha", a.id)).toMatchObject({ watches: [], wakes: [], trace: [{}, {}, { kind: "withheld" }] });
  });

  it("cancels a pending authorization when the person revises the draft, reminder or attention preferences", async () => {
    let finish!: (allowed: boolean) => void;
    const f = fixture({ authorize: () => new Promise(resolve => { finish = resolve; }) });
    const watch = { source: "gmail" as const, account: "personal", query: "receipt" };
    const a = add(f.core, { watches: [watch], draft: "Original", wakes: [{ ...wake("update-status", 100), requires: [watch] }, wake("pack", 300)] });
    const inflight = f.core.tick();
    f.core.apply("alpha", a.threadId, change("edit", { matterId: a.id, expectedVersion: a.version, draft: "My revised draft" }));
    finish(true); await inflight;
    expect(f.deliver).not.toHaveBeenCalled();
    const inflightAgain = f.core.tick();
    f.core.setPreferences("alpha", a.threadId, "Only final outcomes");
    finish(true); await inflightAgain;
    expect(f.core.get("alpha", a.id)).toMatchObject({ draft: "My revised draft", wakes: [{ key: "pack" }] });
    expect(f.deliver).not.toHaveBeenCalled();
    f.time(300); await f.core.tick();
    expect(f.deliver.mock.calls.map(([, , reminder]) => reminder.key)).toEqual(["pack"]);
  });

  it("checks destination visibility again after a pending authorization and refuses an expired delivery", async () => {
    let valid = true, finish!: (allowed: boolean) => void;
    const f = fixture({ validDestination: () => valid, authorize: () => new Promise(resolve => { finish = resolve; }) });
    const watch = { source: "gmail" as const, account: "personal", query: "receipt" };
    const a = add(f.core, { watches: [watch], wakes: [{ ...wake("update", 100, 150), requires: [watch] }] });
    const flight = f.core.tick();
    valid = false; f.time(160); finish(true); await flight;
    expect(f.deliver).not.toHaveBeenCalled();
    expect(f.core.get("alpha", a.id)?.trace.at(-1)?.kind).toBe("withheld");
  });

  it("forgets deleted conversations and bot data without touching another bot", () => {
    const f = fixture();
    const a = add(f.core);
    f.core.apply("beta", "private:beta", change("other"));
    f.core.deleteThread("alpha", a.threadId);
    expect(f.core.get("alpha", a.id)).toBeNull();
    f.botIds.shift(); f.core.deleteBot("alpha");
    expect(() => f.core.list("alpha")).toThrow("Bot not found");
    expect(readdirSync(join(f.dataDir, "proactive-v2"))).toHaveLength(1);
    expect(f.core.list("beta")).toHaveLength(1);
  });
});
