import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, createReadStream, createWriteStream, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, writeFileSync, readdirSync, realpathSync, renameSync, rmSync, statfsSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

export const coldFolder = ".omb-cold-v1";
export const coldIndex = ".omb-cold-index";
const uuid = "[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
const validId = new RegExp(`^${uuid}$`);
const rollout = new RegExp(`^rollout-(\\d{4})-(\\d{2})-(\\d{2})T\\d{2}-\\d{2}-\\d{2}-(${uuid})\\.jsonl$`);
const day = 86400000;
const reserve = 64 * 1024 ** 2;
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });

function directory(path: string) {
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path) throw Error("Unsafe Codex directory");
}

function regular(path: string) {
  const entry = lstatSync(path);
  if (!entry.isFile() || entry.nlink !== 1) throw Error("Unsafe rollout");
  return entry;
}

function sync(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

function space(path: string, bytes: number) {
  const fs = statfsSync(path);
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || fs.bavail * fs.bsize < bytes + reserve) throw Error("Insufficient Codex storage");
}

// Linux flock belongs to the open file description shared with the parent, even after flock exits.
function lock(path: string, shared = false) {
  directory(path);
  const fd = openSync(path, constants.O_DIRECTORY | constants.O_NOFOLLOW);
  const result = spawnSync("/usr/bin/flock", [shared ? "-sn" : "-xn", "3"], { stdio: ["ignore", "ignore", "ignore", fd] });
  if (result.status !== 0) { closeSync(fd); throw Error("Codex storage busy or flock unavailable"); }
  return () => closeSync(fd);
}

function location(home: string, name: string) {
  const match = rollout.exec(name);
  if (!match) throw Error("Invalid rollout name");
  const [, year, month, date, id] = match;
  return { id, file: join(home, "sessions", year, month, date, name) };
}

async function digest(path: string, size: number, compressed = false, target?: string) {
  const hash = createHash("sha256");
  let count = 0;
  const source = createReadStream(path);
  const sink = target ? createWriteStream(target, { flags: "wx", mode: 0o600 })
    : new Writable({ write(_chunk, _encoding, done) { done(); } });
  await pipeline(source, ...(compressed ? [createGunzip()] : []), async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      count += chunk.length;
      if (count > size) throw Error("Oversized rollout");
      hash.update(chunk);
      yield chunk;
    }
  }, sink);
  if (count !== size) throw Error("Short rollout");
  return hash.digest("hex");
}

function record(home: string, id: string) {
  if (!validId.test(id)) throw Error("Invalid Codex id");
  const dir = join(home, coldFolder, id);
  directory(dir);
  const names = readdirSync(dir);
  const fields = /^(.+\.jsonl)\.([1-9]\d*)\.([a-f0-9]{64})\.gz$/.exec(names[0]);
  if (names.length !== 1 || !fields || location(home, fields[1]).id !== id) throw Error("Invalid cold index");
  const packed = join(dir, names[0]);
  regular(packed);
  const receipt = join(home, coldIndex, id);
  if (stat(receipt)) {
    directory(dirname(receipt));
    if (regular(receipt).size > 255 || readFileSync(receipt, "utf8") !== names[0]) throw Error("Cold index mismatch");
  } else if (!stat(location(home, fields[1]).file)) throw Error("Missing cold index");
  return { dir, packed, size: Number(fields[2]), hash: fields[3], file: location(home, fields[1]).file };
}

function writer(home: string, id: string) {
  return !!stat(join(home, "thread-writer-locks", id + ".lock"));
}

async function checkIdentity(file: string, id: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(file, { end: 8 * 1024 ** 2 })) {
    const end = chunk.indexOf(10);
    chunks.push(end < 0 ? chunk : chunk.subarray(0, end));
    if (end >= 0) {
      let meta;
      try { meta = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { break; }
      if (meta?.type === "session_meta" && meta.payload?.id === id) return;
      break;
    }
  }
  throw Error("Invalid Codex metadata");
}

async function restore(home: string, id: string) {
  const root = join(home, coldFolder);
  const release = lock(join(root, id));
  try {
    const { dir, packed, size, hash, file } = record(home, id);
    if (writer(home, id)) throw Error("Active Codex writer");
    directory(dirname(file));
    const temp = join(dirname(file), `.restore-${id}`);
    if (stat(temp)) unlinkSync(temp);
    if (stat(file)) {
      if (regular(file).size !== size || await digest(file, size) !== hash) throw Error("Conflicting hot rollout");
    } else {
      space(dirname(file), size);
      try {
        if (await digest(packed, size, true, temp) !== hash) throw Error("Bad archive digest");
        await checkIdentity(temp, id);
        sync(temp);
        linkSync(temp, file);
      } finally { rmSync(temp, { force: true }); }
    }
    sync(file);
    sync(dirname(file));
    const receipt = join(home, coldIndex, id);
    if (stat(receipt)) {
      unlinkSync(receipt);
      sync(dirname(receipt));
    }
    const retired = join(root, `.done-${id}-${randomUUID()}`);
    renameSync(dir, retired);
    sync(root);
    rmSync(retired, { recursive: true });
  } finally { release(); }
}

