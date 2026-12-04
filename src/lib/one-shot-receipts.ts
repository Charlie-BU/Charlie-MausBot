import { runsOnce } from "../../shared/limit-reset";
import type { Message } from "@/state/store";

export function oneShotReceipt(message: Pick<Message, "card" | "routineRun">, hidden: Record<string, number> = {}): boolean {
  const run = message.routineRun;
  if (run?.oneShot || (run && hidden[run.routineId] !== undefined)) return true;
  const request = message.card?.routineRequest;
  if (!request || !message.card?.answered) return false;
  const operation = request.operation;
  if (operation.action === "update" && operation.changes.schedule && runsOnce(operation.changes.schedule)) return true;
  const schedule = operation.action === "create" ? operation.routine.schedule : request.undo?.schedule ?? request.undo?.before?.schedule;
  return Boolean(schedule && runsOnce(schedule)) || (operation.action !== "create" && hidden[operation.routineId] !== undefined);
}
