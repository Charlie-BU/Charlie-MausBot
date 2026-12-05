import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ProactiveMatter } from "../../shared/proactive-v2.ts";
import { checkSchema, evidenceSchema, nonempty, statusSchema, timestamp, wakeSchema, watchSchema } from "./proactive-v2-input.ts";

const preferenceSchema = z.object({ kind: z.literal("preference"), botId: nonempty(512), threadId: nonempty(512), text: z.string().max(8000), updatedAt: timestamp,
  discoveryCursors: z.array(z.object({ selectorKey: z.string().regex(/^[0-9a-f]{64}$/), until: timestamp })).optional() });
const deliveryTrace = new Set(["delivered", "expired", "deferred", "unavailable", "recovered", "withheld"]);
const traceSchema = z.object({
  eventId: nonempty(2048), detail: nonempty(8000), at: timestamp,
  kind: z.enum(["created", "updated", "stopped", "completed", "resumed", "delivered", "expired", "deferred", "unavailable", "recovered", "withheld"]),
});
const portableMatter = z.object({
  id: z.string().uuid(), botId: nonempty(512), threadId: nonempty(512), title: nonempty(512), summary: z.string().max(16000), draft: z.string().max(100_000).optional(),
  status: statusSchema, completeOnDelivery: z.boolean().optional(), version: z.number().int().positive(), createdAt: timestamp, updatedAt: timestamp,
  evidence: z.array(evidenceSchema.required({ at: true })), trace: z.array(traceSchema), wakes: z.array(wakeSchema).max(64),
  watches: z.array(watchSchema).max(32), checks: z.array(checkSchema.extend({ watchKey: nonempty(128) })).max(32).optional(),
});
const portable = z.discriminatedUnion("kind", [preferenceSchema, z.object({
  kind: z.literal("matter"), matter: portableMatter,
  retries: z.array(z.object({ key: nonempty(512), due: timestamp, attempts: z.number().int().nonnegative() })).max(64).optional(),
  cursors: z.array(z.object({ watchKey: nonempty(128), until: timestamp })).max(32),
})]);

export type FollowupTransferKey = { kind: "matter" | "preference"; id: string };

export function listFollowupTransfers(db: DatabaseSync): FollowupTransferKey[] {
  return [
    ...db.prepare("SELECT id FROM matters ORDER BY id").all().map(row => ({ kind: "matter" as const, id: String(row.id) })),
    ...db.prepare("SELECT threadId FROM preferences UNION SELECT threadId FROM discovery_cursors ORDER BY threadId").all().map(row => ({ kind: "preference" as const, id: String(row.threadId) })),
  ];
}

export function exportFollowup(db: DatabaseSync, key: FollowupTransferKey, get: (id: string) => ProactiveMatter | null, botId: string) {
  if (key.kind === "preference") {
    const row = db.prepare("SELECT threadId,instructions AS text,updatedAt FROM preferences WHERE threadId=?").get(key.id);
    const discoveryCursors = db.prepare("SELECT selectorKey,until FROM discovery_cursors WHERE threadId=? ORDER BY selectorKey").all(key.id);
    return row || discoveryCursors.length ? { kind: key.kind, botId, threadId: key.id, text: "", updatedAt: 0, ...row, discoveryCursors } : null;
  }
  const matter = get(key.id);
  if (!matter) return null;
  return { kind: key.kind, matter, retries: db.prepare("SELECT key,due,attempts FROM wakes WHERE matterId=? AND attempts>0").all(key.id), cursors: db.prepare("SELECT watchKey,until FROM cursors WHERE matterId=? ORDER BY watchKey").all(key.id) };
}

