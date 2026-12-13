import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { imeComposing, sendsMessage, useSendKey } from "@/lib/send-key";
import { cn } from "@/lib/cn";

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
      className="flex w-full min-w-[min(22rem,72vw)] max-w-full flex-col gap-2 rounded-2xl border border-hairline/70 bg-panel p-2.5 text-ink shadow-sm"
    >
      <textarea
        ref={fieldRef}
        name="text"
        dir="auto"
        rows={2}
        value={text}
        aria-label={t("chat.editMessage")}
        onChange={(event) => setText(event.target.value)}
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
        className="max-h-64 min-h-[44px] w-full resize-none bg-transparent text-[15px] leading-[1.45] text-ink outline-none placeholder:text-ink-tertiary"
      />
      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="ui-button ui-button-sm border border-hairline/50 text-ink-secondary interaction:bg-raised/50 hover:text-ink"
        >
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          disabled={!text.trim()}
          className={cn("ui-button ui-button-sm ui-button-primary")}
        >
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}
