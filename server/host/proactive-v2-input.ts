import { z } from "zod";
import { MAX_DATE_MS } from "../routine-intervals.ts";

export const nonempty = (limit: number) => z.string().trim().min(1).max(limit);
export const timestamp = z.number().int().nonnegative().max(MAX_DATE_MS);
export const statusSchema = z.enum(["active", "completed", "stopped"]);
export const watchSchema = z.object({
  source: z.enum(["gmail", "github", "calendar", "parcel"]), account: nonempty(512).optional(), object: nonempty(2048).optional(), since: timestamp.optional(), principal: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  repository: nonempty(512).optional(), query: nonempty(2048).optional(), ref: nonempty(512).optional(), workflow: nonempty(512).optional(),
  githubMode: z.enum(["commits", "actions"]).optional(), baselineSha: z.string().regex(/^[a-f0-9]{7,40}$/i).optional(),
  requiredTools: z.array(z.string().regex(/^[a-zA-Z0-9_]{1,180}$/)).max(64).optional(),
}).strict();
export const evidenceSchema = z.object({
  source: nonempty(200), id: nonempty(2048), text: nonempty(8000), at: timestamp.optional(),
  requires: z.array(watchSchema).max(64).optional(),
  url: z.string().max(4096).url().regex(/^https?:\/\//i).optional(),
}).strict();
export const wakeSchema = z.object({
  key: nonempty(512), text: nonempty(8000), at: timestamp, expiresAt: timestamp.optional(), requires: z.array(watchSchema).max(64).optional(),
}).strict().refine(wake => wake.expiresAt === undefined || wake.expiresAt >= wake.at);
export const checkSchema = z.object({
  at: timestamp, detail: nonempty(8000), status: z.enum(["checked", "unavailable"]), retryAt: timestamp.optional(),
}).strict();
export const changeSchema = z.object({
  matterId: nonempty(200).optional(), expectedVersion: z.number().int().positive().optional(),
  eventId: nonempty(2048), reason: nonempty(8000), title: nonempty(512).optional(), summary: z.string().max(16000).optional(), draft: z.string().max(100_000).optional(),
  status: statusSchema.optional(), completeOnDelivery: z.boolean().optional(), evidence: z.array(evidenceSchema).max(64).optional(),
  wakes: z.array(wakeSchema).max(64).refine(rows => new Set(rows.map(wake => wake.key)).size === rows.length).optional(),
  watches: z.array(watchSchema).max(32).optional(),
}).strict();
