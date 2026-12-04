import { describe, expect, it, vi } from "vitest";
import { createFollowupObservations, readFollowupWindow, type ObservationWindow } from "./followup-observations.ts";
import type { AppConfig } from "./config.ts";
import { relayMcp } from "./composio.ts";
import { startFakeConnectedApps } from "./testing/fake-connected-apps.ts";

const at = Date.parse("2026-12-04T12:00:00Z");
const window: ObservationWindow = { since: at - 3600_000, until: at, repositories: [] };
const timestamp = new Date(at).toISOString();

describe("private follow-up observations", () => {
  it("retains attempt-specific evidence and changes identity on runner assignment, even with the same sha and updated_at", async () => {
    let assigned = false;
    const read = vi.fn(async (name, args) => {
      if (name.includes("WORKFLOW_RUNS_FOR")) return { workflow_runs: [{ id: 17, run_attempt: 2, head_sha: "f".repeat(40), status: "in_progress", updated_at: timestamp }] };
      if (name.includes("ARTIFACTS")) return { artifacts: [{ name: "installer-windows", expired: false }] };
      return { jobs: [{ name: "macOS", runner_name: args.attempt_number === 2 && assigned ? "macOS-15" : "", steps: [], status: "queued" }] };
    });
    const inspect = () => readFollowupWindow("github", "account-1", { ...window, repositories: ["my/repo"] }, read);
    const [first] = await inspect();
    expect(first?.url).toBe("https://github.com/my/repo/actions/runs/17");
    expect(JSON.parse(first!.text)).toMatchObject({ attempts: [{ attempt: 1 }, { attempt: 2 }], artifacts: [{ name: "installer-windows" }] });
    expect((await inspect())[0]?.id).toBe(first?.id);
    assigned = true;
    expect((await inspect())[0]?.id).not.toBe(first?.id);
    const forOtherAccount = await readFollowupWindow("github", "another", { ...window, repositories: ["my/repo"] }, read);
    expect(forOtherAccount[0]?.id).not.toBe((await inspect())[0]?.id);
  });

  it("rechecks a waiting job at meaningful age thresholds and reads dependencies at the exact commit", async () => {
    const sha = "b".repeat(40);
    const created = new Date(at - 29 * 60_000).toISOString();
    const read = vi.fn(async (slug, args) => {
      if (slug.includes("WORKFLOW_RUNS_FOR")) return { workflow_runs: [{ id: 20, run_attempt: 1,
        path: ".github/workflows/build.yml", head_sha: sha, updated_at: created, status: "in_progress" }] };
      if (slug.includes("CONTENT")) {
        expect(args.ref).toBe(sha);
        return { encoding: "base64", content: Buffer.from("jobs:\n  publish:\n    needs: [mac, win]").toString("base64") };
      }
      if (slug.includes("ARTIFACTS")) return { artifacts: [] };
      return { jobs: [{ id: 22, name: "mac", status: "queued", created_at: created }] };
    });
    const check = async (minutes: number) => (await readFollowupWindow("github", "mine", { ...window, until: at + minutes * 60_000, repositories: ["org/repo"] }, read))[0]!;
    const initial = await check(0);
    const late = await check(1);
    expect(late.id).not.toBe(initial.id);
    expect((await check(2)).id).toBe(late.id);
    expect(JSON.parse(late.text)).toMatchObject({ dependencies: [{ job: "publish", needs: ["mac","win"] }],
      attempts: [{ jobs: [{ queuedAtLeastMinutes: 30 }] }] });
  });

  it("rejects a truncated GitHub page instead of advancing its cursor", async () => {
    const read = async () => ({ workflow_runs: [], total_count: 2 });
    await expect(readFollowupWindow("github", "mine", { ...window, repositories: ["org/repo"] }, read)).rejects.toThrow("Incomplete GitHub pagination");
  });

  it("follows the exact mail thread after the original discovery query stops matching", async () => {
    const read = vi.fn(async (slug,args) => {
      if (!slug.includes("THREAD_ID")) throw new Error("unexpected tool");
      expect(args).toEqual({ user_id: "me", thread_id: "refund" });
      return { messages: [{ messageId: "final", threadId: "refund", messageTimestamp: timestamp,
        subject: "Decision", snippet: "Approved." }] };
    });
    const results = await readFollowupWindow("gmail","me",{ ...window, object:"refund", query:"is:unread" },
      read, slug => slug.includes("THREAD_ID"));
    expect(results.map(r => r.text)).toEqual([expect.stringContaining("Approved.")]);
  });

  it("sees a cancellation tombstone for a known calendar object after its old title disappears", async () => {
    const read = vi.fn(async (slug, args) => {
      if (slug.includes("LIST_CALENDARS")) return { items: [{ id:"work", selected:true, accessRole:"owner" }] };
      expect(args).not.toHaveProperty("q");
      return { items: ["wanted","unrelated"].map(id => ({ id, status:"cancelled", updated:timestamp })) };
    });
    const results = await readFollowupWindow("googlecalendar", "me", { ...window, object:"work/wanted", query:"old title" }, read);
    expect(results.map(r => r.object)).toEqual(["work/wanted"]);
  });

  it("reads a moved event by modification time, including a cancellation without a start time", async () => {
    const read = vi.fn(async (slug, args) => {
      if (slug.includes("LIST_CALENDARS")) return { items: [{ id: "work", selected: true, accessRole: "owner", summary: "Work" }] };
      expect(args.updatedMin).toBe(new Date(window.since).toISOString());
      expect(args.q).toBe("Review");
      return { items: [{ id: "review", status: "cancelled", updated: timestamp, etag: "2" }] };
    });
    const [event] = await readFollowupWindow("googlecalendar", "work", { ...window, query: "Review" }, read);
    expect(event).toMatchObject({ object: "work/review", at });
    expect(JSON.parse(event!.text).status).toBe("cancelled");
  });

  it("refuses truncated evidence windows on a repeated token", async () => {
    const read = vi.fn(async () => ({ messages: [], nextPageToken: "loop" }));
    await expect(readFollowupWindow("gmail", "me", window, read)).rejects.toThrow("pagination");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("discards observations when the bound principal changes while a source is replying", async () => {
    const broker = await startFakeConnectedApps();
    let token = broker.token;
    try {
      broker.accounts.gmail = [{ id: "mine", status: "ACTIVE" }];
      const source = createFollowupObservations({
        cfg: {} as AppConfig, bot: () => ({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["mine"] } } }),
        access: () => ({ as: { url: broker.url, token } }),
        relay: async (...args) => {
          const response = await relayMcp(...args);
          if (broker.calls.length) token = "reconnected-as-someone-else";
          return response;
        },
      });
      await expect(source.poll("bot", { ...window, mail: true, accounts: ["mine"] })).rejects.toThrow("grant changed");
    } finally { await broker.close(); }
  });

  it("pins the allowed Gmail account on the broker wire, rechecks grants and returns no cross-account evidence", async () => {
    const broker = await startFakeConnectedApps();
    let revoked = false;
    try {
      broker.accounts.gmail = [{ id: "mine", status: "ACTIVE" }, { id: "other", status: "ACTIVE" }];
      broker.emails.push({ messageId: "refund", threadId: "orders", messageTimestamp: timestamp, subject: "Refund status update", snippet: "See your order status.", messageText: "Your request is under review; the decision is pending." });
      const source = createFollowupObservations({
        cfg: {} as AppConfig, bot: () => ({ connectorScopes: { apps: { gmail: "read" }, accounts: { gmail: ["mine"] } } }),
        access: () => revoked ? null : { as: { url: broker.url, token: broker.token } },
      });
      expect(await source.accounts("bot", "gmail")).toEqual(["mine"]);
      const one = { ...window, mail: true, accounts: ["mine"], query: "from:apple.example" };
      expect((await source.poll("bot", one))[0]).toMatchObject({ source: "gmail", account: "mine", object: "orders", text: expect.stringContaining("decision is pending") });
      expect(broker.calls[0]?.item.account).toBe("mine");
      expect(broker.calls[0]?.arguments).toMatchObject({ query: expect.stringContaining("from:apple.example") });
      await expect(source.poll("bot", { ...one, accounts: ["other"] })).rejects.toThrow("unavailable");
      revoked = true;
      await expect(source.poll("bot", one)).rejects.toThrow("unavailable");
      expect(broker.calls.map(call => call.item.account)).toEqual(["mine", "mine"]);
    } finally { await broker.close(); }
  });
});
