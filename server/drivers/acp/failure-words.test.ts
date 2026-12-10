import { describe, expect, it } from "vitest";
import {
  acpRuntimeFailure, couldStillBeAntigravityMcpInitReply, extractAcpMcpInitFailure, parseAntigravityMcpInitReply, reportedMcpInitFailureFromReply,
} from "./failure-words.ts";

describe("acpRuntimeFailure: an MCP server that failed to connect at session start", () => {
  it("says the connected apps could not be set up when dsh's composio client fails", () => {
    const error = new Error("Internal error: mcp-client(composio): initial connection or tool synchronization failed (session/new)");
    expect(acpRuntimeFailure(error, "DeepSeek Harness")).toMatchObject({
      message: "Connected apps couldn't be set up, so DeepSeek Harness couldn't start this reply. Try again, or switch this bot to another AI.",
      text: { key: "chat.notice.acpMcpAppsFailed", params: { provider: "DeepSeek Harness" } },
    });
  });

  it("names any other MCP server that could not be set up", () => {
    const error = new Error("mcp-client(github): initial connection or tool synchronization failed");
    expect(acpRuntimeFailure(error, "DeepSeek Harness")).toMatchObject({
      message: "The \"github\" MCP server couldn't be set up, so DeepSeek Harness couldn't start this reply. Try again, or switch this bot to another AI.",
      text: { key: "chat.notice.acpMcpServerFailed", params: { server: "github", provider: "DeepSeek Harness" } },
    });
  });

  it("leaves other errors as they were", () => {
    expect(acpRuntimeFailure(new Error("mcp-client(composio): tool call failed"), "DeepSeek Harness"))
      .toEqual({ message: "mcp-client(composio): tool call failed" });
    expect(acpRuntimeFailure(new Error("Something else broke"), "Grok")).toEqual({ message: "Something else broke" });
  });

  it("keeps the error when the MCP failure is only quoted in other diagnostics", () => {
    const message = "Internal error: model request failed; earlier: mcp-client(composio): initial connection or tool synchronization failed (session/prompt)";
    expect(acpRuntimeFailure(new Error(message), "DeepSeek Harness")).toEqual({ message });
  });

  it("keeps account wording that comes without a message", () => {
    const error = new Error("mcp-client(composio): initial connection or tool synchronization failed");
    const text = { key: "chat.notice.acpNoReason", params: { provider: "DeepSeek Harness" } } as const;
    expect(acpRuntimeFailure(error, "DeepSeek Harness", { text })).toEqual({ message: error.message, text });
  });

  it("holds only genuine Antigravity MCP init failure prefixes and parses all ACP MCP init failure formats", () => {
    expect(couldStillBeAntigravityMcpInitReply("")).toBe(true);
    expect(couldStillBeAntigravityMcpInitReply("The MCP ")).toBe(true);
    expect(couldStillBeAntigravityMcpInitReply("The MCP server 'airjelly")).toBe(true);
    expect(couldStillBeAntigravityMcpInitReply("The MCP server 'airjelly' failed to initialize: timeout")).toBe(true);
    expect(couldStillBeAntigravityMcpInitReply("Hello there")).toBe(false);
    expect(couldStillBeAntigravityMcpInitReply("The answer is 42")).toBe(false);
    expect(couldStillBeAntigravityMcpInitReply("The MCP server 'airjelly' is working fine")).toBe(false);

    const agyText = "The MCP server 'airjelly' failed to initialize: context deadline exceeded. Fix the MCP server, or remove it from your configuration and start a new session, to continue.";
    expect(parseAntigravityMcpInitReply(agyText)).toEqual({ server: "airjelly", reason: "context deadline exceeded" });
    const reported = reportedMcpInitFailureFromReply(agyText, "Google Gemini (Antigravity)");
    expect(reported?.mcpInitFailure).toEqual({ server: "airjelly", reason: "context deadline exceeded" });
    expect(extractAcpMcpInitFailure(reported)).toEqual({ server: "airjelly", reason: "context deadline exceeded" });
    expect(extractAcpMcpInitFailure(new Error("Internal error: mcp-client(airjelly): initial connection or tool synchronization failed (session/new)")))
      .toEqual({ server: "airjelly", reason: "initial connection or tool synchronization failed" });
  });
});
