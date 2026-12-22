import type { ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { removeTempDir, waitForExit } from "../../server/testing/cleanup.ts";
import { childHealth, freePortBlock } from "../../server/testing/ports.ts";

/** A new server can lose a probed port before it binds. A restart must keep the origin that was paired. */
function fixtureServers(prefix: string) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const children = new Set<ChildProcess>();
  const bound = new Map<string, number>();
  const base = (name: string) => {
    const port = bound.get(name);
    if (!port) throw new Error(`${name} has not started`);
    return `http://127.0.0.1:${port}`;
  };

  async function start(name: string, spawn: (port: number) => ChildProcess, append: (line: string) => void): Promise<ChildProcess> {
    const paired = bound.get(name);
    for (let attempt = 0; ; attempt++) {
      const port = paired ?? await freePortBlock([0, 1]);
      const child = spawn(port);
      children.add(child);
      child.once("close", () => children.delete(child));
      let output = "";
      const log = (chunk: Buffer) => { output = (output + chunk).slice(-4096); append(chunk.toString()); };
      child.stdout?.on("data", log);
      child.stderr?.on("data", log);
      let failed: Error | undefined;
      child.once("error", (error) => { failed = error; });
      const deadline = Date.now() + 30_000;
      let collision = false;
      while (Date.now() < deadline && !failed && child.exitCode === null && child.signalCode === null) {
        const health = await childHealth(`http://127.0.0.1:${port}`, child.pid);
        if (health === "ready") {
          bound.set(name, port);
          return child;
        }
        if (health === "foreign") { collision = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await waitForExit(child, { signal: "SIGTERM" });
      if (failed) throw failed;
      if (!collision && !output.includes("listen EADDRINUSE")) throw new Error(`${name} did not start:\n${output}`);
      if (paired || attempt >= 3) throw new Error(`${name} lost port ${port} to another instance`);
    }
  }

  async function close() {
    await Promise.all(Array.from(children, (child) => waitForExit(child, { signal: "SIGTERM" })));
    await removeTempDir(root);
  }
  return { root, base, start, close };
}

export type FixtureServers = ReturnType<typeof fixtureServers>;

/** A later startup failure must also release the siblings that have already started. */
export async function launchFixtureServers<T>(prefix: string, setup: (servers: FixtureServers) => Promise<T>): Promise<T> {
  const servers = fixtureServers(prefix);
  try { return await setup(servers); }
  catch (error) { await servers.close(); throw error; }
}
