import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createListFront, readListRecord, secretValues, writeListRecord, type ListRecord } from "./mcp-list-front.ts";

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function cached() {
  const dir = mkdtempSync(join(tmpdir(), "omb-front-"));
  homes.push(dir);
  const file = join(dir, "demo.config.json");
  const server: Array<{ id: string | number; method: string }> = [];
  const client: Array<{ id: number; result?: { isError?: boolean } }> = [];
  const init = { result: { capabilities: { tools: {} } } };
  const tools = { result: { tools: [{ name: "read" }, { name: "old" }] } };
  expect(writeListRecord(file, { v: 1, savedAt: Date.now(), protocol: null, answers: { initialize: init, "tools/list": tools } }, [])).toBe(true);
  const front = createListFront({ file, label: "Demo", toServer: line => server.push(JSON.parse(line)), toClient: line => client.push(JSON.parse(line)) });
  const request = (id: number, method: string, params?: object) => front.fromClient(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  const answer = (id: string | number, reply: object) => front.fromServer(JSON.stringify({ jsonrpc: "2.0", id, ...reply }));
  const call = (id: number, name: string) => request(id, "tools/call", { name, arguments: {} });
  const calls = () => server.filter(frame => frame.method === "tools/call").map(frame => frame.id);
  request(1, "initialize");
  front.fromClient(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  request(2, "tools/list");
  expect(client[1]).toMatchObject(tools);
  return { file, client, server, init, tools, call, calls, answer, request };
}

it.each(["initialize", "tools/list", "invalid list"])("refuses cached and later calls when the real server fails at %s", (step) => {
  const { file, client, server, init, call, calls, answer } = cached();
  const error = { error: { code: -32603, message: "offline" } };
  call(3, "read");
  expect(calls()).toEqual([]);
  if (step === "initialize") answer(server[0]!.id, error);
  else {
    answer(server[0]!.id, init);
    answer(server.at(-1)!.id, step === "tools/list" ? error : { result: { tools: "invalid" } });
  }
  call(4, "read");
  expect(calls()).toEqual([]);
  for (const id of [3, 4]) expect(client.find(frame => frame.id === id)?.result?.isError).toBe(true);
  expect(existsSync(file)).toBe(false);
});

it("rechecks removed tools on each live list, including across pages", () => {
  const { client, server, init, tools, call, calls, answer, request } = cached();
  call(3, "old");
  call(4, "read");
  answer(server[0]!.id, init);
  const visible = { tools: [{ name: "read" }] };
  answer(server.at(-1)!.id, { result: visible });
  expect(calls()).toEqual([4]);
  expect(client.find(frame => frame.id === 3)?.result?.isError).toBe(true);
  request(5, "tools/list");
  answer(5, { result: visible });
  call(6, "old");
  expect(calls()).toEqual([4]);
  request(7, "tools/list");
  answer(7, { result: { ...visible, nextCursor: "more" } });
  call(8, "old");
  expect(calls()).toEqual([4]);
  request(9, "tools/list", { cursor: "more" });
  answer(9, { result: { tools: [{ name: "old" }] } });
  call(10, "old");
  call(11, "read");
  expect(calls()).toEqual([4, 10, 11]);
  request(12, "tools/list");
  answer(12, tools);
  call(13, "old");
  expect(calls()).toEqual([4, 10, 11, 13]);
});

it("lets the client recover after a failed list only with a valid new first page", () => {
  const { server, init, tools, call, calls, answer, request } = cached();
  answer(server[0]!.id, init);
  answer(server.at(-1)!.id, { error: { code: -32603 } });
  request(3, "tools/list", { cursor: "orphaned" });
  answer(3, tools);
  call(4, "read");
  expect(calls()).toEqual([]);
  request(5, "tools/list");
  answer(5, tools);
  call(6, "read");
  expect(calls()).toEqual([6]);
  request(7, "tools/list");
  answer(7, { result: { tools: [null] } });
  call(8, "read");
  expect(calls()).toEqual([6]);
});

it("ignores malformed handshakes and partial catalogs on disk", () => {
  const { file, tools, init } = cached();
  for (const answers of [
    { initialize: "bad", "tools/list": tools },
    { initialize: init, "tools/list": { result: { tools: [null] } } },
    { initialize: init, "tools/list": { result: { ...tools.result, nextCursor: "more" } } },
  ]) {
    writeFileSync(file, JSON.stringify({ v: 1, savedAt: Date.now(), answers }));
    expect(readListRecord(file)).toBeNull();
    expect(existsSync(file)).toBe(false);
  }
});

it.skipIf(process.platform === "win32")("does not follow a link in place of a cached catalog", () => {
  const { file } = cached();
  const link = file + ".link";
  symlinkSync(file, link);
  expect(readListRecord(link)).toBeNull();
  expect(readListRecord(file)).not.toBeNull();
});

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
