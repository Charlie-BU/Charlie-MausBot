import { accessFromVisibility, type BotAccess, type BotAccessLevel, type GrantedLevel } from "../../../shared/bot-access";
import { botOwner } from "../../../shared/bot-owner";
import { api, type Bot } from "@/state/store";
import type { TeamPeople, TeamPerson } from "@/state/team-people";

/** The sharing this copy of the bot carries; an admin's copy from an older server carries only its visibility. */
export function accessOfBot(bot: Pick<Bot, "access" | "visibility">): BotAccess {
  return bot.access ?? accessFromVisibility(bot.visibility);
}

/** Whether this person may change the bot's sharing; off a team nobody shares a bot. */
export const canShare = (bot: Pick<Bot, "yourAccess">): boolean => bot.yourAccess === "edit";

/** Keep an editor's roster out of non-editors' UI, even while the bot is refreshing. */
export function botSharingSummary(bot: Pick<Bot, "access" | "visibility" | "yourAccess" | "onlyPeopleAdded" | "createdBy" | "reportsTo" | "defaultBot">) {
  if (bot.defaultBot?.person) return null;
  if (!canShare(bot)) {
    if (bot.yourAccess !== "view" && bot.yourAccess !== "chat") return null;
    return { kind: bot.onlyPeopleAdded ? "added" : "everyone" } as const;
  }
  const access = accessOfBot(bot);
  if (access.everyone !== "none") return { kind: "everyone" } as const;
  const owner = botOwner(bot);
  const entries = Object.keys(access.people).filter(email => email !== owner);
  return entries.length ? { kind: "people", entries } as const : { kind: "private" } as const;
}

/** The level a person gets when added; there is none to give when everyone already edits. */
export const levelWhenAdded = (everyone: BotAccessLevel): GrantedLevel | null => (everyone === "edit" ? null : "chat");

/** Admins and the owner can always edit, so they are never added; everyone else on the team not yet added can be. */
export function addablePeople(team: Pick<TeamPeople, "people">, access: BotAccess, owner: string | null, query: string): TeamPerson[] {
  const wanted = query.trim().toLowerCase();
  return team.people
    .filter((person) => person.role === "member" && person.email !== owner && !Object.hasOwn(access.people, person.email))
    .filter((person) => !wanted || person.name.toLowerCase().includes(wanted) || person.email.includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function withPerson(access: BotAccess, email: string, level: GrantedLevel | null): BotAccess {
  const people = { ...access.people };
  if (level) people[email] = level;
  else delete people[email];
  return { everyone: access.everyone, people };
}

export const personOf = (entry: string, team: Pick<TeamPeople, "people"> | null): TeamPerson | null => team?.people.find((person) => person.email === entry) ?? null;
export const nameOf = (entry: string, team: Pick<TeamPeople, "people"> | null): string => personOf(entry, team)?.name ?? entry;

export async function saveOwner(botId: string, email: string): Promise<Bot> {
  const answer = await api<{ bot: Bot }>(`/api/bots/${botId}/reports-to`, { method: "PUT", body: JSON.stringify({ email }) });
  return answer.bot;
}

export async function saveAccess(botId: string, access: BotAccess): Promise<Bot> {
  const answer = await api<{ bot: Bot }>(`/api/bots/${botId}/access`, { method: "PUT", body: JSON.stringify(access) });
  return answer.bot;
}
