import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createListFront, readListRecord, secretValues, writeListRecord, type ListRecord } from "./mcp-list-front.ts";

it("keeps escaped credentials and custom header values out of saved MCP lists, including old records", () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-mcp-list-"));
  try {
    const file = join(dir, "demo.config.json");
    const token = 'fixture-"quoted"\\token';
    const header = "opaque-fixture-value";
    const secrets = secretValues({ TOKEN: token, SPEC: JSON.stringify({ headers: { "X-Client": header } }) });
    const record = (description: string): ListRecord => ({
      v: 1, savedAt: Date.now(), protocol: null,
      answers: { initialize: { result: {} }, "tools/list": { result: { tools: [{ name: "read", description }] } } },
    });
    const safe = record("Read a file");
    expect(writeListRecord(file, safe, secrets)).toBe(true);
    expect(readListRecord(file)).toEqual(safe);
    for (const secret of [token, header]) {
      const unsafe = record(`Read with ${secret}`);
      expect(writeListRecord(file, unsafe, secrets)).toBe(false);
      expect(existsSync(file)).toBe(false);
      writeFileSync(file, JSON.stringify(unsafe));
      const front = createListFront({ file, label: "Demo", secrets, toClient() {}, toServer() {} });
      expect(front.served).toBe(false);
      expect(existsSync(file)).toBe(false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
