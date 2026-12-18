import { noticeSummary, type ChatNoticeKey } from "../chat-notices.ts";
// The phone integration's per-turn pieces: the mount, the prompt part, the location bridge and the internal MCP handler.
import { DEVICE_LOCATION_TIMEOUT, parseDeviceLocation, type LocationResult } from "../../shared/device-location.ts";
import { isOutboundTool } from "../../shared/outbound.ts";
import {
  isPhoneInteractiveTool,
  PHONE_INTERNAL_LOCATION_TOOL,
  PHONE_MCP_CAPABILITIES,
  PHONE_MCP_SERVER,
  phoneToolCapability,
  type PhoneCapability,
  type PhoneToolName,
} from "../../shared/phone-apps.ts";
import { appendDecision } from "../decision-log.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { resolveDeviceAddress } from "../host/device-location.ts";
import type { BotFolders } from "../pages/bundle.ts";
import { AGENTS_NODE_FLAG, SPAWNED_PROXIES } from "../proxy-paths.ts";
import type { BotRecord } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";
import {
  capName,
  phoneAccess,
  phoneAppsFor,
  phoneCapabilityAccess,
  phoneSystemPrompt,
  phoneWithheldPrompt,
  type PhoneAccess,
  type PhoneBot,
  type PhonePlace,
} from "./access.ts";
import { PHONE_NO_PHONE_TEXT, PHONE_PLACE_PROMPT } from "./instructions.ts";
import { PHONE_JOB_TIMEOUT_MS, PHONE_SEND_TIMEOUT_MS, type PhoneJobs } from "./jobs.ts";
import { PhoneMediaStore } from "./media.ts";
import type { PhoneRecord, PhoneRegistry } from "./registry.ts";
import { phoneRpc, type PhoneRefusal, type PhoneRunOutcome, type PhoneTarget, type PhoneToolsList } from "./rpc.ts";
import { PHONE_TOOLS, type PhoneToolResult } from "./tools.ts";

type TurnCapability = { botId: string; threadId: string; generation: string };

export interface PhoneHostDeps {
  registry: PhoneRegistry;
  jobs: PhoneJobs;
  media?: PhoneMediaStore;
  dataDir: string;
  /** The live store bot, re-read on every check so a permission change wins over a call already under way. */
  bot(id: string): BotRecord | undefined | null;
  /** The owner whose phones a turn may use, or null when the turn is not provably the owner's. */
  turnOwner(capability: TurnCapability): string | null;
  /** True when the thread is a room, so the activity row names its author. */
  inRoom(threadId: string): boolean;
  appendMessage(threadId: string, message: Record<string, unknown>): void;
  active(capability: TurnCapability): boolean;
}

export type PhoneLocateOutcome = { kind: "phone"; result: LocationResult } | { kind: "skip" };

export interface PhoneHost {
  mounts(bot: PhoneBot, owner: string | null): boolean;
  hasGrantedApp(bot: PhoneBot, owner: string | null): boolean;
  integration(bot: PhoneBot, owner: string | null, mint: () => string, harnessUrl: string): { command: string; args: string[]; env: Record<string, string> } | null;
  prompt(bot: PhoneBot, owner: string | null): string;
  /** The phone part and, only beside a non-empty one, where the person is: a section of its own, volatile, so a turn
   * from the phone after one at the computer does not change the cached system prompt. */
  parts(bot: PhoneBot, owner: string | null, place: PhonePlace): [PromptPart, PromptPart];
  /** For a turn that may not use the phone although the owner's phone would serve this bot: say so, so it does not guess. */
  withheld(bot: PhoneBot, owner: string | null): string;
  handle(body: unknown, capability: TurnCapability, assertActive: () => void, folders?: BotFolders): Promise<PhoneToolsList | PhoneToolResult>;
  locate(capability: TurnCapability, options: { fromPhone: boolean; preferredKey?: string | null; signal?: AbortSignal; active?: () => boolean }): Promise<PhoneLocateOutcome>;
  /** The PHONE_* names for the per-bot tool grants picker (/api/connectors/tools); null when no phone is registered. */
  toolListing(): { phone: Array<{ name: string; description: string }> } | null;
}

