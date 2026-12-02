import type { ModelSelection } from "../../shared/wire.ts";
import { modelMenu, type MenuEngine, type ModelMenu } from "../routes/internal-models.ts";
import type { BotRecord, Store } from "../store.ts";
import type { ModelUnavailableReason } from "../thread-model.ts";

type Placed = { botId: string; threadId: string; groupId?: string };
type Node = Omit<Placed, "threadId"> & { parentId?: string };

export function createOwnThreads(deps: {
  store: Pick<Store, "bot" | "taskByThread">;
  registry: { instances(): readonly MenuEngine[] };
  node(id: string): Node | undefined;
  /** propose_model's check: offered, not turned off by the organization, the bot's permissions carry over. */
  proposalRefusal(selection: ModelSelection, bot: BotRecord): string | null;
  unavailable(selection: ModelSelection): ModelUnavailableReason | null;
  modelName(selection: ModelSelection): string;
}) {
  const { store } = deps;
  const own = (requester: Omit<Placed, "threadId">, child: Omit<Placed, "threadId">) =>
    requester.botId === child.botId && !requester.groupId && !child.groupId;
  const cannotRun = (selection: ModelSelection): string | null => {
    const givesWay = deps.unavailable(selection);
    return givesWay && `${deps.modelName(selection)} can't run now: ${givesWay === "signed-out" ? "it is signed out" : "its engine is unavailable"}.`;
  };
  const refusal = (selection: ModelSelection, bot: BotRecord): string | null => deps.proposalRefusal(selection, bot) ?? cannotRun(selection);
  return {
    own,
    cannotRun,
    /** `thread` is a report-back thread `botId` opened from `fromThreadId`: its opener may steer it or send it follow-ups. */
    steersOwn(thread: string, botId: string, fromThreadId: string): boolean {
      const openedBy = thread === "new" || thread === "standing" ? undefined : store.taskByThread(botId, thread)?.openedBy;
      return openedBy?.botId === botId && openedBy.threadId === fromThreadId && openedBy.kind === undefined && !openedBy.roomLane;
    },
    /** `answers` names a question one of `botId`'s own threads waits on: with steersOwn, the only messages a bot may address to itself. */
    answersOwn(answers: string | undefined, botId: string): boolean {
      const asked = answers === undefined ? undefined : deps.node(answers);
      const requester = asked?.parentId === undefined ? undefined : deps.node(asked.parentId);
      return Boolean(asked && requester && requester.botId === botId && own(requester, asked));
    },
    name(requester: Omit<Placed, "threadId">, child: Placed): string | undefined {
      return own(requester, child) ? `#${store.taskByThread(child.botId, child.threadId)?.title ?? "Thread"}` : undefined;
    },
    label(child: Placed): string {
      const task = store.taskByThread(child.botId, child.threadId);
      return ` (your thread #${task?.title ?? "Thread"})`;
    },
    menu(botId: string, search: string | undefined): ModelMenu | null {
      const bot = store.bot(botId);
      if (!bot) return null;
      return modelMenu({ engines: deps.registry.instances(), current: bot.modelSelection, pinned: [], refusal: (selection) => refusal(selection, bot),
        down: (engine) => deps.unavailable({ instanceId: engine.instanceId, model: engine.models.default }) === "unavailable", search });
    },
  };
}
