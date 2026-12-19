import { X } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { BuiAlert, BuiButton, BuiCard, BuiIconButton, useBuiScope } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { AskCard } from "../AskCard";

type Props = Omit<ComponentProps<typeof AskCard>, "onDismiss"> & { onDismiss?: () => Promise<unknown>; chat?: boolean };

export function InboxRequest({ title, icon, ariaLabel, meta, explanation, onDismiss, dismissLabel, children, footer, tour, chat, stays }: Props) {
  const pending = useRef(false);
  const scope = useBuiScope("bui-chat-request");
  const [dismissing, setDismissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const dismiss = async () => {
    if (pending.current || !onDismiss) return;
    pending.current = true;
    setDismissing(true);
    setFailed(false);
    try { await onDismiss(); }
    catch { setFailed(true); }
    finally { pending.current = false; setDismissing(false); }
  };
  return (
    <BuiCard role="group" size="sm" aria-label={ariaLabel} aria-busy={dismissing || undefined} data-theme={chat ? scope["data-theme"] : undefined} className={`bui-request${chat ? ` ${scope.className}` : ""}${chat && stays ? " sticky top-[60px] bottom-[72px] z-10" : ""}`}
      data-look={chat ? "ask-card" : undefined}
      onKeyDown={chat ? (event) => {
        if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || !onDismiss) return;
        event.preventDefault();
        event.stopPropagation();
        void dismiss();
      } : undefined}
      data-ask-card="pending" data-tour={tour}>
      <div className="bui-request-head">
        {icon && <span aria-hidden>{icon}</span>}
        <strong dir="auto">{title}</strong>
        {meta && <span className="bui-meta">{meta}</span>}
        {onDismiss && dismissLabel && <BuiIconButton size="xs" label={dismissLabel} icon={<X size={15} aria-hidden />} loading={dismissing} onClick={() => void dismiss()} />}
      </div>
      {explanation && <p className="bui-meta" dir="auto">{explanation}</p>}
      {failed && <BuiAlert type="error" content={t("ask.error")} />}
      <div className="contents" inert={dismissing || undefined}>
        {children}
        {footer && <div className="bui-request-actions">{footer}</div>}
      </div>
    </BuiCard>
  );
}

export function InboxAction({ type, className: _className, style: _style, ...rest }: ComponentProps<"button">) {
  return <BuiButton size="sm" htmlType={type} {...rest} />;
}

export function InboxPrimary({ type, className: _className, style: _style, ...rest }: ComponentProps<"button">) {
  return <BuiButton size="sm" variant="primary" htmlType={type} {...rest} />;
}
