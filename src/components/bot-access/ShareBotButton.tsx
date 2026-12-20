import { BuiButton, BuiIconButton, BuiToast, useBuiScope } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Share, Users } from "lucide-react";

import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { useTeamPeople } from "@/state/team-people";
import { botSharingSummary, saveAccess } from "./access";
import { PeopleStack } from "./PeopleStack";
import { ShareBotDialog, type AccessChange } from "./ShareBotDialog";

const TOAST_MS = 6_000;

export function TeamBotAccess({ bot, teamName }: { bot: Bot; teamName: string }) {
  const team = useTeamPeople();
  const scope = useBuiScope("bui-bot-access");
  const summary = botSharingSummary(bot);
  if (!summary) return null;
  const label = summary.kind === "added" ? t("botAccess.onlyAdded") : t("teamSettings.everyone", { team: teamName });
  return <span {...scope} data-header-share={summary.kind}>
    <ShareBotButton bot={bot} leading={open => {
      if (summary.kind === "private") return null;
      if (summary.kind === "people") return <>
        <span className="bui-access-roster"><PeopleStack entries={summary.entries} team={team} shown={3} onOpen={open} /></span>
        <span className="bui-access-count"><PeopleStack entries={summary.entries} team={team} shown={0} size={34} onOpen={open} /></span>
      </>;
      return <BuiButton variant="ghost" size="sm" data-shared-with-marker={summary.kind} aria-haspopup="dialog"
        data-bui-hint={label} aria-label={label} onClick={open} icon={<Users size={16} aria-hidden="true" />} />;
    }} />
  </span>;
}

/** The team's name, or null anywhere but a team. */
export function useTeamName(): string | null {
  const { state } = useStore();
  const team = (state.config as { team?: { name?: unknown } } | null | undefined)?.team;
  return typeof team?.name === "string" && team.name ? team.name : null;
}

/** A bot's Share button on a team: opens who has access. `headerMenu` holds what else the button offers there, and
 * `leading` what sits before the button and opens the same dialog. */
export function ShareBotButton({ bot, className, headerMenu, iconSize = 16, leading }: {
  bot: Bot; className?: string; headerMenu?: ReactNode; iconSize?: number; leading?: (open: () => void) => ReactNode;
}) {
  const teamName = useTeamName();
  const [open, setOpen] = useState(false);
  const [change, setChange] = useState<AccessChange | null>(null);
  const settled = useCallback(() => setChange(null), []);
  if (!teamName) return null;
  return (
    <>
      {leading?.(() => setOpen(true))}
      <BuiIconButton icon={<Share size={iconSize} aria-hidden="true" className="pointer-events-none" />} size="sm" data-panel-share data-share-bot-button label={t("botAccess.share")}
        aria-haspopup="dialog" onClick={() => setOpen(true)} className={className} />
      <OverlayPresence>{open && <ShareBotDialog bot={bot} teamName={teamName} onClose={() => setOpen(false)} onChanged={setChange} headerMenu={headerMenu} />}</OverlayPresence>
      {change && <UndoToast key={`${change.text}:${JSON.stringify(change.after)}`} text={change.text}
        onUndo={() => saveAccess(bot.id, change.before)} onDone={settled} />}
    </>
  );
}

/** "Bob can now chat · Undo", for a few seconds; Undo puts the sharing back as it was. */
export function UndoToast({ text, onUndo, onDone, actionLabel = t("common.undo") }: { text: string; onUndo: () => Promise<unknown>; onDone: () => void; actionLabel?: string }) {
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const pending = useRef(false);
  useLayoutEffect(() => () => { pending.current = false; }, []);
  const undo = async () => {
    if (pending.current) return;
    pending.current = true;
    setState("pending");
    try {
      await onUndo();
    } catch {
      setState("failed");
      return;
    }
    if (pending.current) onDone();
  };
  return (
    <BuiToast data-access-toast message={state === "failed" ? t("botAccess.undoFailed") : text}
      durationMs={TOAST_MS} onDone={onDone} busy={state === "pending"}>
      {state !== "failed" && <BuiButton variant="text" size="sm" loading={state === "pending"} onClick={undo}>
        {actionLabel}
      </BuiButton>}
    </BuiToast>
  );
}