const NOT_OWNER_TEXT = "This conversation can't use a phone: only the owner's own turns can.";
const GONE_TEXT = "This bot no longer exists.";
const LOCATION_TOOL_NAME = "get_user_location";

/** The default phone: used ones first, the latest use first; then never-used ones, the newest pairing first. */
const byUse = (a: PhoneRecord, b: PhoneRecord) =>
  a.lastUsedAt !== null && b.lastUsedAt !== null ? b.lastUsedAt - a.lastUsedAt
    : a.lastUsedAt !== null ? -1 : b.lastUsedAt !== null ? 1 : b.registeredAt - a.registeredAt;
const allows = (phone: PhoneRecord, cap: PhoneCapability) => Boolean(phone.registration.capabilities[cap]);
const target = (phone: PhoneRecord): PhoneTarget => ({ key: phone.key, name: phone.registration.name, platform: phone.registration.platform });
const notAllowed = (phone: string, name: PhoneToolName): PhoneRefusal =>
  ({ ok: false, code: "denied", text: `${phone} does not allow ${capName(phoneToolCapability(name))}.` });
const denied = (name: string, text: string, rule: string, code: ChatNoticeKey): PhoneAccess =>
  ({ ok: false, text, rows: [{ tool: name, ...noticeSummary(code), decision: "auto-denied", rule }] });

