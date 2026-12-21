import { getHeapStatistics } from "node:v8";
import type { ThreadRows } from "./message-db.ts";
import type { Message } from "./store.ts";

export interface ThreadState extends ThreadRows {
  linear?: boolean;
  pathIndex?: { leafId: string | null; messages: Message[]; positions: Map<string, number> };
}

export function isLinearPath(state: ThreadState, leaf = state.activeLeafId): boolean {
  return state.linear === true && !!leaf && state.messages.at(-1)?.id === leaf;
}

export function activeThreadPath(thread: ThreadState, leaf = thread.activeLeafId): Message[] {
  if (isLinearPath(thread, leaf)) return thread.messages.slice();
  const byId = new Map(thread.messages.map(message => [message.id, message]));
  const path: Message[] = [];
  let current = leaf ? byId.get(leaf) : undefined;
  while (current) {
    byId.delete(current.id);
    path.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path.reverse();
}

export function activeThreadPathIndex(thread: ThreadState): NonNullable<ThreadState["pathIndex"]> {
  if (thread.pathIndex?.leafId === thread.activeLeafId) return thread.pathIndex;
  const messages = activeThreadPath(thread);
  return thread.pathIndex = {
    leafId: thread.activeLeafId,
    messages,
    positions: new Map(messages.map((message, index) => [message.id, index])),
  };
}

/** A conversation nobody read or wrote for this long gives its parsed transcript back; the next read reloads it from messages.db. */
export const THREAD_IDLE_MS = 10 * 60_000;
const SWEEP_EVERY_MS = 60_000;
/** Parsed transcripts kept in memory at most, as approxBytes counts them; OMB_THREAD_CACHE_MB overrides. Past it the
 * least recently used go first, but never a busy conversation's, the one just read, or one read in the last few seconds. */
export const THREAD_CACHE_MAX_BYTES = (Number(process.env.OMB_THREAD_CACHE_MB) > 0 ? Number(process.env.OMB_THREAD_CACHE_MB) : 256) * 1024 * 1024;
const MIN_RESIDENCY_MS = 5_000;

/** About what a value holds: its strings' lengths and a few bytes per field. Walks fields, never copies text. */
export function approxBytes(value: unknown, depth = 0): number {
  if (typeof value === "string") return value.length;
  if (value === null || typeof value !== "object" || depth > 8) return 8;
  let bytes = 16;
  if (Array.isArray(value)) for (const item of value) bytes += approxBytes(item, depth + 1);
  else for (const key in value) bytes += key.length + approxBytes((value as Record<string, unknown>)[key], depth + 1);
  return bytes;
}

interface Entry { state: ThreadState; usedAt: number; bytes: number }

function heapPressure(): boolean {
  const heap = getHeapStatistics();
  return heap.used_heap_size >= heap.heap_size_limit * 0.75;
}

export class ThreadCache {
  private entries = new Map<string, Entry>();
  private sweptAt = Date.now();
  private nextBudgetRetryAt = 0;
  private bytes = 0;
  private readonly pressured: () => boolean;
  private readonly busyThreadIds: () => ReadonlySet<string>;
  private readonly maxBytes: number;

  constructor(busyThreadIds: () => ReadonlySet<string>, maxBytes = THREAD_CACHE_MAX_BYTES, pressured = heapPressure) {
    this.busyThreadIds = busyThreadIds;
    this.maxBytes = maxBytes;
    this.pressured = pressured;
  }

  get(threadId: string): ThreadState | undefined {
    const now = Date.now();
    this.sweep(now);
    const entry = this.entries.get(threadId);
    if (!entry) return undefined;
    // Last in the map is the most recently used.
    entry.usedAt = now;
    this.entries.delete(threadId);
    this.entries.set(threadId, entry);
    // A burst of loads or busy turns can defer every eviction. Reads must
    // retry once those protections expire, even when no transcript grows.
    if (now >= this.nextBudgetRetryAt) this.shrink(threadId);
    return entry.state;
  }

  /** Rows stored without a parentId chain onto the row before them. */
  load(threadId: string, rows: ThreadRows): ThreadState {
    const { messages } = rows;
    let prev: string | null = null;
    let linear = true;
    let bytes = 0;
    for (const m of messages) {
      if (m.parentId === undefined) m.parentId = prev;
      if (!m.id || m.parentId !== prev) linear = false;
      prev = m.id;
      bytes += approxBytes(m);
    }
    const state = { messages, activeLeafId: rows.activeLeafId || prev, linear };
    this.delete(threadId);
    this.entries.set(threadId, { state, usedAt: Date.now(), bytes });
    this.bytes += bytes;
    this.shrink(threadId, this.entries.size > 1 && this.pressured());
    return state;
  }

  /** A cached transcript gained `added` (and lost `removed`, a message it replaced). */
  grew(threadId: string, added: Message, removed?: Message): void {
    const entry = this.entries.get(threadId);
    if (!entry) return;
    const { state } = entry;
    state.pathIndex = undefined;
    if (removed) {
      if (added.id !== removed.id || added.parentId !== removed.parentId) state.linear = false;
    } else if (added.parentId !== (state.messages.at(-2)?.id ?? null)) {
      state.linear = false;
    }
    const change = approxBytes(added) - (removed ? approxBytes(removed) : 0);
    entry.bytes += change;
    this.bytes += change;
    if (change > 0) this.shrink(threadId);
  }

  delete(threadId: string): void {
    const entry = this.entries.get(threadId);
    if (!entry) return;
    this.bytes -= entry.bytes;
    this.entries.delete(threadId);
  }

  get size(): number {
    return this.entries.size;
  }

  get approxBytes(): number {
    return this.bytes;
  }

  private shrink(keep: string, pressure = false): void {
    const budget = pressure ? this.maxBytes / 4 : this.maxBytes;
    if (this.bytes <= budget) return;
    const now = Date.now();
    // Keep repeated reads cheap while every remaining entry is protected.
    this.nextBudgetRetryAt = now + MIN_RESIDENCY_MS;
    const busy = this.busyThreadIds();
    for (const [threadId, entry] of this.entries) {
      if (this.bytes <= budget) break;
      if (threadId === keep || busy.has(threadId) || (!pressure && now - entry.usedAt < MIN_RESIDENCY_MS)) continue;
      this.delete(threadId);
    }
  }

  private sweep(now: number): void {
    if (now - this.sweptAt < SWEEP_EVERY_MS) return;
    this.sweptAt = now;
    let busy: ReadonlySet<string> | undefined;
    for (const [threadId, entry] of this.entries) {
      if (now - entry.usedAt < THREAD_IDLE_MS) continue;
      busy ??= this.busyThreadIds();
      if (!busy.has(threadId)) this.delete(threadId);
    }
  }
}
