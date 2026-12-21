import { Pause } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { t } from "@/lib/i18n";
import { useStore, type Bot, type Group } from "@/state/store";

export function RoomHoldsBanner({ group, members }: { group: Group; members: Bot[] }) {
  const { dispatch } = useStore();
  const held = members.filter((member) => group.holds?.[member.id]);
  if (!held.length) return null;
  return (
    <div className="w-full px-5">
      <div data-testid="room-holds" className="mb-1 flex flex-wrap items-center gap-1.5 px-2 text-[12px] text-bui-muted">
        <span className="flex min-w-0 max-w-full items-start gap-2">
          <Pause size={12} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("room.holds.banner", { names: held.map((member) => member.name).join(", ") })}</span>
        </span>
        {held.map((member) => (
          <BuiButton
            key={member.id}
            variant="link"
            size="xs"
            onClick={() => dispatch({ type: "setGroupHold", groupId: group.id, botId: member.id, held: false })}
            className="h-auto p-0 text-[12px] font-normal text-bui-link"
          >
            {t("room.holds.resume", { name: member.name })}
          </BuiButton>
        ))}
      </div>
    </div>
  );
}
