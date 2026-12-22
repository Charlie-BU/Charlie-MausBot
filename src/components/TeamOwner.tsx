import { BuiButton, BuiContextMenu, BuiDropdown, BuiListRow, usePresence } from "@/beautiful";
// A team bot's owner on a Team Cloud: the picker that changes it (for an Admin, or its owner now), a teammate's face,
// and this person's Needs you.
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { avatarMarks } from "@/lib/avatar-marks";
import { t } from "@/lib/i18n";
import { api, useStore, openThread, type Bot } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import { askingWhom, ownerChanged, ownerOf, pictureOf, refreshNeedsYou, useTeamPeople, type TeamPeople, type TeamPerson } from "@/state/team-people";
import type { NeedsYouItem } from "../../shared/today";
import { useInboxSupport } from "@/state/inbox";

export type OwnerPickerTarget = { botId: string; current: string | null; x: number; y: number };

const hosts: Array<(target: OwnerPickerTarget) => void> = [];
/** Opens the picker of the host mounted last, from a bot's menu. */
export function requestOwnerPick(target: OwnerPickerTarget): void {
  hosts.at(-1)?.(target);
}

export function OwnerPickerHost() {
  const [target, setTarget] = useState<OwnerPickerTarget | null>(null);
  useEffect(() => {
    hosts.push(setTarget);
    return () => { hosts.splice(hosts.lastIndexOf(setTarget), 1); };
  }, []);
  const close = useCallback(() => setTarget(null), []);
  return <OwnerPicker target={target} onClose={close} />;
}

const initial = (person: TeamPerson) => person.name.trim().charAt(0).toUpperCase() || "?";
const HUES = ["bg-bui-tint", "bg-bui-red-tint", "bg-bui-green-tint", "bg-bui-purple-tint", "bg-bui-gold-tint", "bg-bui-orange-tint"];
const hueOf = (email: string) => HUES[[...email].reduce((sum, char) => sum + char.charCodeAt(0), 0) % HUES.length];

/** A teammate's picture, or their initial when they have none or it fails to load. */
export function PersonFace({ person, size = 18 }: { person: TeamPerson; size?: number }) {
  const picture = pictureOf(person, useTeamPeople());
  const [failed, setFailed] = useState<string | null>(null);
  if (picture && failed !== picture) {
    return <img {...avatarMarks("person", "picture")} src={picture} alt="" aria-hidden="true" draggable={false} data-person-picture={person.email} onError={() => setFailed(picture)}
      style={{ width: size, height: size }} className="inline-block shrink-0 rounded-full bg-bui-canvas object-cover" />;
  }
  return <span {...avatarMarks("person", "initials")} aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
    className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none text-bui-ink", hueOf(person.email))}>{initial(person)}</span>;
}

