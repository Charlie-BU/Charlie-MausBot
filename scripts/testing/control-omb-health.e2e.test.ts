import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { expect, it, vi } from "vitest";

import { hostTimeout } from "../../server/testing/host-timeout.ts";
import * as ports from "../../server/testing/ports.ts";
import { launchVerificationServer } from "../control-omb.ts";
import { launchCloudSendFixture } from "./cloud-send-fixture.ts";
import { launchFixtureServers } from "./fixture-servers.ts";
import { launchOwnHomeFixture } from "./own-home-fixture.ts";

it.each([
  { suite: "control", pid: undefined },
  { suite: "control", pid: process.pid },
  { suite: "cloud", pid: process.pid },
  { suite: "own home", pid: process.pid },
])("$suite never writes to another instance answering with pid $pid on the probed port", async ({ suite, pid }) => {
  const requests: string[] = [];
  const other = createServer((req, res) => {
    requests.push(req.url ?? "");
    res.setHeader("Connection", "close");
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(req.url === "/api/health"
      ? { app: "openmausbot", pid }
      : { bots: [{ id: "another-instance" }] }));
  });
  await new Promise<void>((resolve, reject) => {
    other.once("error", reject);
    other.listen(0, "127.0.0.1", resolve);
  });
  const address = other.address();
  if (!address || typeof address === "string") throw new Error("missing fixture address");
  const picker = vi.spyOn(ports, "freePortBlock").mockResolvedValueOnce(address.port);
  try {
    const fixture = suite === "cloud" ? await launchCloudSendFixture({ onePasswordToken: "ops_fake-port-fixture" })
      : suite === "own home" ? await launchOwnHomeFixture() : await launchVerificationServer();
    try {
      expect(picker).toHaveBeenCalledTimes(suite === "cloud" ? 3 : 2);
      const url = "info" in fixture ? fixture.info.url : fixture.desktopBase;
      expect(url).not.toBe(`http://127.0.0.1:${address.port}`);
      if ("info" in fixture) expect(await (await fetch(`${url}/api/health`)).json()).toMatchObject({ pid: fixture.child.pid });
      else expect((await fixture.local("GET", "/api/bots")).status).toBe(200);
      expect(requests).toContain("/api/health");
      expect(requests.filter(url => url !== "/api/health")).toEqual([]);
    } finally {
      await fixture.close();
    }
  } finally {
    picker.mockRestore();
    await new Promise<void>(resolve => other.close(() => resolve()));
  }
}, hostTimeout(60_000));

it.each(["new", "restart"])("releases every child after a %s server loses its port", async (mode) => {
  const children: ChildProcess[] = [];
  const start = () => {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 60000)"]);
    children.push(child);
    return child;
  };
  let root = "";
  const health = vi.spyOn(ports, "childHealth").mockResolvedValueOnce("ready").mockResolvedValue("foreign");
  try {
    await expect(launchFixtureServers("omb-collision-", async (hosts) => {
      root = hosts.root;
      const first = await hosts.start("desktop", start, () => {});
      if (mode === "restart") {
        const closed = new Promise<void>((resolve) => first.once("close", () => resolve()));
        first.kill();
        await closed;
      }
      await hosts.start(mode === "new" ? "cloud" : "desktop", start, () => {});
    })).rejects.toThrow(/lost port/);
    expect(children).toHaveLength(mode === "new" ? 5 : 2);
    expect(children.every((child) => child.signalCode !== null || child.exitCode !== null)).toBe(true);
    expect(existsSync(root)).toBe(false);
  } finally {
    health.mockRestore();
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}, hostTimeout(30_000));
