// A model missing from its engine's catalog is no reason to fall back: engines run IDs their catalog does not list.
import type { ModelSelection } from "./contracts.ts";
import { signedOut, type DefaultSelectionContext, type SelectableInstance } from "./default-model-selection.ts";

export type ThreadEngine = SelectableInstance & { enabled: boolean };

export type ModelUnavailableReason = "unavailable" | "signed-out";

export interface ThreadModelContext extends DefaultSelectionContext {
  allows?: (selection: ModelSelection) => boolean;
}

function canRunOn(engine: ThreadEngine | undefined, selection: ModelSelection, context: ThreadModelContext): engine is ThreadEngine {
  return Boolean(engine?.enabled) && engine!.snapshot.state === "available" && context.refusal?.(engine!) === undefined &&
    context.allows?.(selection) !== false;
}

export function modelUnavailableReason(
  own: ModelSelection,
  engine: (instanceId: string) => ThreadEngine | undefined,
  context: ThreadModelContext = {},
): ModelUnavailableReason | null {
  const mine = engine(own.instanceId);
  if (!canRunOn(mine, own, context)) return "unavailable";
  return signedOut(mine) ? "signed-out" : null;
}
