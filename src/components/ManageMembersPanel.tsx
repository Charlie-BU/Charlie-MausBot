import { useMemo, useRef, useState, type RefObject } from "react";
import { BuiButton, BuiModal } from "@/beautiful";
import { track } from "@/lib/analytics";
import { useStore, type Group } from "@/state/store";
import { BotPickerList } from "./BotPickerList";
import { RoomFarMembers, farMembersOf } from "./RoomFarMembers";
import { nextMemberIds } from "@/lib/room-members";
import { t } from "@/lib/i18n";
import { useOverlayPhase } from "./ModalPresence";

export function ManageMembersPanel({
  group,
  onClose,
  triggerRef,
}: {
  group: Group;
  onClose: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { state, dispatch } = useStore();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(group.memberIds));
  const [saveError, setSaveError] = useState<string | null>(null);
  const openedMemberIds = useRef([...group.memberIds]);

  // Archived bots stay listed while still members, or a room could keep a member you cannot remove.
  const bots = useMemo(
    () => state.bots.filter((b) => !b.hidden || group.memberIds.includes(b.id)),
    [state.bots, group.memberIds],
  );

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const memberIds = nextMemberIds(
    group.memberIds,
    picked,
    bots.map((b) => b.id),
  );
  const changed = memberIds.length !== group.memberIds.length || memberIds.some((id, i) => id !== group.memberIds[i]);

  const save = () => {
    if (!memberIds.length) return;
    const opened = openedMemberIds.current;
    const rosterChanged =
      opened.length !== group.memberIds.length || opened.some((id, index) => id !== group.memberIds[index]);
    if (rosterChanged) {
      setSaveError(t("room.members.changed"));
      return;
    }
    if (changed) {
      dispatch({ type: "patchGroup", groupId: group.id, patch: { memberIds } });
      track("room_members_changed", {
        members: memberIds.length,
        added: memberIds.filter((id) => !group.memberIds.includes(id)).length,
        removed: group.memberIds.filter((id) => !memberIds.includes(id)).length,
      });
    }
    onClose();
  };

  const open = useOverlayPhase() !== "out";
  return (
    <BuiModal
      open={open}
      width={340}
      title={t("room.members.title")}
      ariaLabel={t("room.members.dialogLabel", { name: group.name })}
      closable={false}
      returnFocusRef={triggerRef}
      onClose={onClose}
      footer={
        <div className="flex w-full gap-2">
          <BuiButton onClick={onClose} className="flex-1">
            {t("common.cancel")}
          </BuiButton>
          <BuiButton
            variant="primary"
            onClick={save}
            disabled={!memberIds.length}
            className="flex-1"
          >
            {!memberIds.length ? t("common.save") : memberIds.length === 1 ? t("room.members.saveOne") : t("room.members.saveMany", { count: memberIds.length })}
          </BuiButton>
        </div>
      }
    >
      <div className="mb-3 truncate text-[13px] text-bui-muted">{group.name}</div>
      <BotPickerList bots={bots} picked={picked} onToggle={toggle} emptyHint={t("room.members.emptyHint")} />
      <RoomFarMembers members={farMembersOf(group)} picked={picked} onToggle={toggle} />
      {!memberIds.length && <div className="mt-2 text-[12px] text-bui-muted">{t("room.members.needOne")}</div>}
      {saveError && (
        <div role="alert" className="mt-2 text-[12px] text-bui-danger">
          {saveError}
        </div>
      )}
    </BuiModal>
  );
}
