import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCliProbeCache, probedProgram } from "./cli-probe-cache.ts";
import type { execCli } from "./procs.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) removeTempDir(dir); });

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "omb-probe-cache-"));
  dirs.push(directory);
  const file = join(directory, "cache.json");
  const program = join(directory, "example.exe");
  writeFileSync(program, "fixture", { mode: 0o700 });
  const run = vi.fn<typeof execCli>((_cli, args, _opts, cb) => cb(null, args[0] === "--version" ? "1.0.0" : "account state"));
  const fresh = () => createCliProbeCache({ file, appVersion: "fixture", run, unsettled: () => false });
  const probe = (command: string, cache = fresh()) => new Promise<string>((resolve, reject) => {
    cache.exec(`"${program}"`, [command], {}, (err, out) => err ? reject(err) : resolve(out));
  });
  return { run, program, file, probe, fresh };
}

describe("desktop CLI probe cache", () => {
  it("keeps a successful version across restarts, never an account check, and notices a replaced program", async () => {
    const { run, program, file, probe } = fixture();
    await probe("--version");
    await probe("--version");
    expect(run).toHaveBeenCalledOnce();
    await probe("status");
    await probe("status");
    expect(run).toHaveBeenCalledTimes(3);
    expect(readFileSync(file, "utf8")).not.toContain("account state");
    writeFileSync(program, "replaced fixture");
    await probe("--version");
    expect(run).toHaveBeenCalledTimes(4);
  });

  it("rejects persisted entries larger than a live probe can save", async () => {
    const { run, file, probe } = fixture();
    await probe("--version");
    const data = JSON.parse(readFileSync(file, "utf8"));
    data.entries[0][1].stdout = "v".repeat(64 * 1024 + 1);
    writeFileSync(file, JSON.stringify(data));
    expect(await probe("--version")).toBe("1.0.0");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("treats an oversized cache as a miss, even when the tail contains a matching entry", async () => {
    const { run, file, probe } = fixture();
    await probe("--version");
    writeFileSync(file, " ".repeat(8 * 1024 * 1024) + readFileSync(file, "utf8"));
    await probe("--version");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.skipIf(process.platform === "win32")("never opens a non-file to inspect an interpreter", () => {
    expect(probedProgram("/dev/null", {})).toBeNull();
  });

  it("a probe started before reset cannot put back its stale result", async () => {
    const { run, probe, fresh } = fixture();
    const cache = fresh();
    let finish!: () => void;
    run.mockImplementationOnce((_cli, _args, _opts, cb) => { finish = () => cb(null, "old"); });
    const old = probe("--version", cache);
    cache.forget();
    finish();
    expect(await old).toBe("old");
    expect(await probe("--version", cache)).toBe("1.0.0");
  });
});
