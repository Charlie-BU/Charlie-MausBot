// Whether each command MCP server starts, started the way a bot's AI would start it. One that does not start is left
// out of turns (an engine that mounts it anyway fails it on every session, and Claude Code then repeats the failure
// under every tool search), the person hears about it once, and it is tried again on its own. A bot's own server is
// checked for that bot; any other server starts the same for every bot on this computer, so one check stands for all.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import type { McpServerSpec, RemoteMcpSpec, StdioMcpSpec } from "./contracts.ts";
import { redactSecretsInText, scrubHeldSecrets } from "./redact.ts";

/** A server that did not start is tried again after this long; one that started is trusted this long. */
export const RECHECK_FAILED_MS = 30 * 60_000;
export const RECHECK_STARTED_MS = 6 * 60 * 60_000;
/** A remote URL MCP server whose handshake or tool sync failed is left out briefly, then mounted again on its own. */
export const REMOTE_COOLDOWN_MS = 3 * 60_000;
const CHECKS_AT_ONCE = 2;
const MAX_REASON_CHARS = 240;
/** The check of a server that is no bot's own. */
const EVERY_BOT = "*";

export interface McpStartCheck { ok: boolean; at: number; error?: string }
interface ServerHealth { key: string; checks: Record<string, McpStartCheck>; told?: string }
interface RemoteCooldownEntry { key: string; checks: Record<string, { at: number; error: string }> }
type Bot = { id: string; name: string };
type CommandServer = StdioMcpSpec & { bot?: string };
type RemoteServer = RemoteMcpSpec & { bot?: string };

