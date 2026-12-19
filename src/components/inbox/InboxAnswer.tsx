import { useState, type ReactNode } from "react";
import { Check, ExternalLink } from "lucide-react";
import type { InboxRow, InboxView } from "../../../shared/inbox";
import { BuiAlert, BuiButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { beginInboxResponse, replyToInboxRow, useInboxResponding } from "@/state/inbox";
import { AnswerField } from "../AnswerField";
import { pendingApprovals } from "../PendingApproval";
import { InboxApproval } from "./InboxApproval";
import { ConnectorCard } from "../ConnectorCard";
import { QuestionCard } from "../QuestionCard";
import { SecretRequestCard } from "../SecretRequestCard";
import { SignInRequestCard } from "../SignInRequestCard";
import { asMessage, singleQuestion, type InboxAnswerKind } from "./inbox-answer";
import { InboxQuestionAnswer } from "./InboxQuestionAnswer";
import { answerThread } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";

interface AnswerProps { view: InboxView; row: InboxRow; threadId: string | null; asker?: Bot }

function QuestionAnswer({ view, row, threadId, asker }: AnswerProps) {
  const { answer } = useInboxActions(view);
  const question = singleQuestion(row);
  if (!threadId) return null;
  if (!question) return <QuestionCard threadId={threadId} asker={asker} message={asMessage(row)}
    onSubmitInbox={(message, onError) => answer(row, { behavior: "answer", message }, { onError })} />;
  return <InboxQuestionAnswer row={row} question={question}
    onAnswer={(response, onError) => answer(row, response, { onError, advance: true })} />;
}

function ApprovalAnswer({ view, row, threadId, asker }: AnswerProps) {
  const approval = threadId ? pendingApprovals([asMessage(row)])[0] : undefined;
  if (!approval || !threadId) return null;
  return <InboxApproval pending={approval} row={row} view={view} threadId={threadId} asker={asker} />;
}

function ReviewAnswer({ view, row }: AnswerProps) {
  const { openInChat } = useInboxActions(view);
  return (
    <div className="bui-answer">
      <p className="bui-meta">{t("inbox.reviewInChat")}</p>
      <BuiButton onClick={() => openInChat(row)} icon={<ExternalLink size={15} aria-hidden />}>{t("inbox.action.openInChat")}</BuiButton>
    </div>
  );
}

function PasswordAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <SecretRequestCard inbox botId={botId} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function ConnectAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <ConnectorCard inbox botId={botId} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function SignInAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <SignInRequestCard inbox botId={botId} botName={asker?.name ?? row.from.name} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function DoneButton({ view, row }: AnswerProps) {
  const { run } = useInboxActions(view);
  const sending = useInboxResponding(row.id);
  if (row.tab !== "info") return null;
  return <BuiButton data-inbox-action="done" disabled={sending} onClick={() => run(row, "done")} icon={<Check size={15} aria-hidden />}>{t("common.done")}</BuiButton>;
}

function ReplyAnswer(props: AnswerProps) {
  const { view, row } = props;
  const [reply, setReply] = useState("");
  const sending = useInboxResponding(row.id);
  const [failed, setFailed] = useState(false);
  const send = async (text: string) => {
    const finish = beginInboxResponse(row.id);
    if (!finish) return;
    setFailed(false);
    try {
      await replyToInboxRow(view, row, text);
      setReply("");
    } catch {
      setFailed(true);
    } finally {
      finish();
    }
  };
  return (
    <div className="bui-answer">
      <AnswerField label={t("inbox.reply.placeholder")} value={reply} onChange={setReply} onSend={(text) => void send(text)} sending={sending} />
      {failed && <BuiAlert type="error" content={t("ask.error")} />}
      <DoneButton {...props} />
    </div>
  );
}

const ANSWERS: Record<InboxAnswerKind, (props: AnswerProps) => ReactNode> = {
  question: QuestionAnswer,
  approval: ApprovalAnswer,
  review: ReviewAnswer,
  password: PasswordAnswer,
  "sign-in": SignInAnswer,
  connect: ConnectAnswer,
  reply: ReplyAnswer,
  none: DoneButton,
};

export function InboxAnswer({ kind, view, row, asker }: { kind: InboxAnswerKind; view: InboxView; row: InboxRow; asker?: Bot }) {
  const Answer = ANSWERS[kind];
  return <div data-inbox-answer-kind={kind}><Answer key={row.card?.requestId} view={view} row={row} threadId={answerThread(view, row)} asker={asker} /></div>;
}
