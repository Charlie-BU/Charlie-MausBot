import { describe, expect, it, vi } from "vitest";
import { createFollowupObservations, readFollowupWindow, type ObservationWindow } from "./followup-observations.ts";
import type { AppConfig } from "./config.ts";
import { relayMcp } from "./composio.ts";
import { forgetProjectAuthConfigs, projectAuthConfigs } from "./composio-project.ts";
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

describe("self-hosted follow-up with a scoped project key", () => {
  it.each(["gmail", "github", "googlecalendar"] as const)("reads %s through the same user's Session when project inventory is unavailable", async (app) => {
    const cfg: AppConfig = { composio: { apiKey: `ak_followup_${app}`, userId: "owner", sessionId: `trs_followup_${app}` } };
    const origin = "http://127.0.0.1:9876";
    vi.stubEnv("OMB_COMPOSIO_API", origin + "/api/v3.1");
    let inventoryBlocked = false;
    let authTimeout = false;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let connected = true;
    let failRead = false;
    let toolRefusal = false;
    let sessionUser = "owner";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("x-api-key")).toBe(cfg.composio!.apiKey);
      const url = new URL(input);
      if (url.pathname.endsWith("/auth_configs")) {
        if (authTimeout) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        return Response.json({ items: [{ id: "ac_fixture", toolkit: { slug: app }, is_enabled_for_tool_router: true }] });
      }
      if (url.pathname.endsWith("/" + cfg.composio!.sessionId)) {
        return Response.json({ session_id: cfg.composio!.sessionId, mcp: { type: "http", url: origin + "/mcp" },
          config: { user_id: sessionUser, multi_account: { enable: true }, auth_configs: { [app]: "ac_fixture" } } });
      }
      if (url.pathname.endsWith("/connected_accounts")) {
        expect(url.searchParams.get("user_ids")).toBe("owner");
        return inventoryBlocked ? Response.json({ message: "Scoped key cannot list project accounts" }, { status: 403 }) :
          Response.json({ items: [{ id: "mine", status: "ACTIVE", user_id: "owner", toolkit: { slug: app } }] });
      }
      if (url.pathname.endsWith("/toolkits")) {
        expect([null, app]).toContain(url.searchParams.get("toolkits"));
        if (!inventoryBlocked) return Response.json({ items: [] });
        return Response.json({ items: [
          { slug: app, connected_account: { id: "foreign", status: "ACTIVE", user_id: "someone-else" } },
          { slug: app, connected_account: { id: "unknown-status" } },
          ...(connected ? [{ slug: app, connected_account: { id: "mine", status: "ACTIVE", user_id: "owner" } }] : []),
        ] });
      }
      expect(url.pathname).toBe("/mcp");
      const { id, method, params } = JSON.parse(String(init?.body));
      if (method === "initialize") return Response.json({ jsonrpc: "2.0", id, result: {} });
      if (method === "notifications/initialized") return new Response(null, { status: 202 });
      const [item] = params.arguments.tools;
      expect(item.account).toBe("mine");
      const slug: string = item.tool_slug;
      calls.push(slug);
      if (failRead) return new Response(null, { status: 503 });
      if (toolRefusal) return Response.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({
        successful: true, data: { results: [{ tool_slug: slug, response: { successful: false, error: "Private upstream reason", data: { status_code: 403 } } }] },
      }) }] } });
      const data = slug === "GMAIL_FETCH_EMAILS" ? { messages: [{ messageId: "mail", threadId: "thread", messageTimestamp: timestamp }] } :
        slug === "GOOGLECALENDAR_LIST_CALENDARS" ? { items: [{ id: "primary", primary: true }] } :
        slug === "GOOGLECALENDAR_EVENTS_LIST" ? { items: [{ id: "meeting", updated: timestamp }] } :
        slug === "GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY" ? { workflow_runs: [{ id: 17, run_attempt: 1, status: "completed", updated_at: timestamp }] } :
        slug === "GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS" ? { artifacts: [] } : { jobs: [] };
      return Response.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify({
        successful: true, data: { results: [{ tool_slug: slug, response: { successful: true, data } }] },
      }) }] } });
    });
    try {
      const reader = createFollowupObservations({ cfg, bot: () => ({}), access: () => ({}) });
      const input = { ...window, accounts: ["mine"], principal: reader.principal("bot", app),
        mail: app === "gmail", calendar: app === "googlecalendar", repositories: app === "github" ? ["org/repo"] : [] };
      const key = cfg.composio!.apiKey!;
      expect((await projectAuthConfigs(key)).configs).toEqual({ [app]: "ac_fixture" });
      authTimeout = true;
      forgetProjectAuthConfigs(key);
      expect(await reader.poll("bot", input)).toEqual([expect.objectContaining({ source: app, account: "mine" })]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("The operation was aborted due to timeout"));
      expect(await projectAuthConfigs(key)).toMatchObject({ configs: { [app]: "ac_fixture" }, readError: expect.stringContaining("timeout") });
      calls.length = 0;
      inventoryBlocked = true;
      expect(await reader.accounts("bot", app)).toEqual(["mine"]);
      await expect(reader.poll("bot", { ...input, accounts: ["foreign"] })).rejects.toThrow("Observation account unavailable");
      expect(calls).toEqual([]);
      failRead = true;
      await expect(reader.poll("bot", input)).rejects.toMatchObject({ stage: "read", status: 503 });
      failRead = false;
      toolRefusal = true;
      await expect(reader.poll("bot", input)).rejects.toMatchObject({ stage: "tool-answer", status: 403 });
      toolRefusal = false;
      expect(await reader.poll("bot", input)).toEqual([expect.objectContaining({ source: app, account: "mine", principal: input.principal })]);
      sessionUser = "someone-else";
      await expect(reader.poll("bot", input)).rejects.toThrow("Session user could not be verified");
      sessionUser = "owner";
      connected = false;
      await expect(reader.poll("bot", input)).rejects.toThrow("Observation account unavailable");
    } finally {
      warn.mockRestore();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});
