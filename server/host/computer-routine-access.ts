import type { RoutineRunTrigger } from "../../shared/routines.ts";
import type { createCloudRoutineAuthors } from "../cloud-lending.ts";
import { workOrigin, type WorkOrigin } from "../peer-provenance.ts";
import { lendingPerson, lendingPersonKey, OWN_SERVER_LENDER, personKey, type OwnServer } from "../person-key.ts";
import type { Routine, RoutineRun } from "../routines.ts";
import type { PublicSession } from "../sessions.ts";
import { provenRequestPerson } from "../shared-computers.ts";
import type { Message } from "../store.ts";
import type { RoomRun } from "./acting-person.ts";
import { linePersonKey } from "./thread-person.ts";

type Turn = { botId: string; threadId: string; generation: string };
type Request = {
  messageId?: string;
  generations: ReadonlySet<string>;
  stopped?: boolean;
  automation?: RoutineRunTrigger;
  automationRunId?: string;
  origin?: WorkOrigin;
};

export function createComputerRoutineAccess(computerRoutineAuthors: ReturnType<typeof createCloudRoutineAuthors> | null, deps: {
  cloudPrincipal?: (turn: Turn) => string | null;
  request: (threadId: string) => Request | undefined;
  messagesFor: (threadId: string) => Message[];
  ownServer: () => OwnServer;
  sessions: () => readonly PublicSession[];
  activeRun: (threadId: string) => RoutineRun | null;
  verifiedRun: (run: RoutineRun, botId: string, threadId: string) => boolean;
  runStarter: (runId: string) => string | undefined;
  roomRun: (generation: string) => RoomRun | undefined;
}) {
  function directComputerPerson(capability: Omit<Turn, "botId">): string | null {
    return provenRequestPerson(deps.request(capability.threadId), capability.generation,
      (id) => linePersonKey(deps.messagesFor(capability.threadId).find((message) => message.id === id)));
  }

  function sharedComputerPrincipal(capability: Turn): string | null {
    if (deps.cloudPrincipal) return deps.cloudPrincipal(capability);
    const request = deps.request(capability.threadId);
    if (!request?.automation && !request?.automationRunId) return lendingPerson(directComputerPerson(capability), deps.ownServer(), () => deps.sessions());
    const run = deps.activeRun(capability.threadId);
    if (!run || request.stopped || !request.generations.has(capability.generation) || request.automationRunId !== run.id ||
        !["schedule", "startup", "manual"].includes(run.triggerSource ?? "") || request.automation !== run.triggerSource ||
        !deps.verifiedRun(run, capability.botId, capability.threadId)) return null;
    const lender = computerRoutineWriter(computerRoutineAuthors?.writer(run.routineId));
    return run.manual && deps.runStarter(run.id) !== lender ? null : lender;
  }

  function computerRoutineWriter(writer: string | undefined): string | null {
    if (!writer) return null;
    const own = deps.ownServer();
    if (writer === OWN_SERVER_LENDER) return own ? writer : null;
    const session = deps.sessions().find((one) => personKey(one) === writer);
    return session ? lendingPersonKey(session, own) : null;
  }

  function computerRoutineEditor(capability: Turn): string | null {
    const request = deps.request(capability.threadId);
    if (request?.automation || request?.automationRunId) {
      const lender = sharedComputerPrincipal(capability);
      return lender === OWN_SERVER_LENDER ? lender : null;
    }
    const room = deps.roomRun(capability.generation);
    if (room) {
      const line = room.requestMessageId && deps.messagesFor(capability.threadId).find((message) => message.id === room.requestMessageId);
      if (!line || room.cancelled || room.handedFor || workOrigin(line).kind !== "user") return null;
      const lender = computerRoutineWriter(linePersonKey(line));
      return lender === OWN_SERVER_LENDER ? lender : null;
    }
    if (request?.origin?.kind !== "user") return null;
    const person = directComputerPerson(capability);
    return computerRoutineWriter(person ?? undefined) === OWN_SERVER_LENDER ? OWN_SERVER_LENDER : person;
  }

  function ownsComputerRoutine(routine: Routine | undefined, editor: string | null): boolean {
    if (!routine || !editor || !computerRoutineAuthors?.authored(routine.id, routine)) return false;
    const writer = computerRoutineAuthors.writer(routine.id);
    return editor === OWN_SERVER_LENDER ? computerRoutineWriter(writer) === editor : writer === editor;
  }

  function computerRoutineSaved(routine: Routine, person: string | null) {
    if (!computerRoutineAuthors) return;
    if (person) computerRoutineAuthors.record(routine.id, routine, person);
    else computerRoutineAuthors.remove(routine.id);
  }
  return { sharedComputerPrincipal, computerRoutineEditor, ownsComputerRoutine, computerRoutineSaved };
}
