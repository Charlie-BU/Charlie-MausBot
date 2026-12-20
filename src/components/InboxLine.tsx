// On a Team Cloud: a line in the person's inbox says who it is from and where it came from, with the way back there, and
// what their assistant answered for them. An answer that came back from someone's inbox says who answered.
import { BuiButton, useBuiScope } from "@/beautiful";
import { useStore, openThread, type Message } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { isQuestionCard } from "@/lib/question-card";
import { t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import type { TeamPerson } from "@/state/team-people";
import { BotAvatar } from "./Avatar";
import { PersonFace } from "./TeamOwner";

const face = (person: { name: string; email: string }): TeamPerson => ({ email: person.email, name: person.name, role: "member" });

/** The face of who a line is from: a teammate's picture, or the bot's avatar. */
export function InboxSender({ from, size = 16 }: { from: NonNullable<Message["inbox"]>["from"]; size?: number }) {
  const bot = useStoreSelector(state => from.botId ? state.bots.find(one => one.id === from.botId) : undefined);
  if (from.email) return <PersonFace person={face({ name: from.name, email: from.email })} size={size} />;
  return <BotAvatar bot={bot ?? { name: from.name, color: "blue" }} state="happy" size={size} motion="none" motionKey={0} animated={false} />;
}

/** Where an inbox line came from, as a link that opens it there; none for a line from a conversation the person can't read. */
export function useInboxOrigin(message: Pick<Message, "inbox">): { label: string; hint: string; open(): void } | undefined {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const origin = message.inbox?.origin;
  if (!origin) return undefined;
  return {
    label: t("inbox.in", { title: origin.title }),
    hint: t("inbox.openOrigin", { title: origin.title }),
    open: () => openThread(dispatch, { botId: origin.botId, threadId: origin.threadId }, state, showThreads),
  };
}

/** A question's copy, and an approval's while it waits above the composer, say where they were asked in their own
 * header. */
function headedByItsCard({ inbox, card }: Message): boolean {
  if (inbox?.kind !== "ask") return false;
  return isQuestionCard(card) || Boolean(card?.requestId && card.tool && !card.answered && !card.dismissed && !card.expired);
}

/** Above an inbox line: from whom, through which bot, and the conversation it came from. */
export function InboxCaption({ message }: { message: Message }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const scope = useBuiScope("bui-origin");
  const item = message.inbox;
  if (!item || headedByItsCard(message)) return null;
  const who = item.assistant ? t("inbox.assistantOf", { name: item.from.name }) : t("inbox.from", { name: item.from.name });
  const origin = item.origin;
  return (
    <div data-inbox-line={item.kind} {...scope}>
      <InboxSender from={item.from} />
      <span className="truncate">{who}</span>
      {item.via && <span className="truncate">· {t("inbox.via", { name: item.via.name })}</span>}
      {origin && (
        <BuiButton variant="link" onClick={() => openThread(dispatch, { botId: origin.botId, threadId: origin.threadId }, state, showThreads)}
          aria-label={t("inbox.openOrigin", { title: origin.title })} data-bui-hint={t("inbox.openOrigin", { title: origin.title })}
          className="bui-link truncate">
          · {t("inbox.in", { title: origin.title })}
        </BuiButton>
      )}
    </div>
  );
}

/** Under an inbox line: what the person's assistant answered for them, which a reply corrects. */
export function InboxAnswers({ message }: { message: Message }) {
  const answers = message.inbox?.answers?.filter((answer) => answer.by === "assistant") ?? [];
  const scope = useBuiScope("bui-answer-note");
  if (!answers.length) return null;
  return (
    <div data-inbox-answer {...scope}>
      <span className="bui-meta" title={t("inbox.assistantHint")}>{t("inbox.assistantAnswered")}</span>
      {answers.map((answer) => <p key={answer.at} dir="auto">{answer.text}</p>)}
      <span className="bui-meta">{t("inbox.assistantHint")}</span>
    </div>
  );
}

/** Above an answer that came back from someone's inbox: who answered, or that their assistant did. */
export function RelayLabel({ message }: { message: Message }) {
  const scope = useBuiScope("bui-origin");
  const relay = message.relay;
  if (!relay || relay.kind === "told") return null;
  return (
    <div {...scope} data-relay={relay.kind}>
      <PersonFace person={face(relay)} size={16} />
      <span className="bui-meta">{t(relay.kind === "assistant" ? "relay.assistant" : "relay.reply", { name: relay.name })}</span>
    </div>
  );
}
