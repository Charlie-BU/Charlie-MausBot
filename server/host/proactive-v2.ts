import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { changeSchema, checkSchema, timestamp } from "./proactive-v2-input.ts";
import { adoptFollowup, exportFollowup, listFollowupTransfers, type FollowupTransferKey } from "./proactive-v2-transfer.ts";
import type { ProactiveChange, ProactiveCheck, ProactiveEvidence, ProactiveMatter, ProactiveStatus, ProactiveTrace, ProactiveWake, ProactiveWatch } from "../../shared/proactive-v2.ts";
import { startDueTimer, type DueTimer } from "../due-timer.ts";

interface ProactiveV2Deps {
  dataDir: string;
  botIds(): readonly string[];
  active?(botId: string): boolean;
  validDestination?(botId: string, matter: ProactiveMatter): boolean;
  canDeliver?(botId: string, matter: ProactiveMatter, wake: ProactiveWake): boolean;
  authorize?(botId: string, matter: ProactiveMatter, wake: ProactiveWake): Promise<boolean>;
  /** Deliver to this bot's own destination, deduplicating inserts by deliveryKey, including after a host crash.
   * Return false when temporarily unavailable. Perform the final authority check synchronously with the insert. */
  deliver(botId: string, matter: ProactiveMatter, wake: ProactiveWake, deliveryKey: string): boolean;
  deliveredAt?(deliveryKey: string): number | undefined;
  now?(): number;
  changed?(botId: string, matterId: string): void;
  onError?(error: unknown): void;
}

export class ProactiveV2Error extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class DeletedFollowupChange extends ProactiveV2Error {
  constructor() { super(404, "Follow-up not found"); }
}

