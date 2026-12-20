import { BuiButton } from "@/beautiful";
import { FileText, X } from "lucide-react";
import { t } from "@/lib/i18n";
import type { CalendarCallAttachment } from "@/lib/calendar-calls";
import { type RoutineContextAttachment } from "@/lib/routines";

export function AttachmentChips({
  attachments,
  onRemove,
}: {
  attachments: Array<RoutineContextAttachment | CalendarCallAttachment>;
  onRemove?: (id: string) => void;
}) {
  if (!attachments.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {attachments.map((attachment) => (
        <div key={attachment.id} className="flex max-w-[260px] items-center gap-2 rounded-bui-control border border-bui-line bg-bui-inset px-2.5 py-2 text-[12px] text-bui-ink">
          <FileText size={14} className="shrink-0 text-bui-link" />
          <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
          {onRemove && <BuiButton variant="ghost" size="sm" onClick={() => onRemove(attachment.id)} aria-label={t("routines.attachment.remove", { name: attachment.name })} icon={<X size={12} />} />}
        </div>
      ))}
    </div>
  );
}