export function adoptFollowup(db: DatabaseSync, botId: string, input: unknown, ownsThread: (id: string) => boolean): string {
  const data = portable.parse(input);
  if (data.kind === "preference") {
    if (data.botId !== botId || !ownsThread(data.threadId)) throw new Error("Follow-up preference belongs to another conversation");
    db.prepare("INSERT INTO preferences VALUES(?,?,?) ON CONFLICT(threadId) DO UPDATE SET instructions=excluded.instructions,updatedAt=excluded.updatedAt WHERE updatedAt < excluded.updatedAt")
      .run(data.threadId, data.text, data.updatedAt);
    for (const cursor of data.discoveryCursors ?? []) db.prepare("INSERT INTO discovery_cursors VALUES(?,?,?) ON CONFLICT(threadId,selectorKey) DO UPDATE SET until=MAX(until,excluded.until)").run(data.threadId, cursor.selectorKey, cursor.until);
    return data.threadId;
  }
  const { matter } = data;
  if (matter.botId !== botId || !ownsThread(matter.threadId)) throw new Error("Follow-up belongs to another conversation");
  const current = db.prepare("SELECT threadId,version,updatedAt FROM matters WHERE id=?").get(matter.id);
  if (current && current.threadId !== matter.threadId) throw new Error("Follow-up destination changed");
  if (current && (Number(current.version) > matter.version || (current.version === matter.version && Number(current.updatedAt) > matter.updatedAt))) return matter.id;
  const mergeProgress = () => {
    for (const row of data.retries ?? []) db.prepare("UPDATE wakes SET due=MAX(due,?),attempts=MAX(attempts,?) WHERE matterId=? AND key=?")
      .run(row.due, row.attempts, matter.id, row.key);
    for (const row of matter.checks ?? []) db.prepare("INSERT INTO source_checks VALUES(?,?,?,?,?,?) ON CONFLICT(matterId,watchKey) DO UPDATE SET at=excluded.at,status=excluded.status,detail=excluded.detail,retryAt=excluded.retryAt WHERE excluded.at>at")
      .run(matter.id, row.watchKey, row.at, row.status, row.detail, row.retryAt ?? null);
    for (const row of data.cursors) db.prepare("INSERT INTO cursors VALUES(?,?,?) ON CONFLICT(matterId,watchKey) DO UPDATE SET until=MAX(until,excluded.until)")
      .run(matter.id, row.watchKey, row.until);
  };
  if (current?.version === matter.version && current.updatedAt === matter.updatedAt) {
    mergeProgress();
    for (const row of matter.trace) if (row.kind === "unavailable" || row.kind === "recovered") {
      db.prepare("INSERT INTO trace VALUES(?,?,?,?,?,?) ON CONFLICT(threadId,eventId) DO NOTHING").run(matter.id, matter.threadId, row.eventId, row.kind, row.detail, row.at);
    }
    return matter.id;
  }
  if (current) db.prepare("DELETE FROM matters WHERE id=?").run(matter.id);
  db.prepare("INSERT INTO matters(id,threadId,title,summary,status,version,createdAt,updatedAt,watches,draft,completeOnDelivery) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(matter.id, matter.threadId, matter.title, matter.summary, matter.status, matter.version, matter.createdAt, matter.updatedAt, JSON.stringify(matter.watches), matter.draft ?? null, Number(matter.completeOnDelivery === true));
  for (const row of matter.trace) {
    db.prepare("INSERT INTO trace VALUES(?,?,?,?,?,?)")
      .run(matter.id, matter.threadId, deliveryTrace.has(row.kind) ? row.eventId : "change/" + row.eventId, row.kind, row.detail, row.at);
  }
  for (const row of matter.evidence) db.prepare("INSERT INTO evidence VALUES(?,?,?,?,?,?,?)").run(matter.id, row.source, row.id, row.text, row.url ?? null, row.at, JSON.stringify(row.requires ?? []));
  for (const row of matter.wakes) db.prepare("INSERT INTO wakes(matterId,key,at,text,expiresAt,due,requires) VALUES(?,?,?,?,?,?,?)").run(matter.id, row.key, row.at, row.text, row.expiresAt ?? null, row.at, JSON.stringify(row.requires ?? []));
  mergeProgress();
  return matter.id;
}
