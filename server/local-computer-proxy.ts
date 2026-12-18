// The descriptor and turn token travel in environment variables, never argv or logs.
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { runMcpBridge, type ChildCalls, type ToolCall } from "./mcp-bridge.ts";
import { augmentedPath } from "./env-path.ts";
import { listsComputerTool } from "./computer-tool-list.ts";
import { HOST_FILE_TOOL_NAMES, HOST_FILE_TOOLS, hostFileRelay } from "./host-file-tools.ts";
import { localComputerCallQuery, localComputerRelay, localComputerResultLine } from "./local-computer-guidance.ts";
import { journalUrl } from "./saved-steps/journal-tap.ts";
import { AGENT_CURSOR_MOTION, supportsDriverFeatures045 } from "../electron/lent-screen-tools.mjs";
import { READS, takesForeground } from "../electron/lent-screen-presence.mjs";
import { COMPUTER_HELPER_STOPPED } from "../shared/your-computer.ts";

const {
  OMB_CUA_COMMAND: command,
  OMB_CUA_ARGS: encodedArgs,
  OMB_CUA_PLATFORM: platform,
  OMB_CONTROL_URL: url,
  OMB_CONTROL_TOKEN: token,
  OMB_COMPUTER_JOURNAL: journal,
  OMB_HOST_FILES: hostFiles,
  OMB_CUA_GLIDE_MS: rawGlideMs,
  OMB_CUA_CURSOR: rawCursor,
  OMB_CUA_SHOT_FORMAT: rawShotFormat,
  OMB_CUA_SHOT_QUALITY: rawShotQuality,
  OMB_CUA_APPROVAL: rawApproval,
  ...rawChildEnv
} = process.env;
const childEnv = Object.fromEntries(Object.entries(rawChildEnv).filter(([key]) => !key.startsWith("OMB_CUA_")));

let args: string[];
try {
  const parsed: unknown = JSON.parse(encodedArgs ?? "");
  const endpoint = new URL(url ?? "");
  if (!command?.trim() || command.includes("\0") ||
      !Array.isArray(parsed) || !parsed.every((arg) => typeof arg === "string" && !arg.includes("\0")) ||
      !token || !["http:", "https:"].includes(endpoint.protocol) ||
      !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) || endpoint.username || endpoint.password) {
    throw new Error("invalid connection");
  }
  args = parsed;
} catch {
  process.stderr.write("invalid local computer proxy connection\n");
  process.exit(2);
}

const VALID_GLIDES = new Set([120, 240, 600]);
const VALID_QUALITIES = new Set([60, 75, 85, 95]);
const glideMs = VALID_GLIDES.has(Number(rawGlideMs)) ? Number(rawGlideMs) : AGENT_CURSOR_MOTION.glide_duration_ms;
const cursorVisible = rawCursor !== "0";
const shotFormat = rawShotFormat === "jpeg" ? "jpeg" : "png";
const shotQuality = VALID_QUALITIES.has(Number(rawShotQuality)) ? Number(rawShotQuality) : 85;
const approvalMode = rawApproval === "confirm-foreground" || rawApproval === "ask-every" ? rawApproval : "background-auto";

const CURSOR_MOTION_TIMEOUT_MS = 2_000;
function bestEffort<T>(task: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), CURSOR_MOTION_TIMEOUT_MS);
    timer.unref?.();
    void task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

function extractSession(result: unknown): string | null {
  const sc = (result as { structuredContent?: { session?: unknown; state?: { session?: unknown } } } | null)?.structuredContent;
  if (typeof sc?.state?.session === "string" && sc.state.session) return sc.state.session;
  if (typeof sc?.session === "string" && sc.session) return sc.session;
  return null;
}

async function paceCursor(calls: ChildCalls): Promise<void> {
  const started = await bestEffort(calls.call("start_session", { cursor_motion: { glide_duration_ms: glideMs } }));
  if (!cursorVisible) {
    const session = extractSession(started);
    await bestEffort(calls.call("set_agent_cursor_enabled", { ...(session ? { session } : {}), enabled: false }));
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function describeGateCall(frame: unknown): Record<string, string> {
  const base = localComputerCallQuery(frame);
  if (approvalMode === "background-auto") return base;
  const params = (frame as { params?: { name?: unknown; arguments?: unknown } } | null)?.params;
  const name = typeof params?.name === "string" ? params.name : "";
  if (!name || HOST_FILE_TOOL_NAMES.has(name)) return base;
  const callArgs = params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
    ? (params.arguments as Record<string, unknown>)
    : {};
  const needsConfirm = approvalMode === "ask-every" ? !READS.has(name) : takesForeground(name, callArgs);
  if (!needsConfirm) return base;
  const fp = createHash("sha256").update(`${name}\0${canonicalJson(callArgs)}`).digest("hex").slice(0, 32);
  return { ...base, confirm: "1", action: name.slice(0, 64), fp };
}

function applyScreenshotDefaults(call: ToolCall, child: ChildCalls): ToolCall {
  if (call.name !== "get_window_state" || !supportsDriverFeatures045(child.driverVersion)) return call;
  if (call.arguments.include_screenshot === false) return call;
  const effectiveFormat = typeof call.arguments.screenshot_format === "string" ? call.arguments.screenshot_format : shotFormat;
  const needFormat = call.arguments.screenshot_format === undefined;
  const needQuality = effectiveFormat === "jpeg" && call.arguments.screenshot_quality === undefined;
  if (!needFormat && !needQuality) return call;
  return {
    ...call,
    arguments: {
      ...call.arguments,
      ...(needFormat ? { screenshot_format: shotFormat } : {}),
      ...(needQuality ? { screenshot_quality: shotQuality } : {}),
    },
  };
}

const screenRelay = localComputerRelay(platform ?? process.platform);
const fileRelay = hostFiles === "1" ? hostFileRelay(homedir()) : null;

runMcpBridge({
  command: command!,
  args,
  env: { ...childEnv, PATH: augmentedPath() },
  label: "Local Cua Driver",
  gate: { url: url!, token: token!, describe: describeGateCall },
  ...(journal === "1" ? { journal: { url: journalUrl(url!), token: token! } } : {}),
  rewriteResponse: localComputerResultLine,
  rewriteCall: applyScreenshotDefaults,
  relay: fileRelay ? (call, child) => fileRelay(call) ?? screenRelay(call, child) : screenRelay,
  listsTool: (name) => name !== "start_session" && listsComputerTool(name, false),
  onChildReady: paceCursor,
  ...(fileRelay ? { ownTools: HOST_FILE_TOOLS } : {}),
  respawn: { stopped: COMPUTER_HELPER_STOPPED },
});
