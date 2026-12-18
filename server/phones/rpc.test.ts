// The device kind's MCP entry: tools/list follows the phone's apps and the bot's grant, a call becomes a job that a
// scripted phone leases and answers, location bridges through host.locate, and a send goes to the phone with no card of
// OpenMausBot's own.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isOutboundTool } from "../../shared/outbound.ts";
import { PHONE_INTERNAL_LOCATION_TOOL, PHONE_TOOL_NAMES, phoneToolCapability } from "../../shared/phone-apps.ts";
import { flushDecisionLog, readDecisions } from "../decision-log.ts";
import { AGENTS_NODE_FLAG, SPAWNED_PROXIES } from "../proxy-paths.ts";
import type { BotRecord } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createPhoneHost } from "./host.ts";
import { PHONE_INSTRUCTIONS, PHONE_NO_PHONE_TEXT, PHONE_PLACE_PROMPT } from "./instructions.ts";
import { PHONE_JOB_TIMEOUT_MS, PHONE_SEND_TIMEOUT_MS, PhoneJobs, type PhoneJobDelivery, type PhoneJobOutcome } from "./jobs.ts";
import { PhoneRegistry, type PhoneRegistration } from "./registry.ts";
import { phoneRpc, type PhoneRpcDeps, type PhoneToolsList } from "./rpc.ts";
import type { PhoneToolResult } from "./tools.ts";

const OWNER = "owner";
const IPHONE = "companion:iphone";
const PIXEL = "companion:pixel";
const TURN = { botId: "chief", threadId: "thread-1", generation: "gen-1" };
const RANGE = { from: "2026-10-24T00:00:00+05:30", to: "2026-10-25T00:00:00+05:30" };
const NOT_OWNER_TEXT = "This conversation can't use a phone: only the owner's own turns can.";

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) { await flushDecisionLog(dir); await removeTempDir(dir); }
});

const bot = (fields: Partial<BotRecord>) => ({ id: "chief", name: "MausBot", color: "teal", ...fields }) as BotRecord;
const chief = bot({ chiefOfStaff: true });
const registration = (name: string, capabilities: PhoneRegistration["capabilities"], platform: "ios" | "android" = "ios"): PhoneRegistration =>
  ({ installId: `install-${name.replace(/\W+/g, "-")}`, name, platform, appVersion: "1.6.0", timeZone: "Asia/Kolkata", capabilities });
const call = (name: string, args: Record<string, unknown> = {}) => ({ method: "tools/call", params: { name, arguments: args } });
const text = (result: PhoneToolsList | PhoneToolResult) => (result as PhoneToolResult).content[0]!.text;

function harness(options: { bot?: () => BotRecord | null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "omb-phone-rpc-"));
  dirs.push(dir);
  const clock = { now: 1_800_000_000_000 };
  const registry = new PhoneRegistry(join(dir, "phones.json"), () => clock.now);
  const jobs = new PhoneJobs();
  const state = { owner: OWNER as string | null, inRoom: false };
  const messages: Array<{ threadId: string; message: Record<string, unknown> }> = [];
  const host = createPhoneHost({
    registry, jobs, dataDir: dir,
    bot: (id) => (id === TURN.botId ? (options.bot?.() ?? chief) : undefined),
    turnOwner: () => state.owner,
    inRoom: () => state.inRoom,
    appendMessage: (threadId, message) => { messages.push({ threadId, message }); },
    active: () => true,
  });
  let checks = 0;
  const handle = (body: unknown) => host.handle(body, TURN, () => { checks++; });
  const rows = async () => { await flushDecisionLog(dir); return readDecisions(dir, 200); };
  return { dir, clock, registry, jobs, state, messages, host, handle, rows, checks: () => checks };
}

async function answerNext(jobs: PhoneJobs, key: string, answer: (job: PhoneJobDelivery) => PhoneJobOutcome): Promise<PhoneJobDelivery> {
  const job = await jobs.poll(key);
  if (!job) throw new Error("no job reached the phone");
  expect(jobs.lease(key, job.id)).toBe(true);
  jobs.complete(key, job.id, answer(job));
  return job;
}

