import { SegmentedControl } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { EventKind } from "../RoutineCalendarPage";

export function EventKindControl({ value, onChange }: { value: EventKind; onChange: (kind: EventKind) => void }) {
  return (
    <SegmentedControl<EventKind> label={t("routines.editor.type")} value={value} roleMode="buttons" onChange={onChange}
      options={[
        { value: "routine", label: t("routines.kind.routine") },
        { value: "call", label: t("routines.kind.call") },
      ]} />
  );
}
