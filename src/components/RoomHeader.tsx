import type { RefObject } from "react";
import { MoreHorizontal, Pause, Plus, Search } from "lucide-react";
import { BuiButton } from "@/beautiful";

import { cn } from "@/lib/cn";
import { roomContextWarnings } from "@/lib/context-warning";
import { effectiveDefaultResponder, jevRoomRoutingOn } from "@/lib/group-routing";
import { t } from "@/lib/i18n";
import { normalizeState } from "@/lib/mascot";
import { effectivePlace, placeLabelKey } from "@/lib/place";
import { chosenResponder, responderChoice, responderTitle } from "@/lib/room-responder";
import { busyPlaceOf, roomSpeakerIds } from "@/lib/room-threads";
import { formatTokens } from "@/lib/usage";
import { useStore, type Bot, type Group } from "@/state/store";
import type { RoomQueueEntry } from "../../shared/wire";
import { BotAvatar } from "./Avatar";
import { RoomContextBadge } from "./ContextWarning";
import { ConversationTurnLimit } from "./ConversationTurnLimit";
import { useCaptionChrome } from "./DesktopCapabilities";
import { ExportTranscriptMenu } from "./ExportTranscriptMenu";
import { RoomHeaderCallButton } from "./GroupCallView";
import { GroupUsageChip } from "./GroupUsageChip";
import { PinnedMessagesMenu, pinnedPreview } from "./PinnedMessagesMenu";
import { PlaceIcon } from "./PlaceIcon";
import { roomMemberQueueTitle } from "./RoomQueueList";
import { RoomWorkingFolderChip } from "./RoomWorkingFolder";
import { Select } from "./Select";
import { GroupTaskPicker } from "./TaskPicker";
import { ThreadPresenceFaces } from "./TeamPresence";

export function DefaultResponderSelect({ group, members }: { group: Group; members: Bot[] }) {
  const { state, dispatch } = useStore();
  const jevOn = jevRoomRoutingOn(state.config);
  const responder = effectiveDefaultResponder(group, members);

  const change = (nextValue: string) => {
    dispatch({ type: "patchGroup", groupId: group.id, patch: { defaultResponder: chosenResponder(nextValue, responder) } });
  };

  return (
    <Select
      variant="pill"
      size="sm"
      className="shrink-0 max-w-[190px]"
      title={responderTitle(group, members, jevOn)}
      aria-label={t("room.responder.aria")}
      value={responderChoice(responder)}
      onChange={(event) => change(event.target.value)}
    >
      <optgroup label={t("room.responder.groupLead")}>
        {members.map((member) => (
          <option key={member.id} value={`member:${member.id}`}>
            {t("room.responder.leadOption", { name: member.name })}
          </option>
        ))}
      </optgroup>
      <optgroup label={t("room.responder.groupBehavior")}>
        <option value="auto">{jevOn ? t("room.responder.autoOption") : t("room.responder.autoOptionOff")}</option>
        <option value="everyone">{t("room.responder.everyoneOption")}</option>
        <option value="mentions">{t("room.responder.mentionsOption")}</option>
      </optgroup>
    </Select>
  );
}

function memberMauses(group: Group, members: Bot[], placeOf: (entry: RoomQueueEntry) => string | undefined) {
  const contextWarnings = roomContextWarnings(group, members);
  const speakersElsewhere = new Set(roomSpeakerIds(group).filter((id) => id !== group.busyBotId));
  return members.map((b) => {
    const busy = group.busyBotId === b.id;
    const queueTitle = busy ? undefined : roomMemberQueueTitle(group, members, b, placeOf);
    const contextWarning = contextWarnings.find((warning) => warning.bot.id === b.id);
    const busyElsewhere = !busy && speakersElsewhere.has(b.id);
    const held = !group.dm && Boolean(group.holds?.[b.id]);
    const task = b.tasks?.find((candidate) => candidate.threadId === group.threadId);
    const effective = busy ? effectivePlace(b, task) : "off";
    const showPlace = busy && effective !== "off" && effective !== "auto";
    return (
      <span
        key={b.id}
        data-held={held || undefined}
        title={
          held
            ? t("room.holds.avatarHeld", { name: b.name })
            : queueTitle ?? (busyElsewhere
              ? t("room.memberWorkingElsewhere", { name: b.name })
              : `${b.name}${busy ? ` — ${t("room.member.working")}` : ""}${contextWarning ? ` — ${t("contextWarning.short", { tokens: formatTokens(contextWarning.tokens) })}` : ""}`)
        }
        className={cn(
          "relative inline-flex rounded-full",
          busy && "ring-2 ring-bui-brand/50 ring-offset-1 ring-offset-bui-page",
          busyElsewhere && "ring-1 ring-bui-line ring-offset-1 ring-offset-bui-page",
          queueTitle && !busyElsewhere && "ring-1 ring-bui-brand/30 ring-offset-1 ring-offset-bui-page",
        )}
      >
        <span className={cn("inline-flex", held && "opacity-50 grayscale")}>
          <BotAvatar bot={b} state={normalizeState(b.mascotExpression) ?? "happy"} size={24} animated={false} />
        </span>
        {held && !busy && (
          <span
            className="absolute -end-1 -top-1 flex size-3.5 items-center justify-center rounded-full border border-bui-page bg-bui-surface text-bui-muted"
            role="img"
            aria-label={t("room.holds.avatarHeld", { name: b.name })}
          >
            <Pause size={8} strokeWidth={3} aria-hidden="true" />
          </span>
        )}
        {contextWarning && <RoomContextBadge tokens={formatTokens(contextWarning.tokens)} />}
        {busy && (
          showPlace ? (
            <span
              className="absolute -end-1 -top-1 flex size-3.5 items-center justify-center rounded-full border border-bui-page bg-bui-ink text-bui-contrast"
              role="img"
              aria-label={t("place.chipAria", { place: t(placeLabelKey(effective)) })}
            >
              <PlaceIcon place={effective} size={9} strokeWidth={2.5} aria-hidden="true" />
            </span>
          ) : (
            <span className="absolute -end-0.5 -top-0.5 size-2 rounded-full border border-bui-page bg-bui-brand" />
          )
        )}
      </span>
    );
  });
}