describe("phone MCP host", () => {
  it("tools/list shows what the bot may run on the paired phone", async () => {
    const h = harness();
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    h.registry.register("companion:guest", "someone-else", registration("Guest Pixel", { alarms: "full", messages: "send" }, "android"));
    const listed = await h.handle({ method: "tools/list" }) as PhoneToolsList;
    const names = listed.tools.map((tool) => tool.name);
    expect(names).toEqual(PHONE_TOOL_NAMES.filter((name) => phoneToolCapability(name) === "calendar"));
    expect(names.every((name) => name.startsWith("PHONE_"))).toBe(true);
    expect(listed.instructions).toBe(PHONE_INSTRUCTIONS);
    expect(h.checks()).toBe(1);
    const off = bot({ name: "Scout", phoneApps: {} });
    const scout = harness({ bot: () => off });
    scout.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    expect((await scout.handle({ method: "tools/list" }) as PhoneToolsList).tools).toEqual([]);
    expect(scout.host.mounts(off, OWNER)).toBe(false);
    expect(scout.host.integration(off, OWNER, () => "tok", "http://127.0.0.1:1")).toBeNull();
    expect(scout.host.mounts(bot({ name: "Scout" }), OWNER)).toBe(true);
    expect(h.host.mounts(chief, OWNER)).toBe(true);
    expect(h.host.mounts(chief, "someone-else")).toBe(true);
    expect(h.host.mounts(bot({ phoneApps: { messages: "write" } }), OWNER)).toBe(false);
    expect(h.host.integration(chief, OWNER, () => "turn-token", "http://127.0.0.1:1")).toEqual({
      command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "device"],
      env: { ...AGENTS_NODE_FLAG, OMB_MCP_TOKEN_DEVICE: "turn-token", OMB_HARNESS_URL: "http://127.0.0.1:1" },
    });
    expect(h.host.prompt(chief, OWNER)).toContain("Omkar's iPhone is an iPhone; this bot may use: Calendar.");
    expect(h.host.prompt(chief, OWNER)).not.toContain("Guest Pixel");
    for (const place of ["phone", "computer", "unattended"] as const) {
      expect(h.host.parts(chief, OWNER, place)).toEqual([
        { id: "device", label: "Phone", text: h.host.prompt(chief, OWNER) },
        { id: "device-place", label: "Where the person is", text: PHONE_PLACE_PROMPT[place] },
      ]);
    }
    expect(Object.values(PHONE_PLACE_PROMPT).some((text) => h.host.prompt(chief, OWNER).includes(text))).toBe(false);
    expect(h.host.parts(chief, null, "phone")).toEqual([{ id: "device", label: "Phone", text: "" }, { id: "device-place", label: "Where the person is", text: "" }]);
    expect(h.host.parts(off, OWNER, "computer").map((part) => part.text)).toEqual(["", ""]);
    expect(h.host.toolListing()?.phone.map((tool) => tool.name)).toEqual([...PHONE_TOOL_NAMES]);
    const rows = await h.rows();
    expect(rows.filter((row) => row.decision === "auto-approved").map((row) => row.tool)).toEqual(names);
    expect(rows[0]).toMatchObject({ threadId: TURN.threadId, botId: "chief", botName: "MausBot", source: "connector-scope", rule: "scope:phone:calendar" });
  });

  it("location-only phone skips spawning an empty MCP server while keeping prompt visibility and bridging get_user_location", async () => {
    const h = harness();
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { location: "when_in_use_precise" }));
    expect(h.host.mounts(chief, OWNER)).toBe(false);
    expect(h.host.hasGrantedApp(chief, OWNER)).toBe(true);
    expect(h.host.prompt(chief, OWNER)).toContain("Location (via get_user_location)");

    const now = Date.now();
    const locatePromise = h.host.locate(TURN, { fromPhone: true });
    const job = await answerNext(h.jobs, IPHONE, () => ({
      ok: true,
      result: { latitude: 31.23041, longitude: 121.47371, accuracy: 8.2, timestamp: now, address: "Shanghai, China" },
    }));
    expect(job.tool).toBe(PHONE_INTERNAL_LOCATION_TOOL);
    await expect(locatePromise).resolves.toEqual({
      kind: "phone",
      result: { latitude: 31.23041, longitude: 121.47371, accuracy: 10, timestamp: now, address: "Shanghai, China", addressSource: "apple" },
    });

    h.clock.now += 61_000;
    await expect(h.host.locate(TURN, { fromPhone: false })).resolves.toEqual({ kind: "skip" });

    h.clock.now += 1_000;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    await expect(h.host.locate(TURN, { fromPhone: true })).resolves.toEqual({ kind: "phone", result: "permission-denied" });
  });

  it("a read runs on the phone and the result names the phone", async () => {
    const h = harness();
    h.registry.register(PIXEL, OWNER, registration("Work Pixel", { alarms: "full" }, "android"));
    h.clock.now += 1_000;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    const request = vi.spyOn(h.jobs, "request");
    const pending = h.handle(call("PHONE_LIST_EVENTS", RANGE));
    const job = await answerNext(h.jobs, IPHONE, () => ({ ok: true, result: { events: [] } }));
    expect(job).toMatchObject({ tool: "PHONE_LIST_EVENTS", arguments: RANGE });
    const result = await pending as PhoneToolResult;
    expect(result.isError).toBeUndefined();
    expect(text(result)).toContain("Omkar's iPhone");
    expect(text(result)).toContain("events");
    expect(result.structuredContent).toEqual({ phone: { name: "Omkar's iPhone", platform: "ios" }, events: [] });
    expect(request.mock.calls[0]![3]).toMatchObject({ timeoutMs: PHONE_JOB_TIMEOUT_MS, offlineText: "Omkar's iPhone is offline. Open the MausBot app on it." });
    expect(h.registry.get(IPHONE)!.lastUsedAt).toBe(h.clock.now);
    expect(h.messages).toEqual([]);
    expect(h.checks()).toBe(2);
    const named = h.handle(call("PHONE_LIST_ALARMS", { onlyEnabled: true, phone: "WORK PIXEL" }));
    const pixelJob = await answerNext(h.jobs, PIXEL, () => ({ ok: true, result: { alarms: [{ id: "a1", hour: 7, minute: 0, enabled: true }] } }));
    expect(pixelJob.arguments).toEqual({ onlyEnabled: true });
    expect((await named as PhoneToolResult).structuredContent).toMatchObject({ phone: { name: "Work Pixel", platform: "android" } });
    request.mockClear();
    const refused = await h.handle(call("PHONE_LIST_EVENTS", { ...RANGE, phone: "Work Pixel" })) as PhoneToolResult;
    expect(refused).toMatchObject({ isError: true, structuredContent: { code: "denied" } });
    expect(text(refused)).toBe("Work Pixel does not allow Calendar.");
    expect(request).not.toHaveBeenCalled();
  });

  it("calendar and alarm writes record activity rows", async () => {
    const h = harness();
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full", alarms: "full" }));
    const event = { title: "Dentist", start: "2026-10-24T10:00:00+05:30", end: "2026-10-24T11:00:00+05:30" };
    const pending = h.handle(call("PHONE_CREATE_EVENT", event));
    await answerNext(h.jobs, IPHONE, () => ({ ok: true, result: { id: "evt-1" } }));
    expect((await pending as PhoneToolResult).isError).toBeUndefined();
    expect(h.messages).toEqual([{ threadId: TURN.threadId, message: {
      role: "bot", kind: "activity", tool: { name: "mcp__device__PHONE_CREATE_EVENT", ok: true, summary: "Create event on Omkar's iPhone", summaryCode: "chat.notice.phone.write.PHONE_CREATE_EVENT", summaryParams: { phone: "Omkar's iPhone" } },
    } }]);
    h.state.inRoom = true;
    const alarm = h.handle(call("PHONE_CREATE_ALARM", { hour: 7, minute: 30, title: "Morning standup" }));
    await answerNext(h.jobs, IPHONE, () => ({ ok: true, result: { id: "alm-1", enabled: true } }));
    await alarm;
    expect(h.messages[1]!.message).toEqual({
      role: "bot", kind: "activity", tool: { name: "mcp__device__PHONE_CREATE_ALARM", ok: true, summary: "Create alarm on Omkar's iPhone", summaryCode: "chat.notice.phone.write.PHONE_CREATE_ALARM", summaryParams: { phone: "Omkar's iPhone" } },
      from: { botId: "chief", name: "MausBot", color: "teal" },
    });
    const failed = h.handle(call("PHONE_UPDATE_ALARM", { id: "alm-1", enabled: false }));
    await answerNext(h.jobs, IPHONE, () => ({ ok: false, code: "not_found", error: "No alarm with that id." }));
    const result = await failed as PhoneToolResult;
    expect(result).toMatchObject({ isError: true, structuredContent: { code: "not_found" } });
    expect(text(result)).toBe("No alarm with that id.");
    expect(h.messages).toHaveLength(2);
    expect((await h.rows()).map((row) => [row.tool, row.decision, row.rule])).toEqual([
      ["PHONE_CREATE_EVENT", "auto-approved", "scope:phone:calendar"],
      ["PHONE_CREATE_ALARM", "auto-approved", "scope:phone:alarms"],
      ["PHONE_UPDATE_ALARM", "auto-approved", "scope:phone:alarms"],
    ]);
  });

  it("a send goes straight to the phone: no card of OpenMausBot's own, the person taps Send there", async () => {
    expect(PHONE_TOOL_NAMES.filter((name) => isOutboundTool(name))).toEqual(["PHONE_SEND_MESSAGE"]);
    const h = harness();
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full", messages: "send" }));
    const request = vi.spyOn(h.jobs, "request");
    const message = { recipients: ["+8613800138000"], text: "On my way" };
    const sent = h.handle(call("PHONE_SEND_MESSAGE", message));
    const job = await answerNext(h.jobs, IPHONE, () => ({ ok: true, result: { status: "sent", recipients: ["+8613800138000"] } }));
    expect(job).toMatchObject({ tool: "PHONE_SEND_MESSAGE", arguments: message });
    expect((await sent as PhoneToolResult).isError).toBeUndefined();
    expect(request.mock.calls[0]![3]).toMatchObject({ timeoutMs: PHONE_SEND_TIMEOUT_MS });
    expect(h.messages.map(({ message: row }) => row.kind)).toEqual(["activity"]);
    expect(h.messages.some(({ message: row }) => "card" in row || row.kind === "options")).toBe(false);
    expect(h.messages.map(({ message: row }) => (row.tool as { summary: string }).summary)).toEqual([
      "Send message on Omkar's iPhone",
    ]);
    const rows = await h.rows();
    expect(rows.some((row) => row.source === "outbound" || row.decision === "card-shown")).toBe(false);
    expect(rows.map((row) => [row.tool, row.decision, row.rule])).toEqual([
      ["PHONE_SEND_MESSAGE", "auto-approved", "scope:phone:messages"],
    ]);
  });

  it("a bot whose Messages grant is read only cannot send", async () => {
    const h = harness({ bot: () => bot({ name: "Scout", phoneApps: { messages: "read" } }) });
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { messages: "send" }));
    const request = vi.spyOn(h.jobs, "request");
    const result = await h.handle(call("PHONE_SEND_MESSAGE", { to: "Mom", text: "On my way" })) as PhoneToolResult;
    expect(result).toMatchObject({ isError: true, structuredContent: { code: "refused" } });
    expect(text(result)).toBe("OpenMausBot did not run this: Phone Messages is read-only for Scout, and Send message would write to it. Ask the user before trying again.");
    expect(request).not.toHaveBeenCalled();
    expect(h.messages).toEqual([]);
    expect((await h.rows()).map((row) => [row.decision, row.rule])).toEqual([["auto-denied", "scope:phone:messages:write"]]);
  });

  it("the default phone is the one used most recently, never the one that polled last", async () => {
    const h = harness();
    h.registry.register(PIXEL, OWNER, registration("Work Pixel", { calendar: "full" }, "android"));
    h.clock.now += 1_000;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    const listOn = async (key: string, args: Record<string, unknown> = RANGE) => {
      const pending = h.handle(call("PHONE_LIST_EVENTS", args));
      await answerNext(h.jobs, key, () => ({ ok: true, result: { events: [] } }));
      return ((await pending as PhoneToolResult).structuredContent!.phone as { name: string }).name;
    };
    expect(await listOn(IPHONE)).toBe("Omkar's iPhone");
    h.clock.now += 5_000;
    h.registry.seen(PIXEL);
    expect(h.registry.get(PIXEL)!.seen).toBeGreaterThan(h.registry.get(IPHONE)!.lastUsedAt!);
    expect(await listOn(IPHONE)).toBe("Omkar's iPhone");
    h.clock.now += 1_000;
    expect(await listOn(PIXEL, { ...RANGE, phone: "Work Pixel" })).toBe("Work Pixel");
    expect(await listOn(PIXEL)).toBe("Work Pixel");
  });

  it("the default phone is one that allows the tool's app", async () => {
    const h = harness();
    h.registry.register(PIXEL, OWNER, registration("Work Pixel", { alarms: "full" }, "android"));
    h.clock.now += 1_000;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    const request = vi.spyOn(h.jobs, "request");
    const alarms = h.handle(call("PHONE_LIST_ALARMS", {}));
    await answerNext(h.jobs, PIXEL, () => ({ ok: true, result: { alarms: [] } }));
    expect((await alarms as PhoneToolResult).structuredContent).toMatchObject({ phone: { name: "Work Pixel" } });
    request.mockClear();
    const message = await h.handle(call("PHONE_SEND_MESSAGE", { to: "Mom", text: "On my way" })) as PhoneToolResult;
    expect(message.isError).toBe(true);
    expect(text(message)).toBe("MausBot can't use Messages on this phone: it is not allowed in the MausBot app on the phone.");
    const namedDenied = await h.handle(call("PHONE_LIST_CALENDARS", { phone: "work pixel" })) as PhoneToolResult;
    expect(namedDenied).toMatchObject({ isError: true, structuredContent: { code: "denied" } });
    expect(text(namedDenied)).toBe("Work Pixel does not allow Calendar.");
    expect(request).not.toHaveBeenCalled();
  });

  it("no phone paired answers the no-phone sentence", async () => {
    const h = harness();
    expect(h.host.toolListing()).toBeNull();
    expect(h.host.mounts(chief, OWNER)).toBe(false);
    const mint = vi.fn(() => "tok");
    expect(h.host.integration(chief, OWNER, mint, "http://127.0.0.1:1")).toBeNull();
    expect(mint).not.toHaveBeenCalled();
    expect(h.host.prompt(chief, OWNER)).toBe("");
    h.registry.register("companion:guest", "someone-else", registration("Guest Pixel", { alarms: "full" }, "android"));
    h.registry.register(PIXEL, OWNER, registration("Work Pixel", {}, "android"));
    expect(h.host.toolListing()?.phone).toHaveLength(PHONE_TOOL_NAMES.length);
    expect(h.host.mounts(chief, OWNER)).toBe(false);
    expect((await h.handle({ method: "tools/list" }) as PhoneToolsList).tools).toEqual([]);
    const request = vi.spyOn(h.jobs, "request");
    const result = await h.handle(call("PHONE_LIST_ALARMS")) as PhoneToolResult;
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(PHONE_NO_PHONE_TEXT);
    expect((await h.rows()).at(-1)).toMatchObject({ tool: "PHONE_LIST_ALARMS", decision: "auto-denied", rule: "phone:no-phone" });
    h.clock.now += 1_000;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { alarms: "full" }));
    const named = await h.handle(call("PHONE_LIST_ALARMS", { phone: "Work Laptop" })) as PhoneToolResult;
    expect(named).toMatchObject({ isError: true, structuredContent: { code: "no_phone" } });
    expect(text(named)).toBe(`${PHONE_NO_PHONE_TEXT} Available phones: Omkar's iPhone, Work Pixel.`);
    const off = await h.handle(call("PHONE_LIST_ALARMS", { phone: "Work Pixel" })) as PhoneToolResult;
    expect(off).toMatchObject({ isError: true, structuredContent: { code: "denied" } });
    expect(text(off)).toBe("Work Pixel does not allow Alarms.");
    expect(request).not.toHaveBeenCalled();
    const run = vi.fn<PhoneRpcDeps["run"]>();
    const bare = await phoneRpc(call("PHONE_LIST_ALARMS"), {
      assertActive: () => {}, authorize: () => ({ ok: true }), phone: () => null, run,
    }) as PhoneToolResult;
    expect(bare).toMatchObject({ isError: true, structuredContent: { code: "no_phone" } });
    expect(text(bare)).toBe(PHONE_NO_PHONE_TEXT);
    expect(run).not.toHaveBeenCalled();
  });

  it("a send whose turn ended before it was queued never runs", async () => {
    const run = vi.fn<PhoneRpcDeps["run"]>();
    const result = phoneRpc(call("PHONE_SEND_MESSAGE", { to: "Mom", text: "On my way" }), {
      assertActive: () => { throw new Error("turn ended"); },
      authorize: () => ({ ok: true }),
      phone: () => ({ name: "Omkar's iPhone", platform: "ios" }) as ReturnType<PhoneRpcDeps["phone"]>,
      run,
    });
    await expect(result).rejects.toThrow("turn ended");
    expect(run).not.toHaveBeenCalled();
  });

  it("a turn that is not the owner's sees no tools", async () => {
    const h = harness();
    h.state.owner = null;
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full", messages: "send" }));
    expect(h.host.mounts(chief, null)).toBe(false);
    expect(h.host.integration(chief, null, () => "tok", "http://127.0.0.1:1")).toBeNull();
    expect(h.host.prompt(chief, null)).toBe("");
    expect((await h.handle({ method: "tools/list" }) as PhoneToolsList).tools).toEqual([]);
    const request = vi.spyOn(h.jobs, "request");
    const result = await h.handle(call("PHONE_LIST_EVENTS", RANGE)) as PhoneToolResult;
    expect(result).toMatchObject({ isError: true, structuredContent: { code: "refused" } });
    expect(text(result)).toBe(NOT_OWNER_TEXT);
    expect(request).not.toHaveBeenCalled();
    const rows = await h.rows();
    expect(rows).toHaveLength(PHONE_TOOL_NAMES.length + 1);
    expect(rows.every((row) => row.decision === "auto-denied" && row.rule === "phone:not-owner" && row.source === "connector-scope")).toBe(true);
    expect(rows.at(-1)).toMatchObject({ tool: "PHONE_LIST_EVENTS", threadId: TURN.threadId, botId: "chief" });
    h.state.owner = OWNER;
    expect(h.host.mounts(chief, OWNER)).toBe(true);
    expect((await h.handle({ method: "tools/list" }) as PhoneToolsList).tools.length).toBeGreaterThan(0);
  });

  it("an offline phone answers the offline sentence with the phone's name", async () => {
    const h = harness();
    h.registry.register(IPHONE, OWNER, registration("Omkar's iPhone", { calendar: "full" }));
    h.clock.now += 61_000;
    vi.useFakeTimers();
    const pending = h.handle(call("PHONE_LIST_EVENTS", RANGE));
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await pending as PhoneToolResult;
    expect(result).toMatchObject({ isError: true, structuredContent: { code: "offline" } });
    expect(text(result)).toBe("Omkar's iPhone is offline. Open the MausBot app on it.");
    expect(h.jobs.busy(IPHONE)).toBe(false);
  });
});
