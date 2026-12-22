import { randomUUID } from "node:crypto";
import { cliToLaunch } from "../cli-version-probe.ts";
import { findCliCandidates } from "../env-path.ts";
import { killCliTree } from "../procs.ts";
import { ProtocolLines } from "../stdio-lines.ts";
import { BACKGROUND_SETTINGS, spawnBackgroundCall } from "./claude-background.ts";

const MAX_OUTPUT = 256 * 1024;

/** Read only the subscription's control response. No user turn, hooks, project, tools or fallback to stored credentials. */
export async function readClaudePlanUsage(cli: string, env: NodeJS.ProcessEnv, timeoutMs = 15_000): Promise<unknown> {
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_BASE_URL ||
      env.CLAUDE_CODE_USE_BEDROCK === "1" || env.CLAUDE_CODE_USE_VERTEX === "1" || env.CLAUDE_CODE_USE_FOUNDRY === "1") return null;
  const id = randomUUID();
  const command = cliToLaunch(cli, findCliCandidates(cli, env.PATH ?? "")[0]);
  const { child, removeCwd } = spawnBackgroundCall(command, [
    "-p", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
    "--settings", BACKGROUND_SETTINGS, "--setting-sources", "project", "--tools", "",
    "--strict-mcp-config", "--no-session-persistence",
  ], { ...env, CLAUDE_CODE_SAFE_MODE: "1" });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reading: unknown;
  let stopped = false;
  try {
    reading = await new Promise<unknown>((resolve, reject) => {
      const fail = () => reject(new Error("Claude could not read its usage"));
      timer = setTimeout(fail, timeoutMs);
      const lines = new ProtocolLines(MAX_OUTPUT);
      let bytes = 0;
      child.on("error", fail);
      child.on("close", fail);
      child.stderr.resume();
      child.stdin.on("error", fail);
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT) return fail();
        if (!lines.push(chunk, line => {
          if (!line.trim()) return;
          try {
            const frame = JSON.parse(line);
            if (frame?.type !== "control_response" || frame.response?.request_id !== id) return;
            const reply = frame.response;
            if (reply.subtype === "success") resolve(reply.response ?? null);
            else if (reply.error_code === "unsupported_request") resolve(null);
            else fail();
          } catch { fail(); }
        })) fail();
      });
      child.stdin.write(JSON.stringify({ type: "control_request", request_id: id, request: { subtype: "get_usage" } }) + "\n");
    });
  } finally {
    clearTimeout(timer);
    try {
      stopped = await killCliTree(child, 1_000);
    } finally { removeCwd(); }
  }
  if (!stopped) throw new Error("Claude usage process did not stop");
  return reading;
}
