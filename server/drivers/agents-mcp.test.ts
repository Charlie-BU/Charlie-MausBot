import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { agentsMcp } from "./agents-mcp.ts";

describe("agentsMcp tool receipts", () => {
  it("marks delegated passthrough errors as failed in timing receipts without leaking raw output", async () => {
    const receipts: Array<Record<string, unknown>> = [];
    let fail = false;
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      if (req.url === "/api/internal/tool-timing") {
        receipts.push(JSON.parse(body) as Record<string, unknown>);
        res.end("{}");
        return;
      }
      expect(req.url).toBe("/api/internal/shared-computers");
      res.end(JSON.stringify({
        result: {
          content: [{ type: "text", text: fail ? "secret-refusal-text" : "ok" }],
          isError: fail,
        },
      }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const port = (server.address() as AddressInfo).port;
      const invoke = agentsMcp({
        OMB_HARNESS_URL: `http://127.0.0.1:${port}`,
        OMB_COMMS_TOKEN: "test-token",
        OMB_BOT_ID: "bot-1",
        OMB_THREAD_ID: "thread-1",
        OMB_SHARED_COMPUTERS_ENABLED: "1",
      });
      const call = (id: number) => invoke({
        id,
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          name: "shared_computer",
          arguments: { action: "computer_call", computer_id: randomUUID(), tool_name: "list_apps", arguments: {} },
        },
      });

      fail = false;
      const okReply = await call(1) as { result: { isError?: boolean } };
      expect(okReply.result.isError).toBe(false);
      expect(receipts).toHaveLength(1);
      expect(receipts[0]?.ok).toBe(true);
      expect(receipts[0]?.detail).toBe("computer call: list_apps");

      fail = true;
      const errReply = await call(2) as { result: { isError?: boolean; content: Array<{ text: string }> } };
      expect(errReply.result.isError).toBe(true);
      expect(errReply.result.content[0]?.text).toBe("secret-refusal-text");
      expect(receipts).toHaveLength(2);
      expect(receipts[1]?.ok).toBe(false);
      expect(receipts[1]?.error).toBe("The delegated tool returned an error.");
      expect(JSON.stringify(receipts[1])).not.toContain("secret-refusal-text");
    } finally {
      server.close();
    }
  });
});
