import type { ServerText } from "../../../shared/server-text.ts";
import { runtimeErrorText } from "../runtime-notice-error.ts";
import { noticeFailure } from "../../chat-notices.ts";
import { engineFailure, stopFailure } from "../engine-errors.ts";

export function acpStopFailure(result: { error?: unknown; message?: unknown; stopReason?: string | null }, provider: string) {
  const message = typeof result?.error === "string" && result.error ? result.error
    : typeof result?.message === "string" && result.message ? result.message : undefined;
  if (message) return engineFailure(provider, message) ?? { message };
  const failure = stopFailure(result?.stopReason, provider) ?? noticeFailure("chat.notice.acpNoReason", { provider });
  return engineFailure(provider, failure.message) ?? failure;
}

/** DeepSeek Harness (dsh) words for an MCP server that failed to connect or sync its tools while the
 * session started. The whole error must be that failure (after an optional JSON-RPC message and before
 * an optional request context), so an earlier MCP failure quoted in other diagnostics keeps its text. */
const MCP_START_FAILED = /^(?:[^:\n]*: )?mcp-client\(([^)\n]+)\): initial connection or tool synchronization failed(?: \([^)\n]*\))?$/;

/** Antigravity (agy_acp_server) words when an MCP server fails to initialize during session/prompt. */
const ANTIGRAVITY_MCP_INIT_PREFIX = "The MCP server '";
const ANTIGRAVITY_MCP_INIT_FAILED_REPLY =
  /^The MCP server '([a-zA-Z0-9_-]+)' failed to initialize(?::\s*([\s\S]*?))?\.\s*Fix the MCP server, or remove it from your configuration and start a new session, to continue\.$/u;

export interface AcpMcpInitFailure {
  server: string;
  reason: string;
}

export function mcpServerNoticeFacts(server: string, provider: string) {
  return server === "composio"
    ? noticeFailure("chat.notice.acpMcpAppsFailed", { provider })
    : noticeFailure("chat.notice.acpMcpServerFailed", { server, provider });
}

function mcpStartFailure(message: string, provider: string) {
  const server = MCP_START_FAILED.exec(message)?.[1];
  if (!server) return null;
  return mcpServerNoticeFacts(server, provider);
}

/** Whether buffered initial assistant chunks could still complete into Antigravity's synthetic MCP init error reply. */
export function couldStillBeAntigravityMcpInitReply(trimmed: string): boolean {
  if (!trimmed) return true;
  if (trimmed.length > 2048) return false;
  if (trimmed.length < ANTIGRAVITY_MCP_INIT_PREFIX.length) return ANTIGRAVITY_MCP_INIT_PREFIX.startsWith(trimmed);
  if (!trimmed.startsWith(ANTIGRAVITY_MCP_INIT_PREFIX)) return false;
  const afterPrefix = trimmed.slice(ANTIGRAVITY_MCP_INIT_PREFIX.length);
  const quote = afterPrefix.indexOf("'");
  if (quote === -1) return /^[a-zA-Z0-9_-]*$/u.test(afterPrefix);
  if (quote === 0 || !/^[a-zA-Z0-9_-]+$/u.test(afterPrefix.slice(0, quote))) return false;
  const rest = afterPrefix.slice(quote + 1);
  const marker = " failed to initialize";
  if (rest.length <= marker.length) return marker.startsWith(rest);
  if (!rest.startsWith(marker)) return false;
  const next = rest[marker.length];
  return next === ":" || next === ".";
}

export function parseAntigravityMcpInitReply(text: string): AcpMcpInitFailure | null {
  const match = ANTIGRAVITY_MCP_INIT_FAILED_REPLY.exec(text.trim());
  if (!match) return null;
  return { server: match[1]!, reason: (match[2] ?? "").trim() || "failed to initialize" };
}

/** A failure the agent reported as an ordinary reply, already in the words the person reads. */
export class AcpReportedFailure extends Error {
  readonly facts: { message: string; text?: ServerText; limitResetsAt?: number };
  readonly acpUsageLimit: boolean;
  readonly mcpInitFailure?: AcpMcpInitFailure;

  constructor(
    facts: { message: string; text?: ServerText; limitResetsAt?: number },
    usageLimit: boolean,
    mcpInitFailure?: AcpMcpInitFailure,
  ) {
    super(facts.message);
    this.facts = facts;
    this.acpUsageLimit = usageLimit;
    this.mcpInitFailure = mcpInitFailure;
  }
}

export function reportedMcpInitFailureFromReply(text: string, provider: string): AcpReportedFailure | undefined {
  const parsed = parseAntigravityMcpInitReply(text);
  if (!parsed) return undefined;
  return new AcpReportedFailure(mcpServerNoticeFacts(parsed.server, provider), false, parsed);
}

export function extractAcpMcpInitFailure(error: unknown, replyText?: string): AcpMcpInitFailure | null {
  const fromReply = replyText ? parseAntigravityMcpInitReply(replyText) : null;
  if (error instanceof AcpReportedFailure && error.mcpInitFailure) {
    const { server, reason } = error.mcpInitFailure;
    const richer = fromReply?.server === server && fromReply.reason.length > reason.length ? fromReply.reason : reason;
    return { server, reason: richer || "failed to initialize" };
  }
  const message = error instanceof Error ? error.message : String(error);
  const dshServer = MCP_START_FAILED.exec(message)?.[1];
  if (dshServer) return { server: dshServer, reason: "initial connection or tool synchronization failed" };
  return fromReply;
}

export function acpRuntimeFailure(error: unknown, provider: string, account?: { message?: string; text?: ServerText }) {
  if (account?.message !== undefined) return { message: account.message, text: account.text };
  if (error instanceof AcpReportedFailure) return error.facts;
  const message = error instanceof Error ? error.message : String(error);
  // Account wording, when given, wins over the MCP rewrite.
  const mcp = account?.text ? null : mcpStartFailure(message, provider);
  if (mcp) return mcp;
  const failure = engineFailure(provider, message) ?? { message };
  const text = account?.text ?? runtimeErrorText(error) ?? failure.text;
  return text ? { ...failure, text } : failure;
}
