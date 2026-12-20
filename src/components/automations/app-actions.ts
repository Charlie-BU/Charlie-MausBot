// The automation actions with app events added: pause, run now and delete reach /api/app-triggers for kind "app".

import { appTriggerApi } from "@/lib/app-triggers";
import type { Automation } from "@/lib/automations";
import type { RoutineRun } from "@/lib/routines";
import { useAutomationActions } from "./actions";

export function useAllAutomationActions() {
  const { attempt, ...base } = useAutomationActions();
  return {
    ...base,
    toggle: (automation: Automation) => automation.kind === "app"
      ? void attempt(`toggle:${automation.id}`, () => appTriggerApi.update(automation.id, { enabled: !automation.enabled }))
      : base.toggle(automation),
    runNow: (automation: Automation, onStarted?: (run: RoutineRun) => void) => automation.kind === "app"
      ? attempt(`run:${automation.id}`, () => appTriggerApi.test(automation.id))
      : base.runNow(automation, onStarted),
    deleteConfirmed: (automation: Automation) => automation.kind === "app"
      ? attempt(`delete:${automation.id}`, () => appTriggerApi.remove(automation.id))
      : base.deleteConfirmed(automation),
  };
}
