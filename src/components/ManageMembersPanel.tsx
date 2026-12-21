import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { BuiButton, useBuiScope } from "@/beautiful";
import { track } from "@/lib/analytics";
import { useStore, type Group } from "@/state/store";
import { BotPickerList } from "./BotPickerList";
import { RoomFarMembers, farMembersOf } from "./RoomFarMembers";
import { nextMemberIds } from "@/lib/room-members";
import { t } from "@/lib/i18n";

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
  const scope = useBuiScope("fixed inset-0 z-40 flex items-center justify-center bg-bui-scrim");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(group.memberIds));
  const [saveError, setSaveError] = useState<string | null>(null);
  const openedMemberIds = useRef([...group.memberIds]);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Archived bots stay listed while still members, or a room could keep a member you cannot remove.
  const bots = useMemo(
    () => state.bots.filter((b) => !b.hidden || group.memberIds.includes(b.id)),
    [state.bots, group.memberIds],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = () =>
      [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (element) => !element.hasAttribute("hidden"),
      );
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = focusable();
      if (!controls.length) return event.preventDefault();
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", onKey);
    return () => {
      dialog.removeEventListener("keydown", onKey);
      triggerRef.current?.focus();
    };
  }, [onClose, triggerRef]);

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

  return (
    <div
      {...scope}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("room.members.dialogLabel", { name: group.name })}
        className="w-[340px] rounded-bui-window border border-bui-strong bg-bui-elevated p-4 shadow-bui-overlay"
      >
        <div className="mb-1 text-[15px] font-semibold text-bui-ink">{t("room.members.title")}</div>
        <div className="mb-3 truncate text-[13px] text-bui-muted">{group.name}</div>
        <BotPickerList bots={bots} picked={picked} onToggle={toggle} emptyHint={t("room.members.emptyHint")} />
        <RoomFarMembers members={farMembersOf(group)} picked={picked} onToggle={toggle} />
        {!memberIds.length && <div className="mt-2 text-[12px] text-bui-muted">{t("room.members.needOne")}</div>}
        {saveError && (
          <div role="alert" className="mt-2 text-[12px] text-bui-danger">
            {saveError}
          </div>
        )}
        <div className="mt-3 flex gap-2">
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
      </div>
    </div>
  );
}
