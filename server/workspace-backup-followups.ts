import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const dbName = (botId: string) => hash(botId) + ".db";
const database = /^[0-9a-f]{64}\.db$/;
const parked = /^[0-9a-f]{64}\.db\.away$/;

export function forbiddenFollowupPath(path: string) {
  return path !== "proactive-v2" && !/^proactive-v2\/[0-9a-f]{64}\.db(?:\.away)?$/.test(path);
}

export function followupBackupFiles(root: string, only?: string[]) {
  const folder = join(root, "proactive-v2");
  const selected = only && new Set(only.map(dbName));
  const databases: Record<string, string> = {};
  const markers = new Set<string>();
  if (existsSync(folder)) {
    if (!lstatSync(folder).isDirectory()) throw new Error("Invalid private follow-up directory.");
    for (const name of readdirSync(folder)) {
      if (database.test(name) && (!selected || selected.has(name))) databases["proactive-v2/" + name] = "followup-" + name;
      if (!selected && parked.test(name)) markers.add(name);
    }
  }
  if (selected && existsSync(join(root, "bots.json"))) {
    const bots = JSON.parse(readFileSync(join(root, "bots.json"), "utf8"));
    for (const bot of bots) if (typeof bot.id === "string" && !selected.has(dbName(bot.id))) markers.add(dbName(bot.id) + ".away");
  }
  return { databases, markers };
}

export function backupOwnershipMarkers(dataDir: string, markers: Set<string>) {
  const entries: Array<{ path: string; type: "directory" | "file"; mode: number; size: number; sha256?: string }> = [];
  if (!markers.size) return entries;
  const directory = join(dataDir, "proactive-v2");
  if (!existsSync(directory)) {
    mkdirSync(directory, { mode: 0o700 });
    entries.push({ path: "proactive-v2", type: "directory", size: 0, mode: 0o700 });
  }
  for (const marker of markers) {
    writeFileSync(join(directory, marker), "", { mode: 0o600 });
    entries.push({ path: "proactive-v2/" + marker, type: "file", mode: 0o600, size: 0, sha256: hash("") });
  }
  return entries;
}