export interface McpHealthDeps {
  file: string;
  /** The enabled command servers, by name. */
  servers(): Record<string, CommandServer>;
  /** The enabled remote URL servers, by name, for short-term reactive cooldown after an engine handshake failure. */
  remoteServers?(): Record<string, RemoteServer>;
  /** The bots whose turns start `name`. */
  users(name: string): Bot[];
  /** Starts the server as `botId`'s AI would and lists its tools. */
  start(name: string, server: StdioMcpSpec, botId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Says it to the person, once. */
  tell(text: string, about: Bot): void;
  now?(): number;
}

/** Whether an MCP initialization failure reason represents rejected credentials or missing authentication (e.g. HTTP 401). */
export function isMcpAuthFailureReason(reason: string | undefined): boolean {
  if (!reason) return false;
  return /\bHTTP\s*401\b|\b401\s+Unauthorized\b|refused (?:its credentials|the sign-in or key)|needs (?:a sign-in|authentication|additional permissions)|Dynamic Client Registration rejected/iu.test(reason);
}

/** Scrubs secrets, strips stack-trace / retry boilerplate, and bounds an engine-reported MCP failure reason. */
export function sanitizeMcpFailureReason(reason: string | undefined): string {
  if (!reason) return "";
  const firstBlock = reason
    .replace(/\s*Fix the MCP server, or remove it from your configuration and start a new session, to continue\.\s*$/iu, "")
    .split(/\n(?:\(\d+\) attached stack trace|\s*-- stack trace:)/u)[0] ?? "";
  const collapsed = scrubHeldSecrets(redactSecretsInText(firstBlock)).replace(/\s+/gu, " ").trim().replace(/[.]+$/u, "");
  return collapsed.length > MAX_REASON_CHARS ? `${collapsed.slice(0, MAX_REASON_CHARS - 1)}…` : collapsed;
}

/** The server's identity for its checks: what runs, and the files its command line names, so a fix shows. */
export function startKey(server: StdioMcpSpec): string {
  const files = [server.command, ...server.args].filter((value) => isAbsolute(value)).map((path) => {
    try { const stat = statSync(path); return [path, stat.size, stat.mtimeMs]; } catch { return [path, null]; }
  });
  return createHash("sha256").update(JSON.stringify([server.command, server.args, Object.entries(server.env).sort(), files])).digest("hex").slice(0, 32);
}

/** A remote server's identity for short-term cooldown: editing its URL, transport, or headers clears the old failure. */
export function remoteStartKey(server: RemoteMcpSpec): string {
  return createHash("sha256")
    .update(JSON.stringify([server.type, server.url, Object.entries(server.headers).sort()]))
    .digest("hex")
    .slice(0, 32);
}

/** A server's name as a tool's name in a sentence: "blender" is "Blender". */
export const toolLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
export const nameList = (names: readonly string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The one plain line about a server that does not start. */
export function offNotice(name: string, owner: Bot | null): string {
  return `${owner ? `${owner.name}'s ${toolLabel(name)} tool` : `The ${toolLabel(name)} tool`} doesn't start, so it's off for now. It comes back on its own once it starts.`;
}

export function createMcpHealth(deps: McpHealthDeps) {
  const now = deps.now ?? Date.now;
  let state: Record<string, ServerHealth> = {};
  try { state = JSON.parse(readFileSync(deps.file, "utf8")) as Record<string, ServerHealth>; } catch {}
  const save = () => { try { writeFileAtomic(deps.file, JSON.stringify(state), { mode: 0o600 }); } catch (error) { console.warn("[mcp] could not save server checks:", error); } };
  const running = new Map<string, Promise<void>>();
  const generations = new Map<string, number>();
  const waiting: Array<() => void> = [];
  let active = 0;
  const slot = async <T,>(work: () => Promise<T>): Promise<T> => {
    if (active >= CHECKS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try { return await work(); } finally { active -= 1; waiting.shift()?.(); }
  };

  const remoteCooldowns = new Map<string, RemoteCooldownEntry>();
  const standsFor = (server: { bot?: string }, botId: string) => (server.bot ? botId : EVERY_BOT);
  const checkOf = (name: string, server: CommandServer, botId: string): McpStartCheck | undefined => {
    const health = state[name];
    return health && health.key === startKey(server) ? health.checks?.[standsFor(server, botId)] : undefined;
  };
  const remoteCooldownOf = (name: string, server: RemoteServer, botId: string): { at: number; error: string } | undefined => {
    const entry = remoteCooldowns.get(name);
    if (!entry) return undefined;
    if (entry.key !== remoteStartKey(server)) {
      remoteCooldowns.delete(name);
      return undefined;
    }
    const scope = standsFor(server, botId);
    const cooled = entry.checks[scope];
    if (!cooled) return undefined;
    if (now() - cooled.at >= REMOTE_COOLDOWN_MS) {
      delete entry.checks[scope];
      if (Object.keys(entry.checks).length === 0) remoteCooldowns.delete(name);
      return undefined;
    }
    return cooled;
  };
  const due = (check: McpStartCheck | undefined) => !check || now() - check.at >= (check.ok ? RECHECK_STARTED_MS : RECHECK_FAILED_MS);

  const record = (name: string, server: CommandServer, botId: string, key: string, generation: number, result: { ok: true } | { ok: false; error: string }) => {
    const current = deps.servers()[name];
    if (!current || (generations.get(name) ?? 0) !== generation || current.bot !== server.bot || startKey(current) !== key) return;
    const health = state[name]?.key === key && state[name]!.checks ? state[name]! : (state[name] = { key, checks: {} });
    health.checks[standsFor(server, botId)] = result.ok ? { ok: true, at: now() } : { ok: false, at: now(), error: result.error };
    const tell = !result.ok && health.told !== key;
    if (tell) health.told = key;
    save();
    if (!tell) return;
    const about = deps.users(name).find((bot) => bot.id === botId) ?? deps.users(name)[0];
    if (about) deps.tell(offNotice(name, server.bot ? about : null), about);
  };

  const check = (name: string, server: CommandServer, botId: string): Promise<void> => {
    const key = startKey(server);
    const generation = generations.get(name) ?? 0;
    const id = `${name}\u0000${standsFor(server, botId)}\u0000${key}\u0000${generation}`;
    const pending = running.get(id);
    if (pending) return pending;
    const work = slot(() => deps.start(name, server, botId))
      .catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }))
      .then((result) => record(name, server, botId, key, generation, result))
      .finally(() => running.delete(id));
    running.set(id, work);
    return work;
  };

  const checkUsers = (name: string, force: boolean) => {
    const server = deps.servers()[name];
    if (!server) return;
    for (const bot of deps.users(name)) {
      if (force || due(checkOf(name, server, bot.id))) void check(name, server, bot.id);
      if (!server.bot) return;
    }
  };

