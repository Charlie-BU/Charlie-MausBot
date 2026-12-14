import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { coldIndex, coldFolder, maintainCodex, prepareCodexTurn } from "./codex-cold.ts";

describe.runIf(process.platform === "linux")("Codex rollout storage", () => {
  let home: string, root: string, folder: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "cold-"));
    root = join(home, coldFolder);
    folder = join(home, "sessions/2026/01/02");
    mkdirSync(root);
    mkdirSync(folder, { recursive: true });
  });
  afterEach(() => rmSync(home, { force: true, recursive: true }));

  function session(days: number, id = randomUUID()) {
    const file = join(folder, `rollout-2026-01-02T11-00-00-${id}.jsonl`);
    const data = JSON.stringify({ type: "session_meta", payload: { id } }) + "\n";
    writeFileSync(file, data);
    const time = new Date(Date.now() - days * 86400000);
    utimesSync(file, time, time);
    return { id, file, data, dir: join(root, id) };
  }

  it("uses exactly three GiB by default without reading sparse test data", async () => {
    const old = session(2), recent = session(1);
    const budget = 3 * 1024 ** 3;
    truncateSync(recent.file, budget - old.data.length);
    expect(await maintainCodex(home, "plan")).toMatchObject({ hotBytes: budget, selected: 0 });
    truncateSync(recent.file, budget);
    expect(await maintainCodex(home, "plan")).toMatchObject({ selectedBytes: old.data.length, selected: 1 });
  });

  it("plans without changes and evicts oldest first even under seven days", async () => {
    const old = session(14), warm = session(7), recent = session(2), newest = session(1);
    expect(await maintainCodex(home, "plan")).toMatchObject({ candidates: 1, selected: 1 });
    expect(existsSync(old.file)).toBe(true);
    expect(await maintainCodex(home, "apply", newest.data.length)).toMatchObject({ selected: 3, overBudget: false });
    expect([old, warm, recent].every(x => !existsSync(x.file))).toBe(true);
    expect(existsSync(newest.file)).toBe(true);
    expect(await maintainCodex(home, "verify")).toMatchObject({ cold: 3 });
    (await prepareCodexTurn(home, warm.id))();
    expect(readFileSync(warm.file, "utf8")).toBe(warm.data);
    expect(await maintainCodex(home, "rollback")).toMatchObject({ restored: 2 });
    expect(readFileSync(old.file, "utf8")).toBe(old.data);
    expect(readFileSync(recent.file, "utf8")).toBe(recent.data);
    expect(await maintainCodex(home, "rollback")).toMatchObject({ restored: 0 });
  });

  it("blocks maintenance across concurrent turns and releases on failure", async () => {
    const old = session(20);
    const a = await prepareCodexTurn(home, old.id), b = await prepareCodexTurn(home, null);
    a();
    await expect(maintainCodex(home, "apply")).rejects.toThrow(/busy/);
    b();
    await maintainCodex(home, "apply");
    const packed = join(old.dir, readdirSync(old.dir)[0]);
    writeFileSync(packed, "bad");
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow();
    expect(existsSync(old.file)).toBe(false);
    expect(existsSync(packed)).toBe(true);
    await expect(maintainCodex(home, "verify")).rejects.toThrow(/header|compressed|gzip/i);
  });

  it("recovers the committed-before-unlink window but never overwrites divergent hot data", async () => {
    const old = session(20);
    await maintainCodex(home, "apply");
    writeFileSync(old.file, "new");
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow(/Conflicting/);
    expect(readFileSync(old.file, "utf8")).toBe("new");
    writeFileSync(old.file, old.data);
    (await prepareCodexTurn(home, old.id))();
    expect(existsSync(old.dir)).toBe(false);
  });

  it("skips native writers and detects missing objects after restart", async () => {
    const old = session(20);
    const locks = join(home, "thread-writer-locks");
    mkdirSync(locks);
    writeFileSync(join(locks, old.id + ".lock"), "");
    expect(await maintainCodex(home, "apply", 0)).toMatchObject({ active: 1, selected: 0, overBudget: true });
    rmSync(locks, { recursive: true });
    await maintainCodex(home, "apply");
    renameSync(old.dir, join(home, "away"));
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow();
    await expect(maintainCodex(home, "verify")).rejects.toThrow(/Missing cold object/);
  });

  it("leaves the hot file untouched on identity mismatch", async () => {
    const old = session(20);
    writeFileSync(old.file, '{}\n');
    await expect(maintainCodex(home, "apply", 0)).rejects.toThrow(/metadata/);
    expect(readFileSync(old.file, "utf8")).toBe('{}\n');
    expect(readdirSync(root)).toEqual([]);
  });

  it("rejects a forged size and linked paths", async () => {
    const old = session(20);
    await maintainCodex(home, "apply");
    const packed = join(old.dir, readdirSync(old.dir)[0]);
    renameSync(packed, packed.replace(".jsonl." + old.data.length, ".jsonl.999999999999999"));
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow(/index mismatch/);
    writeFileSync(join(home, coldIndex, old.id), readdirSync(old.dir)[0]);
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow(/Insufficient/);
    rmSync(old.dir, { recursive: true });
    symlinkSync(folder, old.dir);
    await expect(prepareCodexTurn(home, old.id)).rejects.toThrow(/Unsafe/);
  });
});
