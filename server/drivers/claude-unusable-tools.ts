import { disabledNativeSkillNames } from "../native-skill-choices.ts";

// Built-in Claude Code tools (through 2.1.337) that work only in Claude Code's own terminal/cloud UI or collide with a bot turn:
// Workflow runs in the background, which a turn turns off, and needs a person opting in at /workflows; ScheduleWakeup, Sleep
// and RemoteTrigger pace a /loop, block a turn or manage Anthropic-hosted triggers where a bot has wait_until and trigger;
// ReportFindings and EnterPlanMode/ExitPlanMode expect an interactive host UI/mode a bot turn never runs; ListAgents lists this
// machine's other Claude sessions; EnterWorktree/ExitWorktree move cwd out of the assigned task workspace; NotebookEdit carries
// Jupyter cell schema on every call when shell/Python handles rare notebooks. An engine or a guest turn that lists its own tools
// has left them out already, and a bot that inherits this machine's setup keeps them.
export const BUILT_INS_NO_BOT_CAN_USE = [
  "Workflow",
  "ScheduleWakeup",
  "ReportFindings",
  "ListAgents",
  "EnterPlanMode",
  "ExitPlanMode",
  "EnterWorktree",
  "ExitWorktree",
  "RemoteTrigger",
  "Sleep",
  "NotebookEdit",
] as const;

export function unusableBuiltIns(turn: { isolated: boolean; listsTools: boolean; guest: boolean }): readonly string[] {
  return turn.isolated && !turn.listsTools && !turn.guest ? BUILT_INS_NO_BOT_CAN_USE : [];
}

/** A deny rule per native skill this bot switched off: Claude Code then refuses that skill both as a tool call and as a typed /name. */
export function claudeDisabledNativeSkillRules(botId: string | undefined): string[] {
  return botId ? disabledNativeSkillNames(botId).map((name) => `Skill(${name})`) : [];
}
