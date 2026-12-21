import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { CdpBrowser } from "../cdp/browser.ts";
import { CdpProtocolError, DriverError } from "../cdp/errors.ts";
import { remountCookies, snapshotCookies } from "./cookie-jar.ts";

const folders: string[] = [];
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function mount(write: (names: string[]) => void) {
  const dir = mkdtempSync(join(tmpdir(), "omb-cookie-restore-"));
  folders.push(dir);
  const names = Array.from({ length: 500 }, (_, i) => "session" + i);
  const cookies = names.map((name) => ({ name, value: "test", domain: "example.com", path: "/", secure: true }));
  const send = async (method: string, args: { cookies?: { name: string }[] }) => {
    if (method === "Storage.getCookies") return { cookies };
    write(args.cookies!.map(({ name }) => name));
  };
  const browser = { connection: { root: { send } } } as unknown as CdpBrowser;
  expect(await snapshotCookies(browser, dir, "bot:test")).toBe(500);
  cookies.length = 0;
  return remountCookies(browser, dir, "bot:test");
}

it("does not retry a timed-out batch once per cookie", async () => {
  const write = vi.fn(() => { throw new DriverError("timeout", "unanswered", { unanswered: true }); });
  expect(await mount(write)).toBe(0);
  expect(write).toHaveBeenCalledTimes(1);
});

it("isolates a rejected cookie and restores the rest in batches", async () => {
  const write = vi.fn((names: string[]) => {
    if (names.includes("session99")) throw new CdpProtocolError("Storage.setCookies", "Invalid cookie fields", -32602);
  });
  expect(await mount(write)).toBe(499);
  expect(write.mock.calls.length).toBeLessThan(25);
});
