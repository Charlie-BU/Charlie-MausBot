import { BuiButton, BuiModal, BuiTextArea, SegmentedControl } from "@/beautiful";
import { useState } from "react";
import { AppWindow, CalendarClock, Send, Share2 } from "lucide-react";

import { useOverlayPhase } from "../ModalPresence";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { useStore, type Bot } from "@/state/store";
import { Select } from "../Select";

export type SetUpKind = "schedule" | "webhook" | "app";

/** The bot "+ New" talks to: the one open now, else the one most recently talked to. */
export function defaultBot(bots: readonly Bot[], selectedId: string): Bot | undefined {
  const open = bots.find((bot) => bot.id === selectedId);
  if (open) return open;
  const lastAt = (bot: Bot) => bot.messages.at(-1)?.at ?? 0;
  return [...bots].sort((left, right) => lastAt(right) - lastAt(left))[0];
}

/** "+ New": say what should happen and a bot sets it up in chat, exactly as if you had asked it there. */
export function NewAutomation({ initialText = "", onClose, onSetUpYourself }: {
  initialText?: string;
  onClose: () => void;
  /** The bot this box would have asked, so the editor starts with it chosen. */
  onSetUpYourself: (kind: SetUpKind, botId: string) => void;
}) {
  const { state, dispatch } = useStore();
  const bots = state.bots.filter((bot) => !bot.hidden);
  const [text, setText] = useState(initialText);
  const [botId, setBotId] = useState(() => defaultBot(bots, state.selectedId)?.id ?? "");
  const [yourself, setYourself] = useState(false);
  const [kind, setKind] = useState<SetUpKind>("schedule");
  const open = useOverlayPhase() !== "out";
  const bot = bots.find((candidate) => candidate.id === botId);

  const send = () => {
    const request = text.trim();
    if (!request || !bot) return;
    // A normal chat message: the bot sets the automation up with its trigger tool and the person sees its card there.
    dispatch({ type: "select", id: bot.id });
    dispatch({ type: "send", botId: bot.id, text: request, threadId: bot.threadId });
    onClose();
  };
  return (
    <BuiModal inline open={open} width="min(510px, 100%)" onClose={onClose}
      title={t(yourself ? "automations.newBox.when" : "automations.newBox.title")} closeLabel={t("automations.newBox.cancel")}
      footer={yourself ? <>
        <BuiButton variant="ghost" className="me-auto" onClick={() => setYourself(false)}>{t("automations.newBox.back")}</BuiButton>
        <BuiButton variant="primary" onClick={() => onSetUpYourself(kind, bot?.id ?? "")}>{t("automations.newBox.continue")}</BuiButton>
      </> : <>
        <BuiButton variant="text" className="me-auto text-start" onClick={() => setYourself(true)}>{t("automations.newBox.yourself")}</BuiButton>
        <BuiButton variant="primary" disabled={!text.trim() || !bot} icon={<Send size={14} />} onClick={send}>
          {t("automations.newBox.send")}
        </BuiButton>
      </>}>
      {yourself ? (
        <SegmentedControl<SetUpKind> vertical className="bui-segments-fill bui-automation-kinds"
          label={t("automations.newBox.when")} value={kind} onChange={setKind}
          options={[
            { value: "schedule", label: <><CalendarClock size={16} aria-hidden />{t("automations.newBox.onSchedule")}</> },
            { value: "app", label: <><AppWindow size={16} aria-hidden />{t("automations.newBox.whenAppEvent")}</> },
            { value: "webhook", label: <><Share2 size={16} aria-hidden />{t("automations.newBox.whenApp")}</> },
          ]} />
      ) : (
        <>
          <BuiTextArea autoFocus value={text} onChange={setText} rows={4}
            aria-label={t("automations.newBox.title")} placeholder={t("automations.newBox.placeholder")}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !imeComposing(event.nativeEvent)) {
                event.preventDefault();
                send();
              }
            }} />
          {bots.length === 0 && <p className="mt-2 text-[13px] text-bui-warning">{t("automations.newBox.noBots")}</p>}
          {bots.length > 1 && (
            <label className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-bui-muted">
              {t("automations.newBox.bot")}
              <Select size="sm" value={botId} onChange={(event) => setBotId(event.target.value)}
                aria-label={t("automations.newBox.bot")} className="min-w-0 max-w-[min(220px,100%)]">
                {bots.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
              </Select>
            </label>
          )}
        </>
      )}
    </BuiModal>
  );
}
