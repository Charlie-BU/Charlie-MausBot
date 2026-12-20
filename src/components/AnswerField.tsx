import { ArrowUp } from "lucide-react";
import { BuiIconButton, BuiTextArea } from "@/beautiful";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";

export function AnswerField({ label, placeholder, value, onChange, onSend, sending, maxLength, canSend = !!value.trim(), inbox }: {
  label?: string;
  placeholder?: string;
  value: string;
  onChange(value: string): void;
  onSend(text: string): void;
  sending?: boolean;
  maxLength?: number;
  canSend?: boolean;
  inbox?: boolean;
}) {
  const ready = canSend && !sending;
  const submit = () => { if (ready) onSend(value.trim()); };
  return (
    <form className="bui-answer-field" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      {label && (
        <BuiTextArea aria-label={label} placeholder={placeholder ?? label} rows={1} maxLength={maxLength}
          value={value} disabled={sending} onChange={onChange}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || imeComposing(event.nativeEvent)) return;
            event.preventDefault();
            submit();
          }} />
      )}
      <BuiIconButton htmlType="submit" variant="primary" icon={<ArrowUp size={16} aria-hidden strokeWidth={2.4} />}
        label={t("chat.send")} data-inbox-send={inbox || undefined} disabled={!ready} loading={sending} />
    </form>
  );
}