export function managedCodexHome(home: string | null): home is string {
  return !!home && (!!stat(join(home, coldFolder)) || !!stat(join(home, coldIndex)));
}

export async function prepareCodexTurn(home: string, cursor: unknown) {
  const root = join(home, coldFolder);
  const release = lock(root, true);
  try {
    if (typeof cursor === "string" && validId.test(cursor) && (stat(join(root, cursor)) || stat(join(home, coldIndex, cursor)))) {
      await restore(home, cursor);
    }
    return release;
  } catch (error) { release(); throw error; }
}

async function archive(home: string, item: ReturnType<typeof location> & { size: number; ctimeMs: number }) {
  const { file, id, size, ctimeMs } = item;
  const root = join(home, coldFolder);
  const temp = join(root, `.stage-${id}-${randomUUID()}`);
  const dir = join(root, id);
  space(root, Math.ceil(size * 1.01));
  mkdirSync(temp, { mode: 0o700 });
  try {
    await checkIdentity(file, id);
    const hash = await digest(file, size);
    const packed = join(temp, `${basename(file)}.${size}.${hash}.gz`);
    await pipeline(createReadStream(file), createGzip(), createWriteStream(packed, { flags: "wx", mode: 0o600 }));
    sync(packed);
    if (await digest(packed, size, true) !== hash) throw Error("Archive verification failed");
    sync(temp);
    if (stat(dir) || regular(file).ctimeMs !== ctimeMs) throw Error("Rollout changed");
    renameSync(temp, dir);
    sync(root);
    const index = join(home, coldIndex);
    writeFileSync(join(index, id), basename(packed), { flag: "wx", mode: 0o600 });
    sync(join(index, id));
    sync(index);
    const bytes = regular(record(home, id).packed).size;
    if (writer(home, id) || regular(file).ctimeMs !== ctimeMs) throw Error("Rollout changed");
    unlinkSync(file);
    sync(dirname(file));
    return bytes;
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

export async function maintainCodex(home: string, mode: "plan" | "apply" | "verify" | "rollback", budget = 3 * 1024 ** 3) {
  const root = join(home, coldFolder);
  const release = lock(root);
  try {
    const index = join(home, coldIndex);
    if (mode === "apply" && !stat(index)) {
      mkdirSync(index, { mode: 0o700 });
      sync(home);
    }
    if (stat(index)) {
      directory(index);
      for (const id of readdirSync(index)) {
        if (!validId.test(id) || !stat(join(root, id))) throw Error("Missing cold object");
      }
    }
    let cold = 0, packedBytes = 0, restored = 0;
    for (const id of readdirSync(root)) {
      if (new RegExp(`^\\.(stage|done)-${uuid}-${uuid}$`).test(id)) {
        if (mode === "apply" || mode === "rollback") rmSync(join(root, id), { recursive: true });
        continue;
      }
      const entry = record(home, id);
      if (await digest(entry.packed, entry.size, true) !== entry.hash) throw Error("Bad archive digest");
      if (mode === "rollback" || (mode === "apply" && stat(entry.file))) {
        await restore(home, id);
        restored++;
      } else {
        cold++;
        packedBytes += regular(entry.packed).size;
      }
    }
    if (mode === "verify" || mode === "rollback") return { cold, packedBytes, restored };
    const sessions = join(home, "sessions");
    const items = [];
    const seen = new Set<string>();
    let hotBytes = 0;
    directory(sessions);
    for (const year of readdirSync(sessions)) {
      const y = join(sessions, year);
      directory(y);
      for (const month of readdirSync(y)) {
        const m = join(y, month);
        directory(m);
        for (const date of readdirSync(m)) {
          const d = join(m, date);
          directory(d);
          for (const name of readdirSync(d)) {
            const info = regular(join(d, name));
            hotBytes += info.size;
            if (!rollout.test(name)) continue;
            const item = location(home, name);
            if (item.file !== join(d, name) || seen.has(item.id)) throw Error("Ambiguous rollout");
            seen.add(item.id);
            items.push({ ...item, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs });
          }
        }
      }
    }
    const now = Date.now();
    let active = 0, selected = 0, selectedBytes = 0, candidates = 0, newPackedBytes = 0;
    for (const item of items.sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))) {
      if (writer(home, item.id)) { active++; continue; }
      const age = now - item.mtimeMs;
      if (age >= 7 * day && age < 14 * day) candidates++;
      if (age < 14 * day && hotBytes - selectedBytes <= budget) continue;
      if (mode === "apply") newPackedBytes += await archive(home, item);
      selected++;
      selectedBytes += item.size;
    }
    return { cold, packedBytes, restored, hotBytes, active, candidates, selected, selectedBytes, newPackedBytes, overBudget: hotBytes - selectedBytes > budget };
  } finally { release(); }
}
