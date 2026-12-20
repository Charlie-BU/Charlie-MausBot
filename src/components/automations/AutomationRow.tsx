import { useId } from "react";
import { AppWindow, CalendarClock, Share2 } from "lucide-react";
import { BuiButton, BuiSwitch } from "@/beautiful";
import { automationSentence, automationStatus, automationSubtitle, runLine, statusLine, type Automation } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { isRoutineProblemRun } from "@/lib/routines";
import type { useAllAutomationActions } from "./app-actions";
import { FixButton, StatusMark } from "./parts";

export function AutomationRow({ automation, botName, active, actions, onOpen, onEdit }: {
  automation: Automation;
  botName: string;
  active: boolean;
  actions: ReturnType<typeof useAllAutomationActions>;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const description = useId();
  const status = automationStatus(automation);
  const name = automation.name.trim();
  const sentence = automationSentence(automation, botName);
  const schedule = automation.kind === "schedule" && automation.schedule;
  const unseen = automation.runs.find(run => isRoutineProblemRun(run) && !run.seenAt);
  const problem = unseen && runLine(unseen);
  const Icon = schedule ? CalendarClock : automation.kind === "app" ? AppWindow : Share2;
  const error = actions.errorFor?.endsWith(`:${automation.id}`) && actions.error;

  return (
    <li className="bui-automation-row" data-automation={automation.id} data-automation-status={status.state} data-selected={active}>
      <div className="bui-automation-kind" aria-hidden>
        <Icon size={17} />
        <StatusMark status={status} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="bui-automation-summary">
          <div className="min-w-0">
            <BuiButton variant="ghost" data-automation-open="" onClick={onOpen} aria-expanded={active}
              aria-describedby={name ? description : undefined}
              className="block h-auto max-w-full p-0 text-start text-bui-ink whitespace-normal text-[14px] font-semibold leading-5 [overflow-wrap:anywhere] after:absolute after:inset-0">
              {name || sentence}
            </BuiButton>
            {name && schedule && <span id={description} className="sr-only">{sentence}</span>}
            {name && schedule && automation.instructions.trim() && (
              <div aria-hidden title={sentence} className="mt-1 line-clamp-1 text-[13px] leading-5 text-bui-muted">{automation.instructions.trim().slice(0, 180)}</div>
            )}
          </div>
          <div className="min-w-0 text-[13px] leading-5">
            {name && <div aria-hidden={schedule ? true : undefined} id={schedule ? undefined : description} className="line-clamp-2 [overflow-wrap:anywhere]">{automationSubtitle(automation, botName)}</div>}
            {status.state !== "needs-you" && <div className="text-pretty text-[12px] tabular-nums text-bui-muted">{statusLine(automation)}</div>}
          </div>
        </div>
        {status.state === "needs-you" && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-bui-warning">
            {t("automations.needsYou", { reason: status.reason ?? "" })}
            <FixButton automation={automation} status={status} actions={actions} onEdit={onEdit} className="relative" />
          </div>
        )}
        {problem && (
          <BuiButton variant="text" onClick={onOpen} className="relative mt-1 text-start text-bui-danger">
            {problem.when} {problem.mark} {problem.text}
          </BuiButton>
        )}
        {!!automation.noStartStreak && (
          <div className="mt-1 text-[13px] text-bui-warning" data-automation-no-start="">{t("routines.noStartStreak", { count: automation.noStartStreak })}</div>
        )}
        {error && <p role="alert" className="mt-1 text-[12px] text-bui-danger">{error}</p>}
      </div>
      {status.state !== "done" ? (
        <BuiSwitch checked={automation.enabled} disabled={actions.busy === `toggle:${automation.id}`}
          aria-label={t("automations.toggle", { name: automation.name })} onClick={() => void actions.toggle(automation)}
          className="relative shrink-0" />
      ) : <span className="w-9" aria-hidden />}
    </li>
  );
}
