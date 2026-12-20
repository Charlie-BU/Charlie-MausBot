import { Cloud, Laptop } from "lucide-react";
import { BuiDisclosure, BuiField, BuiSelect, BuiSwitch, SegmentedControl } from "@/beautiful";
import { t } from "@/lib/i18n";
import { durationLabel } from "@/lib/schedule-label";
import {
  ROUTINE_GOAL_RUN_LIMIT_MINUTES,
  ROUTINE_RUN_LIMIT_MINUTES,
  ROUTINE_RUN_LIMIT_MAX_MINUTES,
  type RoutineRunOn,
} from "@/lib/routines";
import { EVENT_DURATION_OPTIONS } from "./recurrence";

const RUN_LIMIT_OPTIONS = [...EVENT_DURATION_OPTIONS, 300, 360, 480, 720, ROUTINE_RUN_LIMIT_MAX_MINUTES];

export function ExecutionOptions({
  roomGoal, cloudHome, cloudReady, runOn, setRunOn, timeoutMinutes, setTimeoutMinutes,
  repeating, overlap, setOverlap, runOnStartup, setRunOnStartup,
}: {
  roomGoal: boolean;
  cloudHome: boolean;
  cloudReady: boolean;
  runOn: RoutineRunOn;
  setRunOn: (value: RoutineRunOn) => void;
  timeoutMinutes: number | null;
  setTimeoutMinutes: (value: number | null) => void;
  repeating: boolean;
  overlap: "skip" | "queue";
  setOverlap: (value: "skip" | "queue") => void;
  runOnStartup: boolean;
  setRunOnStartup: (value: boolean) => void;
}) {
  const duration = durationLabel(roomGoal ? ROUTINE_GOAL_RUN_LIMIT_MINUTES : ROUTINE_RUN_LIMIT_MINUTES);
  const summary = timeoutMinutes == null
    ? t("routines.runLimit.none", { duration })
    : t("routines.runLimit.some", { duration: durationLabel(timeoutMinutes) });
  return (
    <BuiDisclosure className="bui-routine-options" summary={summary}
      defaultOpen={runOnStartup || overlap === "queue" || runOn === "cloud"}>
      <div className="bui-routine-stack">
        {roomGoal ? (
          <div>
            <div className="font-medium">{t(cloudHome ? "routines.editor.goalRunsOnCloud" : "routines.editor.goalRunsOnComputer")}</div>
            <p className="bui-meta">{t("routines.editor.roomGoalKept")}</p>
          </div>
        ) : (
          <div className="bui-field">
            <span className="font-medium">{t("routines.editor.goalWhere")}</span>
            <SegmentedControl<RoutineRunOn> roleMode="buttons" label={t("routines.editor.goalWhere")}
              className="bui-segments-fill" value={runOn} onChange={setRunOn}
              options={[
                { value: "maus", label: <><Laptop size={15} aria-hidden />{t("routines.editor.currentSetup")}</> },
                { value: "cloud", disabled: !cloudReady,
                  dataAttributes: { "data-bui-hint": t(cloudHome ? "routines.runsOn.boatHintCloudHome" : "routines.runsOn.boatHint") },
                  label: <><Cloud size={15} aria-hidden />{t("routines.runsOn.boat")}</> },
              ]} />
            <p className="bui-meta">{t(runOn === "maus" ? "routines.editor.currentSetupHint"
              : cloudHome ? "routines.runsOn.boatHintCloudHome" : "routines.runsOn.boatHint")}</p>
          </div>
        )}
        <BuiField label={t("routines.runLimit.stopAfter")} hint={t("routines.runLimit.help", { duration })}>
          {({ id, ...description }) => (
            <BuiSelect<number | ""> id={id} triggerProps={description} aria-label={t("routines.runLimit.label")}
              value={timeoutMinutes ?? ""} onChange={value => setTimeoutMinutes(value === "" ? null : value)}
              options={[
                { value: "", label: t("routines.runLimit.noLimit", { duration }) },
                ...RUN_LIMIT_OPTIONS.map(value => ({ value, label: durationLabel(value) })),
              ]} />
          )}
        </BuiField>
        {repeating && (
          <>
            <BuiField label={t("routines.overlapLabel")}
              hint={t(overlap === "queue" ? "routines.overlapQueueHelp" : "routines.overlapSkipHelp")}>
              {({ id, ...description }) => (
                <BuiSelect<"skip" | "queue"> id={id} triggerProps={description}
                  value={overlap} onChange={setOverlap} options={[
                    { value: "skip", label: t("routines.overlapSkip") },
                    { value: "queue", label: t("routines.overlapQueue") },
                  ]} />
              )}
            </BuiField>
            <label className="bui-routine-switch">
              <span>
                {t("routines.runOnStartupLabel")}
                <span className="bui-meta">{t("routines.runOnStartupHelp")}</span>
              </span>
              <BuiSwitch aria-label={t("routines.runOnStartupLabel")} checked={runOnStartup} onChange={setRunOnStartup} />
            </label>
          </>
        )}
      </div>
    </BuiDisclosure>
  );
}