/** Changes a bot's owner. */
export function OwnerPicker({ target, onClose }: { target: OwnerPickerTarget | null; onClose: () => void }) {
  const { dispatch } = useStore();
  const team = useTeamPeople();
  const presence = usePresence(Boolean(target), 150);
  const held = useRef(target);
  if (target) held.current = target;
  else if (!presence.mounted) held.current = null;
  const shown = presence.mounted ? (target ?? held.current) : null;
  const [busy, setBusy] = useState(false);
  if (!shown || !team) return null;
  const pick = async (person: TeamPerson) => {
    setBusy(true);
    try {
      const answer = await api<{ bot?: Bot }>(`/api/bots/${shown.botId}/reports-to`, { method: "PUT", body: JSON.stringify({ email: person.email }) });
      if (answer?.bot) dispatch({ type: "botPatched", bot: answer.bot });
      ownerChanged();
      onClose();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <BuiContextMenu
      anchor={target ? { x: target.x, y: target.y } : null}
      onClose={onClose}
      ariaLabel={t("lookedAfter.owner")}
      width={248}
      className="max-h-[340px]"
      initialFocus="checked"
      closeOnScroll={false}
      dataAttributes={{ "data-owner-picker": "" }}
    >
      <div className="bui-menu-heading">{t("lookedAfter.owner")}</div>
      {team.people.map((person) => (
        <BuiButton data-glide-row="" variant="ghost" key={person.email} role="menuitemradio" aria-checked={person.email === shown.current} disabled={busy}
          onClick={() => void pick(person)}
          className="bui-menu-item gap-2.5">
          <PersonFace person={person} size={20} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{person.you ? t("owner.you", { name: person.name }) : person.name}</span>
            <span className="bui-action-detail block truncate">{person.email}</span>
          </span>
          {person.email === shown.current && <Check size={14} className="shrink-0 text-bui-ink" />}
        </BuiButton>
      ))}
      <div className="px-2 pb-1 pt-1 text-[11.5px] leading-4 text-bui-muted">{t("lookedAfter.pickHint")}</div>
    </BuiContextMenu>
  );
}

/** The bot menu's line: "Owner: Bob…". */
export function ownerMenuLabel(bot: Bot, team: TeamPeople): string {
  const owner = ownerOf(bot, team);
  return owner ? t("lookedAfter.menu", { name: owner.name }) : t("lookedAfter.menuNone");
}

export function pickOwnerOf(bot: Bot, team: TeamPeople, at: { x: number; y: number }): void {
  requestOwnerPick({ botId: bot.id, current: ownerOf(bot, team)?.email ?? null, x: at.x, y: at.y });
}

/** A tag or passed message is done once its person opens it, even in a shared chat someone else already read. */
function readConversation(groups: ReadonlyArray<{ id: string; threadId: string; tasks?: ReadonlyArray<{ threadId: string }> }>, botId: string, threadId: string) {
  const group = groups.find((one) => one.threadId === threadId || one.tasks?.some((task) => task.threadId === threadId));
  void (group ? api(`/api/groups/${group.id}/read`, { method: "POST", body: JSON.stringify({ threadId }) }) : api(`/api/bots/${botId}/read`, { method: "POST", body: JSON.stringify({ threadId }) }))
    .then(() => refreshNeedsYou()).catch(() => {});
}

/** A Needs you line's title, after the face of the teammate it is from. */
export function NeedsYouTitle({ item, title }: { item: NeedsYouItem; title: string }) {
  const from = item.kind === "message" && item.fromEmail ? { email: item.fromEmail, name: item.from, role: "member" } : null;
  if (!from) return <span className="w-full truncate text-[13px] text-bui-ink">{title}</span>;
  return <span className="flex w-full min-w-0 items-center gap-1.5 text-[13px] text-bui-ink"><PersonFace person={from} size={16} /><span className="min-w-0 truncate">{title}</span></span>;
}

export function needsYouLineDetails(item: NeedsYouItem, bots: readonly Bot[]) {
  const botName = (botId: string) => bots.find((bot) => bot.id === botId)?.name ?? t("needsYou.aBot");
  const botId = "botId" in item ? item.botId : item.botIds[0]!;
  const title = item.kind === "message" ? t("needsYou.message", { name: item.from })
    : item.kind === "question" ? t("needsYou.asking", { bot: botName(botId) }) : t("needsYou.fix", { bot: botName(botId) });
  const text = "text" in item ? item.text : "";
  return { botId, title, text };
}

/** One thing that needs this person, opening its conversation. */
export function NeedsYouLine({ item, onOpened, inbox }: { item: NeedsYouItem; onOpened?: () => void; inbox?: boolean }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const { botId, title, text } = needsYouLineDetails(item, state.bots);
  const open = () => {
    onOpened?.();
    if (!item.threadId) return;
    openThread(dispatch, { botId, threadId: item.threadId }, state, showThreads);
    if (item.kind === "message") readConversation(state.groups, botId, item.threadId);
  };
  if (inbox) return <BuiListRow title={title} description={text} onClick={open} />;
  return <BuiButton data-glide-row="" variant="ghost" role="menuitem" onClick={open}
    className="bui-menu-item flex w-full flex-col items-start rounded-bui-chip px-2 py-1.5 text-left">
    <NeedsYouTitle item={item} title={title} />
    {text && <span className="w-full truncate text-[12px] text-bui-muted">{text}</span>}
  </BuiButton>;
}

/** For a server older than this page, where the person has no inbox: what the bots ask of them, newest first. */
export function NeedsYouButton({ compact = false }: { compact?: boolean }) {
  const team = useTeamPeople();
  const support = useInboxSupport();
  const [open, setOpen] = useState(false);
  const items = team?.needsYou ?? [];
  if (support !== "no" || !team || items.length === 0) return null;
  const label = t("needsYou.count", { count: items.length });
  return (
    <div data-needs-you className={cn("relative", compact ? "px-1" : "px-2 pb-1")}>
      <BuiDropdown open={open} onOpenChange={setOpen} menuLabel={t("needsYou.title")} menuWidth={264}
        align="left" block menu={<div role="none" className="bui-scroll max-h-[340px] overflow-y-auto">
          {items.map(item => <NeedsYouLine key={`${item.kind}:${item.id}`} item={item} onOpened={() => setOpen(false)} />)}
        </div>}>
      <BuiButton data-glide-row="" variant="ghost" aria-expanded={open} aria-haspopup="menu" aria-label={label} data-bui-hint={label} onClick={() => setOpen((value) => !value)}
        className="bui-menu-item flex w-full items-center gap-2 rounded-bui-control px-2 py-1.5 text-left text-[13px] font-medium text-bui-warning">
        <Bell size={15} aria-hidden="true" className="shrink-0 text-current" />
        {!compact && <span className="min-w-0 flex-1 truncate">{t("needsYou.title")}</span>}
        <span className="rounded-full bg-bui-orange-tint px-1.5 text-[11px] font-semibold tabular-nums text-bui-warning">{items.length}</span>
      </BuiButton>
      </BuiDropdown>
    </div>
  );
}

/** Above an open question or approval in a shared team chat: whose answer it waits for. */
export function AskingLine({ botId, threadId }: { botId: string; threadId: string }) {
  const team = useTeamPeople();
  const { state } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  if (!team || !bot) return null;
  const person = askingWhom(bot, bot.tasks?.find((task) => task.threadId === threadId), team);
  if (!person) return null;
  return <div data-asking={person.email} className="mb-1.5 flex items-center gap-1.5 text-[12px] text-bui-muted">
    <PersonFace person={person} size={14} />{person.you ? t("owner.askingYou") : t("owner.asking", { name: person.name })}
  </div>;
}
