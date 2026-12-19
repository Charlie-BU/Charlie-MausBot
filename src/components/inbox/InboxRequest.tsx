import { X } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { BuiAlert, BuiButton, BuiCard, BuiIconButton } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { AskCard } from "../AskCard";

type Props = Omit<ComponentProps<typeof AskCard>, "onDismiss"> & { onDismiss?: () => Promise<unknown> };

export function InboxRequest({ title, icon, ariaLabel, meta, explanation, onDismiss, dismissLabel, children, footer, tour }: Props) {
  const pending = useRef(false);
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
    <BuiCard role="group" size="sm" aria-label={ariaLabel} aria-busy={dismissing || undefined} className="bui-request" data-ask-card="pending" data-tour={tour}>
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