export function RoomHeader({
  group,
  members,
  setupPending,
  remoteClient,
  findOpen,
  onToggleFind,
  onToggleFolder,
  onOpenMembers,
  membersTriggerRef,
}: {
  group: Group;
  members: Bot[];
  setupPending: boolean;
  remoteClient: boolean;
  findOpen: boolean;
  onToggleFind: () => void;
  onToggleFolder: () => void;
  onOpenMembers: () => void;
  membersTriggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { dragProps: headerDragProps, noDragStyle: headerNoDragStyle } = useCaptionChrome();
  const { state, dispatch } = useStore();
  const faces = memberMauses(group, members, busyPlaceOf(state.groups, state.bots));
  const pinned = (
    <PinnedMessagesMenu
      pins={pinnedPreview(group.messages, group.pinnedMessageId, t("room.aBot"), false)}
      triggerClassName="transition-colors interaction:bg-bui-hover"
      onJump={(messageId) => dispatch({ type: "focusMessage", threadId: group.threadId, messageId })}
      onUnpin={remoteClient ? undefined : () => dispatch({ type: "patchGroup", groupId: group.id, patch: { pinnedMessageId: "" } })}
    />
  );
  const membersLabel = members.length === 1
    ? t("room.members.ariaOne")
    : t("room.members.ariaMany", { count: members.length });
  return (
      <div
        {...headerDragProps}
        className={cn(
          "@container/roomhead min-h-[52px] px-5 py-2.5",
          "ps-14 md:ps-5",
        )}
      >
        <div data-roomhead-row className="flex items-center justify-between gap-2">
        <div data-roomhead-identity className="flex min-w-0 flex-1 items-center gap-2" style={headerNoDragStyle}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[15px] font-semibold text-bui-ink">{group.name}</span>
              {!setupPending && !group.dm && <GroupTaskPicker group={group} />}
            </div>
            {group.description && <p className="truncate text-[12px] leading-4 text-bui-muted">{group.description}</p>}
          </div>
        </div>
        <div
          data-roomhead-controls
          style={headerNoDragStyle}
          className="flex shrink-0 items-center gap-1.5"
        >
          <span className="hidden sm:inline-flex items-center gap-1.5">
            <ThreadPresenceFaces threadId={group.threadId} />
            {pinned}
          </span>
          <BuiButton
            variant="ghost"
            onClick={onToggleFind}
            aria-label={t("chat.find")}
            aria-pressed={findOpen}
            className={cn(
              "touch-hit flex size-8 items-center justify-center rounded-full p-0 transition-colors interaction:bg-bui-hover",
              findOpen ? "text-bui-brand" : "text-bui-muted hover:text-bui-ink",
            )}
            title={t("chat.findShortcut")}
          >
            <Search size={18} />
          </BuiButton>
          <span className="hidden md:inline-flex items-center gap-1.5">
            <ExportTranscriptMenu
              title={group.name}
              messages={group.messages}
              isGroup
            />
            {!setupPending && <ConversationTurnLimit group={group} />}
            <GroupUsageChip usage={group.usage} />
            {!remoteClient && !setupPending && !group.dm && <RoomWorkingFolderChip group={group} onToggle={onToggleFolder} />}
            {!remoteClient && !setupPending && !group.dm && <DefaultResponderSelect group={group} members={members} />}
          </span>
          <RoomHeaderCallButton group={group} members={members} />
          {!remoteClient && !setupPending && !group.dm && (
            <BuiButton
              variant="ghost"
              onClick={onToggleFolder}
              aria-label={t("chat.more")}
              title={t("chat.more")}
              className="touch-hit flex size-8 items-center justify-center rounded-full p-0 text-bui-muted interaction:bg-bui-hover hover:text-bui-ink md:hidden"
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </BuiButton>
          )}
          {group.dm || remoteClient ? (
            faces
          ) : (
            <BuiButton
              ref={membersTriggerRef}
              variant="ghost"
              onClick={onOpenMembers}
              title={t("room.members.manage")}
              aria-label={membersLabel}
              className="touch-hit flex h-auto items-center gap-1.5 rounded-full py-0.5 ps-1 pe-1.5 interaction:bg-bui-hover"
            >
              {faces}
              <span className="flex size-[18px] items-center justify-center rounded-full border border-dashed border-bui-strong text-bui-muted">
                <Plus size={11} />
              </span>
            </BuiButton>
          )}
        </div>
        </div>
      </div>
  );
}
