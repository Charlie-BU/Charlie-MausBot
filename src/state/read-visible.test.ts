import { expect, it } from "vitest";
import { markVisibleBotThreadsRead, markVisibleGroupThreadsRead, suppressInFlightBotReads, suppressInFlightGroupReads } from "./read-visible";
import type { AppState, BotAnnouncement, Group } from "./store";

it("marks the visible bot thread read while leaving a hidden task unread", () => {
  const bot = { id: "bot", unread: true, tasks: [
    { threadId: "main", unread: true, updatedAt: 10 }, { threadId: "fork", unread: true, updatedAt: 20 }, { threadId: "hidden", unread: true },
  ] } as unknown as BotAnnouncement;
  const state = { selectedId: "bot", activeView: "chat", bots: [{ id: "bot", threadId: "main" }],
    forkPanel: { kind: "group", ownerId: "room", threadId: "fork" } } as unknown as AppState;
  const read: Array<[string, number]> = [];
  markVisibleBotThreadsRead(state, bot, true, (_path, threadId, updatedAt) => read.push([threadId, updatedAt]));
  expect(read).toEqual([["main", 10]]);
  expect(bot.tasks?.map((task) => task.unread)).toEqual([false, true, true]);
  expect(bot.unread).toBe(true);
});

it("marks the main room and its open fork read", () => {
  const group = { id: "room", unread: true, tasks: [
    { threadId: "main", unread: true }, { threadId: "fork", unread: true }, { threadId: "hidden", unread: true },
  ] } as Partial<Group> & { id: string };
  const state = { selectedId: "room", activeView: "chat", groups: [{ id: "room", threadId: "main" }],
    forkPanel: { kind: "group", ownerId: "room", threadId: "fork" } } as unknown as AppState;
  const read: string[] = [];
  markVisibleGroupThreadsRead(state, group, true, (_path, threadId) => read.push(threadId));
  expect(read).toEqual(["main", "fork"]);
  expect(group.tasks?.map((task) => task.unread)).toEqual([false, false, true]);
  expect(group.unread).toBe(true);
});

it("suppresses stale pre-read SSE frames while a read is in flight, but keeps newer arrivals", () => {
  const inFlight = new Map([["bot:main", { covers: 10, again: false }], ["group:room:main", { covers: 10, again: false }]]);
  const staleBot = { id: "bot", threadId: "main", unread: true, tasks: [{ threadId: "main", unread: true, updatedAt: 10 }] } as unknown as BotAnnouncement;
  suppressInFlightBotReads(staleBot, inFlight);
  expect(staleBot.unread).toBe(false);
  expect(staleBot.tasks?.[0]?.unread).toBe(false);

  const newerBot = { id: "bot", threadId: "main", unread: true, tasks: [{ threadId: "main", unread: true, updatedAt: 11 }] } as unknown as BotAnnouncement;
  suppressInFlightBotReads(newerBot, inFlight);
  expect(newerBot.unread).toBe(true);
  expect(newerBot.tasks?.[0]?.unread).toBe(true);

  const staleGroup = { id: "room", threadId: "main", unread: true, tasks: [{ threadId: "main", unread: true, updatedAt: 10 }] } as Partial<Group> & { id: string };
  suppressInFlightGroupReads(staleGroup, inFlight);
  expect(staleGroup.unread).toBe(false);
  expect(staleGroup.tasks?.[0]?.unread).toBe(false);
});
