import { useEffect, useRef, useState } from "react";
import { BuiButton, BuiTextArea } from "@/beautiful";
import { t } from "@/lib/i18n";
import { imeComposing, sendsMessage, useSendKey } from "@/lib/send-key";

/** Multiline inline editor for revising a sent message inside its bubble slot. */
export function InlineMessageEdit({
  initialText,
  onSave,
  onCancel,
}: {
  initialText: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initialText);
  const sendKey = useSendKey();
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 256)}px`;
  }, [text]);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const submit = () => {
    const next = text.trim();
    if (!next) return;
    onSave(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="flex w-full min-w-[min(22rem,72vw)] max-w-full flex-col gap-2 rounded-2xl bg-bui-surface p-2.5 text-bui-ink shadow-bui-card"
    >
      <BuiTextArea
        unstyled
        ref={fieldRef}
        name="text"
        dir="auto"
        rows={2}
        value={text}
        aria-label={t("chat.editMessage")}
        onChange={(value) => setText(value)}
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) {
            event.stopPropagation();
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          } else if (sendsMessage(event.nativeEvent, sendKey)) {
            event.preventDefault();
            submit();
          }
        }}
        className="max-h-64 min-h-[44px] w-full resize-none bg-transparent text-[15px] leading-[1.45] text-bui-ink outline-none placeholder:text-bui-faint"
      />
      <div className="flex items-center justify-end gap-1.5">
        <BuiButton size="sm" onClick={onCancel}>
          {t("common.cancel")}
        </BuiButton>
        <BuiButton htmlType="submit" variant="primary" size="sm" disabled={!text.trim()}>
          {t("common.save")}
        </BuiButton>
      </div>
    </form>
  );
}
