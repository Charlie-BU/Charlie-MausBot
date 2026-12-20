import { ShieldCheck } from "lucide-react";
import { BuiAlert, BuiButton, BuiCard, BuiDisclosure } from "@/beautiful";
import { botButton } from "@/lib/bot-button";
import { t } from "@/lib/i18n";
import { useInboxResponding } from "@/state/inbox";
import type { Bot } from "@/state/store";
import { DESKTOP_DOWNLOAD_URL } from "../../../shared/computer-ask";
import type { InboxRow, InboxView } from "../../../shared/inbox";
import { approvalPresentation, useApprovalDecision, type Pending } from "../PendingApproval";
import { SkillRequestPreview } from "../SkillRequestPreview";
import { useInboxActions } from "./use-inbox-actions";

export function InboxApproval({ row, view, pending, threadId, asker }: {
  row: InboxRow;
  view: InboxView;
  pending: Pending;
  threadId: string;
  asker?: Bot;
}) {
  const { decide: send } = useInboxActions(view);
  const sending = useInboxResponding(row.id);
  const { decide, always, allowLabel, denyLabel, blocked, titled, turnOn } =
    useApprovalDecision(pending, threadId, asker, (action) => send(row, action));
  const { line, summary, note, inline, heldNote, outbound, skill, ariaLabel, hidden } = approvalPresentation(pending, asker?.name ?? row.from.name);
  const detail = (text: string) => (
    <pre dir="auto" tabIndex={0} aria-label={t("approval.aria.reviewDetails")} className="bui-scroll">{text}</pre>
  );
  return (
    <BuiCard size="sm" className="bui-approval" role="region" aria-label={ariaLabel} data-ask-card="approval"
      aria-busy={sending || undefined}>
      <div className="bui-approval-intro" aria-live="polite">
        <ShieldCheck size={16} aria-hidden /><span dir="auto">{line}</span>
      </div>
      {summary && <p dir="auto">{summary}</p>}
      {inline && detail(inline)}
      {note && <p dir="auto" className="bui-meta" data-computer-ask-reason>{note}</p>}
      {heldNote && <BuiAlert type="warning" title={outbound ? t("approval.compact.maySend") : undefined} content={heldNote} />}
      {(hidden || skill) && (
        <BuiDisclosure summary={t("approval.applied.details")}>
          {hidden && detail(hidden)}
          {skill && <SkillRequestPreview request={skill} />}
        </BuiDisclosure>
      )}
      {turnOn?.getApp && <a className="bui-link" href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">{turnOn.getApp}</a>}
      <div className="bui-approval-actions">
        <BuiButton size="sm" data-inbox-action="deny" autoFocus={titled} disabled={sending} onClick={() => decide("deny")}>
          {turnOn ? t("computerAsk.action.notNow") : denyLabel}
        </BuiButton>
        {(!turnOn || turnOn.turnOn) && (
          <BuiButton size="sm" variant="primary" {...botButton(asker?.color, "", "")}
            data-inbox-action="allow" disabled={sending || blocked} onClick={() => decide("allow")}>
            {turnOn?.turnOn ?? allowLabel}
          </BuiButton>
        )}
      </div>
      {!turnOn && always && (
        <BuiButton size="sm" variant="ghost" aria-label={always.name} title={always.hint} disabled={sending} onClick={always.run}>
          {always.label}
        </BuiButton>
      )}
    </BuiCard>
  );
}
