import { useState } from "react";
import { BuiButton } from "@/beautiful";

import { t } from "@/lib/i18n";
import { api, useStore, type Group } from "@/state/store";

/** One line in a room its department's Chief of Staff is not in: why its work stops for approvals, and the way to add it. */
export function RoomChiefAbsent({ group }: { group: Group }) {
  const { dispatch } = useStore();
  const [busy, setBusy] = useState(false);
  const chief = group.chiefAbsent;
  if (!chief) return null;
  const add = () => {
    setBusy(true);
    void api(`/api/groups/${group.id}`, { method: "PATCH", body: JSON.stringify({ memberIds: [...group.memberIds, chief.botId] }) })
      .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="w-full px-5">
      <p data-testid="room-chief-absent" className="mb-1 px-2 text-[12px] text-bui-muted">
        {t("room.chiefAbsent.hint", { name: chief.name })}{" "}
        <BuiButton variant="link" size="xs" disabled={busy} onClick={add} className="inline h-auto p-0 text-[12px] font-normal text-bui-link">
          {t("room.chiefAbsent.add", { name: chief.name })}
        </BuiButton>
      </p>
    </div>
  );
}
