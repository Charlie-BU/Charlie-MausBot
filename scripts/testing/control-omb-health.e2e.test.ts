import { createServer } from "node:http";
import { expect, it, vi } from "vitest";

import { hostTimeout } from "../../server/testing/host-timeout.ts";
import * as ports from "../../server/testing/ports.ts";
import { launchVerificationServer } from "../control-omb.ts";

it.each([undefined, process.pid])("never writes to another instance answering with pid %s on the probed port", async pid => {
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
    const fixture = await launchVerificationServer();
    try {
      expect(requests).toContain("/api/health");
      expect(requests.filter(url => url !== "/api/health")).toEqual([]);
      expect(picker).toHaveBeenCalledTimes(2);
      expect(fixture.info.url).not.toBe(`http://127.0.0.1:${address.port}`);
      expect(await (await fetch(`${fixture.info.url}/api/health`)).json()).toMatchObject({ pid: fixture.child.pid });
    } finally {
      await fixture.close();
    }
  } finally {
    picker.mockRestore();
    await new Promise<void>(resolve => other.close(() => resolve()));
  }
}, hostTimeout(60_000));
