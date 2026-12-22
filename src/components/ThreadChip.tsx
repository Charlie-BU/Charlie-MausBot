import { MessagesSquare } from "lucide-react";
import { openThread, useStore, type Message } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import { t } from "@/lib/i18n";
import { activityText } from "@/lib/activity-text";
import { BotAvatar } from "./Avatar";
import { HandoffReply } from "./HandoffReply";

export function ThreadChip({ message, threadId }: { message: Message; threadId?: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const ref = message.threadRef;
  const tool = message.tool;
  if (!ref || !tool) return null;
  const bot = state.bots.find((candidate) => candidate.id === ref.botId);
  const direct = message.sentDirectly;
  const label = !direct ? activityText(tool, tool.name)
    : direct.room ? t("chat.sentDirectlyNotInRoom", { name: direct.name, room: direct.room }) : t("chat.sentDirectly", { name: direct.name });
  const title = t("chat.openThread", { title: ref.title });
  const onOpen = () => openThread(dispatch, ref, state, showThreads);
  const avatar = bot ? <BotAvatar bot={bot} state="happy" size={16} animated={false} /> : <MessagesSquare size={13} aria-hidden="true" />;
  const failed = tool.ok === false;
  return (
    <HandoffReply
      message={message}
      threadId={threadId}
      header={{ avatar, label, title, onOpen, failed, buttonProps: { "data-thread-chip": ref.threadId } }}
    />
  );
}