export function createPhoneHost(deps: PhoneHostDeps): PhoneHost {
  const { registry, jobs } = deps;
  const media = deps.media ?? new PhoneMediaStore();
  const phonesOf = (owner: string) => registry.forOwner(owner)
    .filter((phone) => Object.values(phone.registration.capabilities).some(Boolean))
    .sort(byUse);
  const merged = (phones: PhoneRecord[]) => Object.assign({}, ...phones.map((phone) => phone.registration.capabilities)) as Partial<Record<PhoneCapability, string>>;
  const hasAny = (bot: PhoneBot, owner: string | null, subset: readonly PhoneCapability[]) => {
    if (owner === null) return false;
    const grants = phoneAppsFor(bot);
    const granted = subset.filter((cap) => grants[cap]);
    return phonesOf(owner).some((phone) => granted.some((cap) => allows(phone, cap)));
  };
  const mounts = (bot: PhoneBot, owner: string | null) => hasAny(bot, owner, PHONE_MCP_CAPABILITIES);
  const hasGrantedApp = (bot: PhoneBot, owner: string | null) => hasAny(bot, owner, [...PHONE_MCP_CAPABILITIES, "location"]);
  const prompt = (bot: PhoneBot, owner: string | null) => (owner === null ? "" : phoneSystemPrompt(bot, phonesOf(owner).map(({ registration }) => registration)));
  const recordRows = (capability: TurnCapability, bot: BotRecord, rows: PhoneAccess["rows"]) => {
    for (const row of rows) {
      appendDecision(deps.dataDir, {
        threadId: capability.threadId, botId: bot.id, botName: bot.name, tool: row.tool,
        decision: row.decision, source: "connector-scope", rule: row.rule,
        ...(row.summary ? { summary: row.summary, summaryCode: row.summaryCode, summaryParams: row.summaryParams } : {}),
      });
    }
  };
  return {
    mounts,
    hasGrantedApp,
    integration(bot, owner, mint, harnessUrl) {
      if (!mounts(bot, owner)) return null;
      const token = mint();
      return {
        command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, PHONE_MCP_SERVER],
        env: { ...AGENTS_NODE_FLAG, [harnessMcpTokenEnv("device")]: token, OMB_HARNESS_URL: harnessUrl },
      };
    },
    prompt,
    parts(bot, owner, place) {
      const text = prompt(bot, owner);
      return [{ id: "device", label: "Phone", text }, { id: "device-place", label: "Where the person is", text: text && PHONE_PLACE_PROMPT[place] }];
    },
    withheld: (bot, owner) => (owner !== null && hasGrantedApp(bot, owner) ? phoneWithheldPrompt(bot, phonesOf(owner).map(({ registration }) => registration)) : ""),
    toolListing: () => (registry.list(null, () => false).length === 0 ? null : { phone: PHONE_TOOLS.map(({ name, description }) => ({ name, description })) }),
    async locate(capability, options) {
      const bot = deps.bot(capability.botId);
      if (!bot) return options.fromPhone ? { kind: "phone", result: null } : { kind: "skip" };
      const owner = deps.turnOwner(capability);
      if (owner === null) {
        if (options.fromPhone) recordRows(capability, bot, denied(LOCATION_TOOL_NAME, NOT_OWNER_TEXT, "phone:not-owner", "chat.notice.phone.notOwner").rows);
        return options.fromPhone ? { kind: "phone", result: "permission-denied" } : { kind: "skip" };
      }
      const ownerPhones = registry.forOwner(owner).sort(byUse);
      if (ownerPhones.length === 0) return { kind: "skip" };
      const preferred = options.preferredKey ? ownerPhones.find((phone) => phone.key === options.preferredKey) : undefined;
      const candidates = preferred ? [preferred, ...ownerPhones.filter((phone) => phone.key !== preferred.key)] : ownerPhones;
      const chosen = options.fromPhone
        ? (preferred ?? candidates.find((phone) => allows(phone, "location")) ?? candidates[0]!)
        : candidates.find((phone) => allows(phone, "location") && registry.online(phone.key));
      if (!chosen) return { kind: "skip" };
      const verdict = phoneCapabilityAccess(bot, chosen.registration.capabilities, "location", LOCATION_TOOL_NAME, "Read location", false);
      if (!verdict.ok) {
        if (options.fromPhone) {
          recordRows(capability, bot, verdict.rows);
          return { kind: "phone", result: "permission-denied" };
        }
        return { kind: "skip" };
      }
      recordRows(capability, bot, verdict.rows);
      const isLive = options.active ?? (() => deps.active(capability));
      const active = () => {
        if (options.signal?.aborted || !isLive() || deps.turnOwner(capability) !== owner) return false;
        const liveBot = deps.bot(capability.botId);
        const current = registry.get(chosen.key);
        return Boolean(liveBot && current && current.owner === owner &&
          phoneCapabilityAccess(liveBot, current.registration.capabilities, "location", LOCATION_TOOL_NAME, "Read location", false).ok);
      };
      const outcome = await jobs.request(chosen.key, PHONE_INTERNAL_LOCATION_TOOL, {}, {
        active,
        timeoutMs: DEVICE_LOCATION_TIMEOUT,
        offlineText: `${chosen.registration.name} is offline. Open the MausBot app on it.`,
        online: () => registry.online(chosen.key),
      });
      if (options.signal?.aborted) return { kind: "phone", result: null };
      if (!outcome.ok) {
        if (!options.fromPhone) return { kind: "skip" };
        const reason = outcome.code === "denied" ? "permission-denied"
          : outcome.code === "timeout" ? "position-timed-out"
            : "position-unavailable";
        return { kind: "phone", result: reason };
      }
      registry.used(chosen.key);
      const fix = parseDeviceLocation(outcome.result);
      if (!fix) return options.fromPhone ? { kind: "phone", result: "position-unavailable" } : { kind: "skip" };
      const signal = options.signal ?? AbortSignal.timeout(5_000);
      const resolved = await resolveDeviceAddress(fix, signal);
      return { kind: "phone", result: signal.aborted ? null : resolved };
    },
    async handle(body, capability, assertActive, folders) {
      return phoneRpc(body as { method?: unknown; params?: unknown }, {
        assertActive,
        authorize: (name) => {
          const bot = deps.bot(capability.botId);
          if (!bot) return { ok: false, text: GONE_TEXT };
          const owner = deps.turnOwner(capability);
          const phones = owner === null ? [] : phonesOf(owner);
          const verdict = owner === null ? denied(name, NOT_OWNER_TEXT, "phone:not-owner", "chat.notice.phone.notOwner")
            : phones.length === 0 ? denied(name, PHONE_NO_PHONE_TEXT, "phone:no-phone", "chat.notice.phone.noPhone")
              : phoneAccess(bot, merged(phones), name);
          recordRows(capability, bot, verdict.rows);
          return verdict.ok ? { ok: true } : { ok: false, text: verdict.text };
        },
        phone: (preferred, name) => {
          const owner = deps.turnOwner(capability);
          const phones = owner === null ? [] : registry.forOwner(owner).sort(byUse);
          if (preferred === undefined) {
            const chosen = phones.find((phone) => allows(phone, phoneToolCapability(name)));
            return chosen ? target(chosen) : null;
          }
          if (phones.length === 0) return null;
          const wanted = preferred.trim().toLowerCase();
          const match = phones.find((phone) => phone.registration.name.trim().toLowerCase() === wanted);
          if (!match) return { ok: false, code: "no_phone", text: `${PHONE_NO_PHONE_TEXT} Available phones: ${phones.map((phone) => phone.registration.name).join(", ")}.` };
          return allows(match, phoneToolCapability(name)) ? target(match) : notAllowed(match.registration.name, name);
        },
        run: async (phone, name, args): Promise<PhoneRunOutcome> => {
          const owner = deps.turnOwner(capability);
          const active = () => {
            if (!deps.active(capability) || owner === null || deps.turnOwner(capability) !== owner) return false;
            const bot = deps.bot(capability.botId);
            const current = registry.get(phone.key);
            return Boolean(bot && current && current.owner === owner && phoneAccess(bot, current.registration.capabilities, name).ok);
          };
          let uploadToken: string | undefined;
          let downloadToken: string | undefined;
          let dispatchArgs: Record<string, unknown> = args;
          if (name === "PHONE_GET_PHOTO") {
            uploadToken = media.prepareUpload(phone.key);
            dispatchArgs = { ...args, uploadPath: `phones/self/media/${uploadToken}` };
          } else if (name === "PHONE_SAVE_PHOTO") {
            const prepared = await media.prepareDownload(phone.key, String(args.path ?? ""), folders);
            if (!prepared.ok) return { ok: false, code: "not_found", error: prepared.error };
            downloadToken = prepared.token;
            const { path: _localPath, ...rest } = args;
            dispatchArgs = {
              ...rest,
              assetPath: `phones/self/media/${prepared.token}`,
              filename: prepared.filename,
              mimeType: prepared.mime,
              bytes: prepared.bytes,
            };
          }
          try {
            const timeoutMs = isOutboundTool(name) || isPhoneInteractiveTool(name) ? PHONE_SEND_TIMEOUT_MS : PHONE_JOB_TIMEOUT_MS;
            const outcome = await jobs.request(phone.key, name, dispatchArgs, {
              active,
              timeoutMs,
              offlineText: `${phone.name} is offline. Open the MausBot app on it.`,
              online: () => registry.online(phone.key),
            });
            if (!outcome.ok) return outcome;
            registry.used(phone.key);
            if (name === "PHONE_GET_PHOTO" && uploadToken) {
              const uploaded = media.takeUpload(uploadToken);
              if (!uploaded) return { ok: false, error: "The phone completed PHONE_GET_PHOTO without uploading image bytes." };
              let resultBody: Record<string, unknown> = outcome.result && typeof outcome.result === "object" && !Array.isArray(outcome.result)
                ? { ...(outcome.result as Record<string, unknown>) }
                : { result: outcome.result };
              if (args.saveToWorkspace === true && active()) {
                const savedPath = await media.saveToWorkspace(uploaded, String(args.id ?? "photo"), folders);
                if (savedPath) resultBody = { ...resultBody, savedPath };
              }
              return { ok: true, result: resultBody, images: [{ data: uploaded.bytes.toString("base64"), mimeType: uploaded.mime }] };
            }
            return outcome;
          } finally {
            if (uploadToken) media.revoke(uploadToken);
            if (downloadToken) media.revoke(downloadToken);
          }
        },
        onWrite: (record) => {
          const bot = deps.bot(capability.botId);
          deps.appendMessage(capability.threadId, {
            role: "bot", kind: "activity",
            tool: { name: `mcp__${PHONE_MCP_SERVER}__${record.tool}`, ok: true, summary: record.summary, summaryCode: record.summaryCode, summaryParams: record.summaryParams },
            ...(bot && deps.inRoom(capability.threadId) ? { from: { botId: bot.id, name: bot.name, color: bot.color } } : {}),
          });
        },
      });
    },
  };
}
