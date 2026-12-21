import { GitFork } from "lucide-react";
import type { Dispatch } from "react";
import { BuiButton } from "@/beautiful";
import { ACTION_ICON, type MessageMenuItem } from "./MessageActions";
import { t } from "@/lib/i18n";
import { useStore, type Action } from "@/state/store";

type Owner = { kind: "group"; ownerId: string; threadId: string; messageId: string };

export function forkMessageItem(owner: Owner, dispatch: Dispatch<Action>, disabled: boolean): MessageMenuItem {
  return {
    key: "fork-conversation",
    icon: <GitFork {...ACTION_ICON} />,
    label: t("chat.forkConversation"),
    disabled,
    onSelect: () => dispatch({ type: "forkMessage", ...owner }),
  };
}

export function ForkLinks(owner: Owner & { phone: boolean }) {
  const { state, dispatch } = useStore();
  const tasks = state.groups?.find((group) => group.id === owner.ownerId)?.tasks;
  const forks = tasks?.filter((task) => task.origin?.threadId === owner.threadId && task.origin.messageId === owner.messageId) ?? [];
  if (owner.phone || !forks.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" data-testid="fork-links">
      {forks.map((fork) => (
        <BuiButton key={fork.threadId} size="xs" icon={<GitFork size={12} />}
          onClick={() => dispatch({ type: "openForkPanel", kind: owner.kind, ownerId: owner.ownerId, threadId: fork.threadId })}>
          {t("chat.openFork", { title: fork.title })}
        </BuiButton>
      ))}
    </div>
  );
}
