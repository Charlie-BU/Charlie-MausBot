import type { IncomingMessage } from "node:http";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";

import { clientJSON } from "./client-json.ts";
import { onParsedBody, parsedBodyOf, readBody } from "./http.ts";

const request = (chunks: Buffer[]) => Readable.from(chunks) as unknown as IncomingMessage;

function splitInsideCharacter(bytes: Buffer, from: number): [Buffer, Buffer] {
  let cut = from;
  while ((bytes[cut]! & 0xc0) !== 0x80) cut += 1;
  return [bytes.subarray(0, cut), bytes.subarray(cut)];
}

it("keeps old broken previews readable without rewriting literal escapes or stored messages", () => {
  const text = "📱\\ud83d\\\\\ud83d-\udc00";
  const message = { text, digest: { reply: "报告\ud83d" }, code: JSON.stringify({ text }) };
  expect(JSON.parse(clientJSON({ messages: [message] })).messages).toEqual([
    { text: "📱\\ud83d\\\\�-�", digest: { reply: "报告�" }, code: message.code },
  ]);
  expect(message.digest.reply).toBe("报告\ud83d");
  expect(clientJSON({ text: "📱\\ud83d" })).toBe(JSON.stringify({ text: "📱\\ud83d" }));
});

describe("readBody", () => {
  it("rejects a throwing body check without letting the exception escape the end callback", async () => {
    const req = new EventEmitter() as IncomingMessage;
    const error = new Error("body check failed");
    onParsedBody(req, () => { throw error; });
    const body = readBody(req);
    const rejected = expect(body).rejects.toBe(error);
    req.emit("data", Buffer.from('{"threadId":"private"}'));
    expect(() => req.emit("end")).not.toThrow();
    await rejected;
    expect(parsedBodyOf(req)).toBeUndefined();
  });

  it("keeps a character whole when a chunk boundary splits it", async () => {
    const text = "مرحبا بالعالم 中文 😀 ".repeat(50);
    const bytes = Buffer.from(JSON.stringify({ text }));
    const body = await readBody(request(splitInsideCharacter(bytes, 100)));
    expect(body.text).toBe(text);
  });

  it("keeps every character whole across many small chunks", async () => {
    const text = "مرحبا 中文 😀".repeat(20);
    const bytes = Buffer.from(JSON.stringify({ text }));
    const chunks: Buffer[] = [];
    for (let at = 0; at < bytes.length; at += 7) chunks.push(bytes.subarray(at, at + 7));
    const body = await readBody(request(chunks));
    expect(body.text).toBe(text);
  });

  it("still refuses a body over the limit", async () => {
    const bytes = Buffer.from(JSON.stringify({ text: "中".repeat(100) }));
    await expect(readBody(request(splitInsideCharacter(bytes, 10)), 64)).rejects.toMatchObject({ status: 413 });
  });
});
