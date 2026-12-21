import { BuiButton, BuiInput, useBuiScope } from "@/beautiful";
import { useState } from "react";
import { track } from "@/lib/analytics";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { BotPickerList } from "./BotPickerList";

/** Sidebar → New channel: name it, optionally file it under a context, pick its bots. */
export function NewRoomPanel({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const scope = useBuiScope("fixed inset-0 z-40 flex items-center justify-center bg-bui-scrim p-4");
  const bots = state.bots.filter((b) => !b.hidden);
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const create = () => {
    if (!picked.size) return;
    dispatch({
      type: "createGroup",
      memberIds: [...picked],
      name: name.trim() || undefined,
      section: section.trim() || undefined,
    });
    track("room_created", { members: picked.size, context: Boolean(section.trim()) });
    onClose();
  };
  return (
    <div
      {...scope}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="animate-pop-in w-[360px] max-w-full rounded-bui-window bg-bui-surface p-5 shadow-bui-overlay">
        <div className="mb-3.5 text-[15px] font-semibold text-bui-ink">{t("sidebar.newChannel.title")}</div>
        <div className="mb-3 flex flex-col gap-2.5">
          <BuiInput
            autoFocus
            maxLength={100}
            value={name}
            onChange={setName}
            onKeyDown={(e) => {
              if (imeComposing(e.nativeEvent)) { e.stopPropagation(); return; }
              if (e.key === "Enter") create();
              if (e.key === "Escape") onClose();
            }}
            aria-label={t("sidebar.newChannel.nameLabel")}
            placeholder={t("sidebar.newChannel.name")}
          />
          <BuiInput
            value={section}
            maxLength={60}
            onChange={setSection}
            onKeyDown={(e) => {
              if (imeComposing(e.nativeEvent)) { e.stopPropagation(); return; }
              if (e.key === "Enter") create();
              if (e.key === "Escape") onClose();
            }}
            placeholder={t("sidebar.newChannel.context")}
            aria-label={t("sidebar.newChannel.contextAria")}
          />
        </div>
        <BotPickerList
          bots={bots}
          picked={picked}
          onToggle={toggle}
          emptyHint={t("sidebar.newChannel.emptyHint")}
        />
        <BuiButton
          variant="primary"
          block
          onClick={create}
          disabled={!picked.size}
          className="mt-3.5"
        >
          {picked.size === 0
            ? t("sidebar.newChannel.create")
            : picked.size === 1
              ? t("sidebar.newChannel.createOne")
              : t("sidebar.newChannel.createMany", { count: picked.size })}
        </BuiButton>
      </div>
    </div>
  );
}
