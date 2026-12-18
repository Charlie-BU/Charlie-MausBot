// The owner's paired phones as bot tools, wired once by server/index.ts: the registry and the jobs a phone polls, which
// sends came from a phone, whose turn may reach the phones, what a turn mounts and is told, and the /api/phones routes.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { cloudHomeLendingRefusal, cloudHomeOwnTurnRefusal, createCloudRoutineAuthors, type CloudLendingTurn } from "../cloud-lending.ts";
import { workOrigin } from "../peer-provenance.ts";
import { personKey } from "../person-key.ts";
import type { PhoneBot, PhonePlace } from "../phones/access.ts";
import { createPhoneHost, type PhoneLocateOutcome } from "../phones/host.ts";
import { PhoneJobs } from "../phones/jobs.ts";
import { PhoneMediaStore } from "../phones/media.ts";
import { adoptExistingRoutines, desktopLendingTurn, desktopPhonesOffered } from "../phones/owner.ts";
import { PhoneRegistry } from "../phones/registry.ts";
import { createPhoneSends } from "../phones/sends.ts";
import type { LoopbackTrust, RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { createPhoneRoutes, PHONE_ACCESS_CHANGED, phoneKey } from "../routes/phones.ts";
import type { SessionRegistry } from "../sessions.ts";
import type { BotRecord, Store } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";

type Turn = { botId: string; threadId: string; generation: string };

/** The owner of a desktop's phones: whoever works at this machine or holds an admin session. */
const DESKTOP_OWNER = "owner";

export interface PhonesDeps {
  dataDir: string;
  /** A Team Cloud or a hosted workspace: several people share it, so no phone is anyone's. */
  shared: boolean;
  cloudHome: boolean;
  /** The Cloud home owner's key; null off a Cloud home. */
  cloudOwnerKey: string | null;
  loopbackTrust: LoopbackTrust;
  sharedMembership(): boolean;
  store: Pick<Store, "appendMessage" | "bot" | "groupByThread" | "messagesFor">;
  sessions: Pick<SessionRegistry, "list" | "isLive" | "onSessionRevoked">;
  routines(): { listRoutines(): Routine[] } | null;
  ownerOrAdmin(auth: RequestAuth): boolean;
  cloudOwnerSession(auth: RequestAuth): boolean;
  /** The lent-Mac test on a Cloud home: null when the turn may use the owner's things. */
  cloudLendingRefusal(turn: Turn): string | null;
  cloudLendingTurn(turn: Turn): CloudLendingTurn;
  /** The harness's record says this turn's work came from the user. */
  originIsUser(turn: Turn): boolean;
  /** The thread's latest direct request: the line it answers, a routine's trigger, where its work came from. */
  request(threadId: string): { messageId?: string; automation?: unknown; origin?: { kind: string } } | undefined;
  /** Nudges the owner's open apps: a job is waiting for a phone. */
  nudge(frame: { kind: "device.job"; phone: string; id: string }): void;
  /** Mints the turn's device capability. */
  mint(botId: string, turn: { threadId: string; generation: string }): string;
  harnessUrl: string;
  active(turn: Turn): boolean;
}

export type Phones = ReturnType<typeof createPhones>;

export function createPhones(deps: PhonesDeps) {
  const { store } = deps;
  const registry = new PhoneRegistry(join(deps.dataDir, "phones.json"));
  const sends = createPhoneSends();
  const media = new PhoneMediaStore();
  const jobs = new PhoneJobs((phone, id) => deps.nudge({ kind: "device.job", phone, id }));
  const unsubscribe = deps.sessions.onSessionRevoked((id) => {
    const key = `session:${id}`;
    try { registry.remove(key); } catch {}
    jobs.drop(key, PHONE_ACCESS_CHANGED);
  });
  const ownerRoutinesFile = join(deps.dataDir, "owner-routines.json");
  const routineRecordsExisted = existsSync(ownerRoutinesFile);
  /** Off a Cloud home: the routines the desktop owner wrote, so their runs and reports keep the owner's phones. */
  const routineAuthors = deps.cloudHome ? null : createCloudRoutineAuthors(ownerRoutinesFile);
  const desktopPhones = () => desktopPhonesOffered({ sharedMembership: deps.sharedMembership(), loopbackTrust: deps.loopbackTrust });
  /** Whose phones this server offers at all, before any turn is looked at. */
  const owner = () => (deps.shared ? null : deps.cloudHome ? deps.cloudOwnerKey : desktopPhones() ? DESKTOP_OWNER : null);

  function ownerOf(auth: RequestAuth): string | null {
    if (deps.shared) return null;
    if (deps.cloudHome) return deps.cloudOwnerSession(auth) ? deps.cloudOwnerKey : null;
    return desktopPhones() && deps.ownerOrAdmin(auth) ? DESKTOP_OWNER : null;
  }

  function desktopTurn(turn: Turn): CloudLendingTurn {
    return desktopLendingTurn({ ...deps.cloudLendingTurn(turn), thread: store.messagesFor(turn.threadId) }, {
      adminPersons: () => new Set(deps.sessions.list().filter((session) => session.scopes.includes("admin")).map((session) => personKey(session))),
      originIsUser: () => deps.originIsUser(turn),
      ownerWrote: (id) => {
        const routine = deps.routines()?.listRoutines().find((candidate) => candidate.id === id);
        return Boolean(routine && routineAuthors?.authored(routine.id, routine));
      },
    });
  }

  // Settings and themes require the whole conversation. Only phone operations can start fresh at the owner's direct request.
  function resolveOwner(turn: Turn, scope: "conversation" | "phone"): string | null {
    const key = owner();
    if (key === null) return null;
    const desktop = deps.cloudHome ? null : desktopTurn(turn);
    const refusal = desktop ? cloudHomeLendingRefusal(desktop) : deps.cloudLendingRefusal(turn);
    if (refusal === null) return key;
    if (scope !== "phone" || refusal !== "someone-else" || store.groupByThread(turn.threadId) || !deps.originIsUser(turn)) return null;
    const base = desktop ?? deps.cloudLendingTurn(turn);
    const request = base.request;
    if (!request?.messageId || request.automation !== undefined || request.origin?.kind !== "user") return null;
    const lines = store.messagesFor(turn.threadId);
    const index = lines.findIndex(line => line.id === request.messageId);
    if (index < 0 || workOrigin(lines[index]).kind !== "user") return null;
    const thread = lines.slice(index);
    if (thread.some(line => line.webhookPost || line.automation || line.kind === "routine.run" || line.relayed || line.peerAsk || line.via === "api")) return null;
    return cloudHomeOwnTurnRefusal({ ...base, thread, reportsFromOthers: false }) === null ? key : null;
  }

  const turnOwner = (turn: Turn) => resolveOwner(turn, "conversation");
  const phoneOwner = (turn: Turn) => resolveOwner(turn, "phone");

  const registeredKeyOf = (auth: RequestAuth): string | null => {
    const key = phoneKey(auth);
    return key !== null && registry.get(key) !== undefined ? key : null;
  };

  const fromPhone = (auth: RequestAuth): boolean => registeredKeyOf(auth) !== null;

  const host = createPhoneHost({
    registry, jobs, media, dataDir: deps.dataDir, bot: (id) => store.bot(id), turnOwner: phoneOwner,
    inRoom: (threadId) => Boolean(store.groupByThread(threadId)),
    appendMessage: (threadId, message) => { store.appendMessage(threadId, message as Parameters<typeof store.appendMessage>[1]); },
    active: deps.active,
  });

  return {
    routineAuthors,
    fromPhone,
    noteSend: (sendId: string, auth?: RequestAuth) => sends.note(sendId, auth ? registeredKeyOf(auth) : null),
    /** A fresh send id, known as the phone's when one of the owner's registered phones made the send. */
    sendIdFor(auth: RequestAuth): string {
      const sendId = randomUUID().replaceAll("-", "");
      const key = registeredKeyOf(auth);
      if (key) sends.note(sendId, key);
      return sendId;
    },
    turnOwner,
    /** Where the person is, from where the turn came from: the phone's send, the person at the computer, or nobody. */
    place(threadId: string, personAsked: boolean, messageId?: string): PhonePlace {
      const request = deps.request(threadId);
      const id = messageId ?? request?.messageId;
      const line = id ? store.messagesFor(threadId).find((message) => message.id === id) : undefined;
      if (sends.has(line?.sendId)) return "phone";
      if (request) return personAsked && !request.automation && request.origin?.kind === "user" ? "computer" : "unattended";
      return messageId !== undefined && line && personAsked ? "computer" : "unattended";
    },
    locate(turn: Turn, sendId: string | undefined, options: { signal?: AbortSignal; active?: () => boolean } = {}): Promise<PhoneLocateOutcome> {
      return host.locate(turn, {
        fromPhone: sends.has(sendId),
        preferredKey: sends.keyOf(sendId),
        signal: options.signal,
        active: options.active,
      });
    },
    /** Only for the owner's own turn and a bot granted an MCP-backed app one of the owner's phones allows. */
    integration(bot: BotRecord, turn: { threadId: string; generation: string }) {
      return host.integration(bot, phoneOwner({ botId: bot.id, ...turn }), () => deps.mint(bot.id, turn), deps.harnessUrl);
    },
    /** A turn's phone parts: what it may use and where the person is, or (unmounted) why the owner's phone is not here. */
    promptParts(bot: PhoneBot, input: { mounted: boolean; offered: boolean; turn: Turn; place: PhonePlace }): PromptPart[] {
      const permittedOwner = phoneOwner(input.turn);
      if (input.mounted || (input.offered && permittedOwner !== null && !host.mounts(bot, permittedOwner) && host.hasGrantedApp(bot, permittedOwner))) {
        return host.parts(bot, permittedOwner, input.place);
      }
      return [{ id: "device", label: "Phone", text: input.offered ? host.withheld(bot, owner()) : "" }];
    },
    /** The bot settings preview: the owner's phone as a turn at the computer would see it. */
    previewParts(bot: PhoneBot, offered: boolean): PromptPart[] {
      const phoneOwner = owner();
      return offered && host.hasGrantedApp(bot, phoneOwner) ? host.parts(bot, phoneOwner, "computer") : [];
    },
    handle: host.handle,
    toolListing: host.toolListing,
    routes: createPhoneRoutes({ registry, jobs, media, owner: ownerOf, isAdmin: deps.ownerOrAdmin, live: (auth) => auth.kind !== "session" || deps.sessions.isLive(auth.session.id) }),
    /** How many phones run the phone app here. */
    paired: (): number => registry.list(null, () => false).length,
    /** Routines written before records were kept are the owner's on a single-person desktop: record them once. */
    adoptRoutines() {
      if (!routineAuthors) return;
      adoptExistingRoutines({
        recordsExisted: routineRecordsExisted, offered: desktopPhones(),
        otherPeople: deps.sessions.list().some((session) => !session.scopes.includes("admin")),
        routines: deps.routines()?.listRoutines() ?? [],
        record: (routine) => routineAuthors.record(routine.id, routine), persist: () => routineAuthors.persist(),
      });
    },
    /** Anyone else's edit makes the routine no longer the owner's; the owner's keeps or renews it. */
    routineEdited(auth: RequestAuth, routine: Routine, ownersAgain: boolean) {
      if (!routineAuthors) return;
      if (!deps.ownerOrAdmin(auth)) routineAuthors.forget(routine.id);
      else if (ownersAgain) routineAuthors.record(routine.id, routine);
    },
    close: () => { unsubscribe(); jobs.close(); media.clear(); },
  };
}