  return {
    /** Before a turn: waits for the first check of each of the bot's command servers, and starts any check due again in
     * the background, so a turn waits for a server at most once. */
    async prepare(botId: string, names: readonly string[]): Promise<void> {
      const servers = deps.servers(), first: Promise<void>[] = [];
      for (const name of names) {
        const server = servers[name];
        if (!server) continue;
        const last = checkOf(name, server, botId);
        if (!last) first.push(check(name, server, botId));
        else if (due(last)) void check(name, server, botId);
      }
      await Promise.all(first);
    },
    /** `mounted` without the command servers that did not start or remote servers in short-term cooldown. */
    usable<T extends McpServerSpec>(botId: string, mounted: Record<string, T>): Record<string, T> {
      const servers = deps.servers(), remotes = deps.remoteServers?.() ?? {};
      return Object.fromEntries(Object.entries(mounted).filter(([name]) => {
        if (servers[name]) return checkOf(name, servers[name], botId)?.ok !== false;
        if (remotes[name]) return !remoteCooldownOf(name, remotes[name], botId);
        return true;
      }));
    },
    /** Which of `names` are left out of this bot's turns, with why. */
    off(botId: string, names: readonly string[]): Array<{ name: string; error: string }> {
      const servers = deps.servers(), remotes = deps.remoteServers?.() ?? {};
      return names.flatMap((name) => {
        if (servers[name]) {
          const last = checkOf(name, servers[name], botId);
          return last && !last.ok ? [{ name, error: last.error ?? "It did not start." }] : [];
        }
        if (remotes[name]) {
          const cooled = remoteCooldownOf(name, remotes[name], botId);
          return cooled ? [{ name, error: cooled.error }] : [];
        }
        return [];
      });
    },
    /** Who a server is off for, by bot id. */
    offFor(name: string): string[] {
      const server = deps.servers()[name];
      if (server) return deps.users(name).filter((bot) => checkOf(name, server, bot.id)?.ok === false).map((bot) => bot.id);
      const remote = deps.remoteServers?.()[name];
      if (remote) return deps.users(name).filter((bot) => Boolean(remoteCooldownOf(name, remote, bot.id))).map((bot) => bot.id);
      return [];
    },
    /** The bot's AI reported these did not connect: command servers re-probe; non-auth remote servers enter short-term cooldown. */
    engineFailed(botId: string, names: readonly string[], reasons?: Readonly<Record<string, string>>): void {
      const servers = deps.servers(), remotes = deps.remoteServers?.() ?? {};
      for (const name of names) {
        if (servers[name]) {
          void check(name, servers[name], botId);
          continue;
        }
        const remote = remotes[name];
        if (!remote) continue;
        const rawReason = reasons?.[name];
        if (isMcpAuthFailureReason(rawReason)) continue;
        const key = remoteStartKey(remote);
        const existing = remoteCooldowns.get(name);
        const entry = existing && existing.key === key ? existing : { key, checks: {} };
        entry.checks[standsFor(remote, botId)] = {
          at: now(),
          error: sanitizeMcpFailureReason(rawReason) || "The remote MCP server did not respond in time",
        };
        remoteCooldowns.set(name, entry);
      }
    },
    /** Clears any active short-term remote cooldown once a probe or clean session confirms the server is reachable again. */
    recovered(name: string, botId?: string): void {
      const entry = remoteCooldowns.get(name);
      if (!entry) return;
      if (!botId) {
        remoteCooldowns.delete(name);
        return;
      }
      delete entry.checks[botId];
      delete entry.checks[EVERY_BOT];
      if (Object.keys(entry.checks).length === 0) remoteCooldowns.delete(name);
    },
    /** A server was added, changed or turned on: checked again now. */
    changed(name: string): void {
      remoteCooldowns.delete(name);
      generations.set(name, (generations.get(name) ?? 0) + 1);
      delete state[name];
      save();
      checkUsers(name, true);
    },
    /** In the background, every enabled command server not checked yet. */
    checkAll(): void {
      for (const name of Object.keys(deps.servers())) checkUsers(name, false);
    },
    /** Settles once every check started so far has. */
    async settled(): Promise<void> {
      while (running.size) await Promise.all(running.values());
    },
  };
}

export type McpHealth = ReturnType<typeof createMcpHealth>;