const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA trusted_schema = OFF;
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS matters (
    id TEXT PRIMARY KEY, threadId TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL,
    version INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, watches TEXT NOT NULL, draft TEXT,
    completeOnDelivery INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS matter_threads ON matters(threadId,updatedAt);
  CREATE INDEX IF NOT EXISTS watched_threads ON matters(threadId) WHERE status='active' AND watches<>'[]';
  CREATE TABLE IF NOT EXISTS preferences (
    threadId TEXT PRIMARY KEY, instructions TEXT NOT NULL, updatedAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS trace (
    matterId TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, threadId TEXT NOT NULL, eventId TEXT NOT NULL,
    kind TEXT NOT NULL, detail TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(threadId, eventId)
  );
  CREATE INDEX IF NOT EXISTS matter_trace ON trace(matterId);
  CREATE TABLE IF NOT EXISTS deleted_changes (
    threadId TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(threadId,digest)
  );
  CREATE TABLE IF NOT EXISTS evidence (
    matterId TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, source TEXT NOT NULL, id TEXT NOT NULL, text TEXT NOT NULL,
    url TEXT, at INTEGER NOT NULL, requires TEXT NOT NULL, PRIMARY KEY(matterId, source, id)
  );
  CREATE TABLE IF NOT EXISTS wakes (
    matterId TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, key TEXT NOT NULL, at INTEGER NOT NULL,
    text TEXT NOT NULL, expiresAt INTEGER, due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, requires TEXT NOT NULL,
    PRIMARY KEY(matterId, key)
  );
  CREATE INDEX IF NOT EXISTS due_wakes ON wakes(due);
  CREATE TABLE IF NOT EXISTS source_checks (
    matterId TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, watchKey TEXT NOT NULL, at INTEGER NOT NULL,
    status TEXT NOT NULL, detail TEXT NOT NULL, retryAt INTEGER, PRIMARY KEY(matterId,watchKey)
  );
  CREATE TABLE IF NOT EXISTS discovery_cursors (
    threadId TEXT NOT NULL, selectorKey TEXT NOT NULL, until INTEGER NOT NULL, PRIMARY KEY(threadId,selectorKey)
  );
  CREATE TABLE IF NOT EXISTS cursors (
    matterId TEXT NOT NULL REFERENCES matters(id) ON DELETE CASCADE, watchKey TEXT NOT NULL, until INTEGER NOT NULL,
    PRIMARY KEY(matterId,watchKey)
  );
`;

const hash = (input: string): string => createHash("sha256").update(input).digest("hex");
export const proactiveWatchKey = (watch: ProactiveWatch): string =>
  hash(JSON.stringify([watch.source, watch.account, watch.repository, watch.ref, watch.workflow, watch.query, watch.principal, ...(watch.object ? [watch.object] : []), ...(watch.githubMode === "commits" ? [{ githubMode: "commits" }] : [])]));

export const branchWakePrefix = "github-commits/";
export function branchWakeKey(watch: ProactiveWatch, head: string, version: number) {
  return branchWakePrefix + [proactiveWatchKey(watch), head, version].join("/");
}
function pendingBranch(wake: ProactiveWake, watches: ProactiveWatch[]) {
  const [, key, head] = wake.key.split("/");
  if (!wake.key.startsWith(branchWakePrefix) || !head || !/^[a-f0-9]{40}$/.test(head)) return;
  const source = wake.requires?.find(w => w.githubMode === "commits" && proactiveWatchKey(w) === key);
  const watch = source && watches.find(w => proactiveWatchKey(w) === key && w.baselineSha === source.baselineSha);
  if (watch) return { watch, head };
}
function acknowledgeBranch(matter: ProactiveMatter, wake: ProactiveWake) {
  const pending = pendingBranch(wake, matter.watches);
  if (!pending) return false;
  pending.watch.baselineSha = pending.head;
  return true;
}

export function mergeProactiveWatches(watches: readonly ProactiveWatch[]): ProactiveWatch[] {
  const merged = new Map<string, ProactiveWatch>();
  for (const watch of watches) {
    const key = proactiveWatchKey(watch);
    const requiredTools = [...new Set([...(merged.get(key)?.requiredTools ?? []), ...(watch.requiredTools ?? [])])].sort();
    merged.set(key, { ...watch, ...(requiredTools.length ? { requiredTools } : {}) });
  }
  return [...merged.values()];
}

const deliveryId = (botId: string, matterId: string, key: string): string => "proactive-" + hash(JSON.stringify([botId, matterId, key]));
const eventKey = (eventId: string): string => "change/" + eventId;
const automaticCompletion = (deliveryKey: string, at: number): ProactiveTrace => ({
  eventId: "auto-complete/" + deliveryKey, kind: "completed", detail: "The final reminder was delivered.", at,
});
const canCompleteAfterDelivery = (matter: ProactiveMatter) =>
  matter.completeOnDelivery && matter.status === "active" && matter.wakes.length === 1 && !matter.watches.length && !matter.draft;

function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = run();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function recordTrace(db: DatabaseSync, matterId: string, threadId: string, trace: ProactiveTrace) {
  db.prepare("INSERT INTO trace(matterId, threadId, eventId, kind, detail, at) VALUES(?,?,?,?,?,?)")
    .run(matterId, threadId, trace.eventId, trace.kind, trace.detail, trace.at);
}

function getMatter(db: DatabaseSync, botId: string, id: string): ProactiveMatter | null {
  const row = db.prepare("SELECT * FROM matters WHERE id=?").get(id);
  if (!row) return null;
  const evidence = db.prepare("SELECT source,id,text,url,at,requires FROM evidence WHERE matterId=? ORDER BY rowid").all(id)
    .map(({ url, requires, ...entry }) => {
      const sources = JSON.parse(String(requires)) as ProactiveWatch[];
      return { ...entry, ...(url ? { url } : {}), ...(sources.length ? { requires: sources } : {}) };
    }) as ProactiveEvidence[];
  const checks = db.prepare("SELECT watchKey,at,status,detail,retryAt FROM source_checks WHERE matterId=? ORDER BY watchKey").all(id)
    .map(({ retryAt, ...check }) => ({ ...check, ...(retryAt !== null ? { retryAt } : {}) })) as ProactiveCheck[];
  const trace = db.prepare("SELECT eventId,kind,detail,at FROM trace WHERE matterId=? ORDER BY at,rowid").all(id)
    .map(entry => ({ ...entry, eventId: String(entry.eventId).replace(/^change\//, "") })) as ProactiveTrace[];
  const wakes = db.prepare("SELECT key,at,text,expiresAt,requires FROM wakes WHERE matterId=? ORDER BY at,key").all(id)
    .map(({ expiresAt, requires, ...wake }) => {
      const sources = JSON.parse(String(requires)) as ProactiveWatch[];
      return { ...wake, ...(expiresAt !== null ? { expiresAt } : {}), ...(sources.length ? { requires: sources } : {}) };
    }) as ProactiveWake[];
  return {
    id, botId, threadId: String(row.threadId), title: String(row.title), summary: String(row.summary), status: row.status as ProactiveStatus,
    ...(row.completeOnDelivery === 1 ? { completeOnDelivery: true } : {}),
    version: Number(row.version), createdAt: Number(row.createdAt), updatedAt: Number(row.updatedAt),
    watches: JSON.parse(String(row.watches)), ...(row.draft ? { draft: String(row.draft) } : {}), evidence, trace, wakes, checks,
  };
}

export function createProactiveV2(deps: ProactiveV2Deps) {
  const now = deps.now ?? Date.now;
  const directory = join(deps.dataDir, "proactive-v2");
  const dbPath = (botId: string): string => join(directory, hash(botId) + ".db");
  const owns = (botId: string) => !existsSync(dbPath(botId) + ".away");
  const active = (botId: string) => owns(botId) && deps.active?.(botId) !== false;
  const databases = new Map<string, DatabaseSync>();
  const report = deps.onError ?? ((error: unknown) => console.warn("proactive follow-up:", error));
  let timer: DueTimer | undefined;
  let generation = 0;

  function open(botId: string, create: boolean) {
    if (!deps.botIds().includes(botId)) throw new ProactiveV2Error(404, "Bot not found");
    let db = databases.get(botId);
    if (!db) {
      const path = dbPath(botId);
      if (!create && !existsSync(path)) return null;
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      db = new DatabaseSync(path);
      try {
        db.exec(schema);
        if (!db.prepare("PRAGMA table_info(matters)").all().some(column => column.name === "completeOnDelivery")) {
          transaction(db, () => {
            if (!db!.prepare("PRAGMA table_info(matters)").all().some(column => column.name === "completeOnDelivery")) {
              db!.exec("ALTER TABLE matters ADD COLUMN completeOnDelivery INTEGER NOT NULL DEFAULT 0");
            }
          });
        }
      } catch (error) {
        db.close();
        throw error;
      }
      databases.set(botId, db);
    }
    return db;
  }
  function changed(botId: string, id: string) {
    timer?.poke();
    deps.changed?.(botId, id);
  }

  function mutate(botId: string, threadId: string, input: ProactiveChange, resume: boolean): ProactiveMatter {
    if (!owns(botId)) throw new ProactiveV2Error(409, "This bot follows up at its other home");
    const checked = changeSchema.safeParse(input);
    if (!checked.success || !threadId.trim()) throw new ProactiveV2Error(400, "Invalid follow-up change");
    const change = checked.data;
    const db = open(botId, !change.matterId);
    if (!db) throw new ProactiveV2Error(404, "Follow-up not found");
    const at = now();
    let applied = false;
    const result = transaction(db, () => {
      const eventId = eventKey(change.eventId);
      if (db.prepare("SELECT 1 FROM deleted_changes WHERE threadId=? AND digest=?").get(threadId, hash(eventId))) {
        throw new DeletedFollowupChange();
      }
      const replay = db.prepare("SELECT matterId FROM trace WHERE threadId=? AND eventId=?").get(threadId, eventId);
      if (replay && (!change.matterId || change.matterId === replay.matterId)) return getMatter(db, botId, String(replay.matterId))!;
      if (replay) throw new ProactiveV2Error(409, "Event was applied to another follow-up");
      const old = change.matterId ? getMatter(db, botId, change.matterId) : null;
      if (change.matterId && (!old || old.threadId !== threadId)) throw new ProactiveV2Error(404, "Follow-up not found");
      if (change.expectedVersion !== undefined && change.expectedVersion !== old?.version) throw new ProactiveV2Error(409, "Follow-up has changed");
      if (old?.status === "active" && resume && change.status === "active") return old;
      if (old && old.status !== "active" && !resume) throw new ProactiveV2Error(409, "Follow-up is closed");
      if (!old && !change.title) throw new ProactiveV2Error(400, "A new follow-up needs a title");
      const id = old?.id ?? randomUUID();
      const status = change.status ?? old?.status ?? "active";
      const title = change.title ?? old!.title;
      const summary = change.summary ?? old?.summary ?? "";
      const draft = change.draft ?? old?.draft ?? null;
      const nextWatches = status === "active" ? change.watches ?? old?.watches ?? [] : [];
      const watches = JSON.stringify(nextWatches);
      if (status === "completed" && change.wakes?.some(wake => wake.at > at && wake.key !== "update-" + change.eventId)) throw new ProactiveV2Error(400, "Only the completion notice can be scheduled after a follow-up ends");
      if (old) db.prepare("UPDATE matters SET title=?,summary=?,status=?,version=version+1,updatedAt=?,watches=?,draft=? WHERE id=?")
        .run(title, summary, status, at, watches, draft, id);
      else db.prepare("INSERT INTO matters(id,threadId,title,summary,status,version,createdAt,updatedAt,watches,draft) VALUES(?,?,?,?,?,1,?,?,?,?)")
        .run(id, threadId, title, summary, status, at, at, watches, draft);
      if (old && (change.watches || status !== "active")) {
        const retained = new Set(nextWatches.map(proactiveWatchKey));
        for (const watch of old.watches) {
          const watchKey = proactiveWatchKey(watch);
          if (!retained.has(watchKey)) {
            db.prepare("DELETE FROM cursors WHERE matterId=? AND watchKey=?").run(id, watchKey);
            db.prepare("DELETE FROM source_checks WHERE matterId=? AND watchKey=?").run(id, watchKey);
          }
        }
      }
      for (const evidence of change.evidence ?? []) {
        db.prepare("INSERT INTO evidence(matterId,source,id,text,url,at,requires) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING")
          .run(id, evidence.source, evidence.id, evidence.text, evidence.url ?? null, evidence.at ?? at, JSON.stringify(mergeProactiveWatches(evidence.requires ?? [])));
      }
      if (change.wakes || change.watches || status !== "active") {
        const wakes = (change.wakes ?? (status === "active" ? old?.wakes : undefined) ?? [])
          .filter(w => !w.key.startsWith(branchWakePrefix) || pendingBranch(w, nextWatches));
        for (const previous of old?.wakes ?? []) {
          if (pendingBranch(previous, nextWatches) && !wakes.some(w => w.key === previous.key)) wakes.push(previous);
        }
        db.prepare("DELETE FROM wakes WHERE matterId=?").run(id);
        for (const wake of status === "stopped" ? [] : wakes) {
          const terminal = db.prepare("SELECT 1 FROM trace WHERE threadId=? AND eventId=?").get(threadId, deliveryId(botId, id, wake.key));
          if (terminal) continue;
          const prior = old?.wakes.find(previous => previous.key === wake.key)?.requires ?? [];
          const sources = mergeProactiveWatches([...prior, ...(wake.requires ?? [])]);
          db.prepare("INSERT INTO wakes(matterId,key,at,text,expiresAt,due,requires) VALUES(?,?,?,?,?,?,?)")
            .run(id, wake.key, wake.at, wake.text, wake.expiresAt ?? null, wake.at, JSON.stringify(sources));
        }
      }
      const reminderOnly = change.completeOnDelivery === true && status === "active" && !draft && nextWatches.length === 0 &&
        db.prepare("SELECT COUNT(*) AS count FROM wakes WHERE matterId=?").get(id)?.count === 1;
      db.prepare("UPDATE matters SET completeOnDelivery=? WHERE id=?").run(Number(reminderOnly), id);
      const kind = !old ? "created" : old.status === status ? "updated" : status === "active" ? "resumed" : status;
      recordTrace(db, id, threadId, { eventId, kind, detail: change.reason, at });
      applied = true;
      return getMatter(db, botId, id)!;
    });
    if (applied) changed(botId, result.id);
    return result;
  }

  async function tick() {
    const started = generation;
    const dueAt = now();
    for (const botId of deps.botIds()) {
      if (!active(botId)) continue;
      try {
        const db = open(botId, false);
        if (!db) continue;
        const due = db.prepare("SELECT matterId,key FROM wakes WHERE due<=? ORDER BY due,key LIMIT 128").all(dueAt);
        for (const row of due) {
          if (!deps.botIds().includes(botId) || !active(botId)) break;
          const matter = getMatter(db, botId, String(row.matterId));
          const wake = matter?.wakes.find(item => item.key === row.key);
          if (!matter || !wake || wake.at > dueAt) continue;
          const key = deliveryId(botId, matter.id, wake.key);
          const alreadyDelivered = deps.deliveredAt?.(key) !== undefined;
          let permitted = true;
          let authorizationFailed = false;
          if (!alreadyDelivered && wake.requires?.length && (wake.expiresAt === undefined || wake.expiresAt > now())) {
            try { permitted = await deps.authorize?.(botId, matter, wake) === true; }
            catch (error) { authorizationFailed = true; report(error); }
            if (generation !== started || !deps.botIds().includes(botId) || !active(botId)) break;
            const version = db.prepare("SELECT version FROM matters WHERE id=?").get(matter.id)?.version;
            if (version !== matter.version) continue;
          }
          const at = now();
          const expired = !alreadyDelivered && wake.expiresAt !== undefined && wake.expiresAt <= at;
          const withheld = !alreadyDelivered && (!permitted || deps.validDestination?.(botId, matter) === false || deps.canDeliver?.(botId, matter, wake) === false);
          let delivered = alreadyDelivered;
          if (!delivered && !expired && !withheld && !authorizationFailed) {
            try { delivered = deps.deliver(botId, matter, wake, key); } catch (error) { report(error); }
          }
          if (generation !== started || !deps.botIds().includes(botId) || !active(botId)) break;
          transaction(db, () => {
            const current = db.prepare("SELECT m.version,w.attempts FROM matters m JOIN wakes w ON w.matterId=m.id WHERE m.id=? AND w.key=?").get(matter.id, wake.key);
            if (!current || current.version !== matter.version) return;
            if (!delivered && !expired && !withheld) {
              const delay = Math.min(15 * 60_000, 10_000 * 2 ** Math.min(Number(current.attempts), 7));
              db.prepare("UPDATE wakes SET attempts=attempts+1,due=? WHERE matterId=? AND key=?")
                .run(Math.min(wake.expiresAt ?? Infinity, at + delay), matter.id, wake.key);
              if (current.attempts !== 0 || db.prepare("SELECT 1 FROM trace WHERE threadId=? AND eventId=?").get(matter.threadId, "retry/" + key)) return;
              recordTrace(db, matter.id, matter.threadId, { eventId: "retry/" + key, kind: "deferred", detail: wake.text, at });
            } else {
              if (delivered && acknowledgeBranch(matter, wake)) {
                db.prepare("UPDATE matters SET watches=? WHERE id=?").run(JSON.stringify(matter.watches), matter.id);
              }
              db.prepare("DELETE FROM wakes WHERE matterId=? AND key=?").run(matter.id, wake.key);
              recordTrace(db, matter.id, matter.threadId, { eventId: key, kind: withheld ? "withheld" : expired ? "expired" : "delivered", detail: withheld ? "Destination or source access changed" : wake.text, at });
              if (matter.completeOnDelivery) {
                const complete = delivered && canCompleteAfterDelivery(matter);
                db.prepare("UPDATE matters SET completeOnDelivery=0,status=? WHERE id=?").run(complete ? "completed" : matter.status, matter.id);
                if (complete) {
                  const entry = automaticCompletion(key, at);
                  recordTrace(db, matter.id, matter.threadId, { ...entry, eventId: eventKey(entry.eventId) });
                }
              }
            }
            db.prepare("UPDATE matters SET updatedAt=?,version=version+1 WHERE id=?").run(at, matter.id);
          });
          deps.changed?.(botId, matter.id);
        }
      } catch (error) { report(error); }
    }
  }

  function nextWakeAt(): number | null {
    let earliest = Infinity;
    for (const botId of deps.botIds()) {
      if (!active(botId)) continue;
      try {
        const row = open(botId, false)?.prepare("SELECT MIN(due) AS due FROM wakes").get();
        if (typeof row?.due === "number") earliest = Math.min(earliest, row.due);
      } catch (error) { report(error); }
    }
    return Number.isFinite(earliest) ? earliest : null;
  }
  return {
    owns,
    setOwner(botId: string, owner: boolean) {
      if (!deps.botIds().includes(botId)) throw new ProactiveV2Error(404, "Bot not found");
      if (owner === owns(botId)) return;
      const marker = dbPath(botId) + ".away";
      if (owner) rmSync(marker, { force: true });
      else {
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        writeFileSync(marker, "", { mode: 0o600 });
      }
      changed(botId, "");
    },
    listSummaries(botId: string): Array<Pick<ProactiveMatter, "id" | "botId" | "threadId" | "title" | "status" | "version" | "updatedAt">> {
      const db = open(botId, false);
      return (db?.prepare("SELECT id,threadId,title,status,version,updatedAt FROM matters ORDER BY updatedAt DESC,rowid DESC").all() ?? [])
        .map(row => ({ botId, id: String(row.id), threadId: String(row.threadId), title: String(row.title),
          status: row.status as ProactiveStatus, version: Number(row.version), updatedAt: Number(row.updatedAt) }));
    },
    hasWatches(botId: string, eligible: (threadId: string) => boolean): boolean {
      const db = open(botId, false);
      return Boolean(db?.prepare("SELECT DISTINCT threadId FROM matters WHERE status='active' AND watches<>'[]'").all().some(row => eligible(String(row.threadId))));
    },
    list(botId: string, options: { threadId?: string; activeOnly?: boolean; watchedOnly?: boolean } = {}): ProactiveMatter[] {
      const db = open(botId, false);
      if (!db) return [];
      const filters: string[] = [];
      if (options.threadId !== undefined) filters.push("threadId=?");
      if (options.activeOnly || options.watchedOnly) filters.push("status='active'");
      if (options.watchedOnly) filters.push("watches<>'[]'");
      const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
      return db.prepare("SELECT id FROM matters" + where + " ORDER BY updatedAt DESC,rowid DESC")
        .all(...(options.threadId === undefined ? [] : [options.threadId])).map(row => getMatter(db, botId, String(row.id))!);
    },
    get(botId: string, id: string): ProactiveMatter | null {
      const db = open(botId, false);
      return db ? getMatter(db, botId, id) : null;
    },
    apply: (botId: string, threadId: string, change: ProactiveChange) => mutate(botId, threadId, change, false),
    reopen: (botId: string, threadId: string, id: string, expectedVersion: number, eventId: string): ProactiveMatter =>
      mutate(botId, threadId, { matterId: id, expectedVersion, eventId, status: "active", reason: "Reopened at the person's request." }, true),
    deleteMatter(botId: string, id: string, expectedVersion: number): void {
      if (!owns(botId)) throw new ProactiveV2Error(409, "This bot follows up at its other home");
      const db = open(botId, false);
      if (!db) throw new ProactiveV2Error(404, "Follow-up not found");
      transaction(db, () => {
        const matter = db.prepare("SELECT threadId, version FROM matters WHERE id=?").get(id);
        if (!matter) throw new ProactiveV2Error(404, "Follow-up not found");
        if (matter.version !== expectedVersion) throw new ProactiveV2Error(409, "Follow-up has changed");
        const remember = db.prepare("INSERT OR IGNORE INTO deleted_changes VALUES(?,?)");
        // A queued retry of a create event must not recreate a deleted matter.
        for (const row of db.prepare("SELECT eventId FROM trace WHERE matterId=? AND eventId LIKE 'change/%'").all(id)) {
          remember.run(matter.threadId!, hash(String(row.eventId)));
        }
        db.prepare("DELETE FROM matters WHERE id=?").run(id);
      });
      changed(botId, id);
    },
    setStatus(botId: string, id: string, status: ProactiveStatus, reason?: string, expectedVersion?: number): ProactiveMatter {
      const db = open(botId, false);
      const matter = db && getMatter(db, botId, id);
      if (!matter) throw new ProactiveV2Error(404, "Follow-up not found");
      if (expectedVersion !== undefined && matter.version !== expectedVersion) throw new ProactiveV2Error(409, "Follow-up has changed");
      if (matter.status === status) return matter;
      return mutate(botId, matter.threadId, { matterId: id, expectedVersion: matter.version, status, reason: reason ?? status, eventId: randomUUID() }, true);
    },
    transferKeys(botId: string) {
      const db = open(botId, false);
      return db ? listFollowupTransfers(db) : [];
    },
    exportTransfer(botId: string, key: FollowupTransferKey) {
      const db = open(botId, false);
      return db ? transaction(db, () => exportFollowup(db, key, id => {
        const matter = getMatter(db, botId, id);
        if (matter && deps.deliveredAt) matter.wakes = matter.wakes.filter(wake => {
          const eventId = deliveryId(botId, matter.id, wake.key);
          const at = deps.deliveredAt!(eventId);
          if (at === undefined) return true;
          acknowledgeBranch(matter, wake);
          matter.trace.push({ eventId, at, kind: "delivered", detail: wake.text });
          if (canCompleteAfterDelivery(matter)) {
            matter.status = "completed";
            delete matter.completeOnDelivery;
            matter.trace.push(automaticCompletion(eventId, at));
          }
          matter.updatedAt = Math.max(matter.updatedAt, at);
          matter.version++;
          return false;
        });
        return matter;
      }, botId)) : null;
    },
    importTransfer(botId: string, input: unknown, ownsThread: (threadId: string) => boolean) {
      const db = open(botId, true)!;
      const result = transaction(db, () => adoptFollowup(db, botId, input, ownsThread));
      changed(botId, result);
      return result;
    },
    discoveryCursor(botId: string, threadId: string, key: string): number | null {
      const row = open(botId, false)?.prepare("SELECT until FROM discovery_cursors WHERE threadId=? AND selectorKey=?").get(threadId,key);
      return row ? Number(row.until) : null;
    },
    setDiscoveryCursor(botId: string, threadId: string, key: string, until: number): void {
      if (!owns(botId)) return;
      if (!threadId || !/^[a-f0-9]{64}$/.test(key) || !timestamp.safeParse(until).success) throw new ProactiveV2Error(400,"Invalid discovery cursor");
      open(botId,true)!.prepare("INSERT INTO discovery_cursors VALUES(?,?,?) ON CONFLICT(threadId,selectorKey) DO UPDATE SET until=MAX(until,excluded.until)").run(threadId,key,until);
    },
    preferences(botId: string, threadId: string): string {
      return String(open(botId, false)?.prepare("SELECT instructions FROM preferences WHERE threadId=?").get(threadId)?.instructions ?? "");
    },
    setPreferences(botId: string, threadId: string, text: string) {
      if (!owns(botId)) throw new ProactiveV2Error(409, "This bot follows up at its other home");
      if (!threadId.trim() || threadId.length > 512 || typeof text !== "string" || text.length > 8000) throw new ProactiveV2Error(400, "Invalid attention instructions");
      const db = open(botId, true)!;
      const at = now();
      const affected = transaction(db, () => {
        const saved = db.prepare("INSERT INTO preferences VALUES(?,?,?) ON CONFLICT(threadId) DO UPDATE SET instructions=excluded.instructions,updatedAt=MAX(updatedAt+1,excluded.updatedAt) WHERE instructions<>excluded.instructions")
          .run(threadId, text.trim(), at);
        if (!saved.changes) return [];
        const alerts = db.prepare("SELECT w.matterId,w.key FROM wakes w JOIN matters m ON m.id=w.matterId WHERE m.threadId=? AND w.requires<>'[]' AND (w.key LIKE 'update-%' OR w.key LIKE 'github-commits/%')").all(threadId);
        for (const alert of alerts) {
          const id = String(alert.matterId);
          recordTrace(db, id, threadId, { eventId: deliveryId(botId, id, String(alert.key)), kind: "withheld", detail: "Attention preferences changed", at });
          db.prepare("DELETE FROM wakes WHERE matterId=? AND key=?").run(id, alert.key);
        }
        const matters = Array.from(new Set(alerts.map(a => String(a.matterId))));
        for (const id of matters) db.prepare("UPDATE matters SET updatedAt=?,version=version+1 WHERE id=?").run(at, id);
        return matters;
      });
      for (const id of affected) changed(botId, id);
    },
    cursor(botId: string, matterId: string, watchKey: string): number | null {
      const value = open(botId, false)?.prepare("SELECT until FROM cursors WHERE matterId=? AND watchKey=?").get(matterId, watchKey)?.until;
      return typeof value === "number" ? value : null;
    },
    recordCheck(botId: string, matterId: string, watchKey: string, input: Omit<ProactiveCheck, "watchKey">) {
      const parsed = checkSchema.safeParse(input);
      if (!parsed.success) throw new ProactiveV2Error(400, "Invalid source check");
      if (!owns(botId)) return;
      const check = parsed.data;
      const db = open(botId, false);
      if (!db) return;
      const recorded = transaction(db, () => {
        const row = db.prepare("SELECT watches,threadId FROM matters WHERE id=? AND status='active'").get(matterId);
        if (!row || !(JSON.parse(String(row.watches)) as ProactiveWatch[]).some(watch => proactiveWatchKey(watch) === watchKey)) return false;
        const prev = db.prepare("SELECT at,status FROM source_checks WHERE matterId=? AND watchKey=?").get(matterId, watchKey);
        if (prev && Number(prev.at) >= check.at) return false;
        db.prepare("INSERT INTO source_checks VALUES(?,?,?,?,?,?) ON CONFLICT(matterId,watchKey) DO UPDATE SET at=excluded.at,status=excluded.status,detail=excluded.detail,retryAt=excluded.retryAt")
          .run(matterId, watchKey, check.at, check.status, check.detail, check.retryAt ?? null);
        if (prev?.status !== check.status && (prev || check.status === "unavailable")) recordTrace(db, matterId, String(row.threadId), {
          at: check.at, eventId: "check/" + randomUUID(), kind: check.status === "unavailable" ? "unavailable" : "recovered", detail: check.detail,
        });
        return true;
      });
      if (recorded) deps.changed?.(botId, matterId);
    },
    setCursor(botId: string, matterId: string, watchKey: string, until: number) {
      if (!owns(botId)) return;
      if (!timestamp.safeParse(until).success) throw new ProactiveV2Error(400, "Invalid follow-up cursor");
      const db = open(botId, false);
      if (!db) return;
      transaction(db, () => {
        const row = db.prepare("SELECT watches FROM matters WHERE id=? AND status='active'").get(matterId);
        if (!row || !(JSON.parse(String(row.watches)) as ProactiveWatch[]).some(watch => proactiveWatchKey(watch) === watchKey)) return;
        db.prepare("INSERT INTO cursors VALUES(?,?,?) ON CONFLICT(matterId,watchKey) DO UPDATE SET until=MAX(until,excluded.until)").run(matterId, watchKey, until);
      });
    },
    deleteBot(botId: string) {
      databases.get(botId)?.close();
      databases.delete(botId);
      const path = dbPath(botId);
      for (const file of [path, path + "-journal", path + "-wal", path + "-shm", path + ".away"]) if (existsSync(file)) unlinkSync(file);
      timer?.poke();
    },
    deleteThread(botId: string, threadId: string) {
      const db = open(botId, false);
      if (db) transaction(db, () => {
        db.prepare("DELETE FROM matters WHERE threadId=?").run(threadId);
        db.prepare("DELETE FROM preferences WHERE threadId=?").run(threadId);
        db.prepare("DELETE FROM discovery_cursors WHERE threadId=?").run(threadId);
        db.prepare("DELETE FROM deleted_changes WHERE threadId=?").run(threadId);
      });
      timer?.poke();
    },
    tick, nextWakeAt,
    start() { timer ??= startDueTimer({ now, run: tick, next: nextWakeAt, onError: report }); },
    stop() {
      generation++;
      timer?.stop();
      timer = undefined;
      for (const db of databases.values()) db.close();
      databases.clear();
    },
  };
}
export type ProactiveV2 = ReturnType<typeof createProactiveV2>;
