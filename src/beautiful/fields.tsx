import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Eye, EyeOff, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BuiButton, BuiInput, type BuiButtonProps } from "./controls";

export function BuiIconButton({ label, title = label, ...props }: Omit<BuiButtonProps, "children" | "aria-label"> & {
  label: string;
  icon: ReactNode;
}) {
  return <BuiButton variant="ghost" data-bui-hint={title} aria-label={label} {...props} />;
}

type InputProps = ComponentProps<typeof BuiInput>;

export function BuiSearch({ label, placeholder = label, ...props }: Omit<InputProps, "type" | "aria-label" | "prefix"> & { label: string }) {
  return <BuiInput type="search" dir="auto" allowClear clearLabel={t("settings.search.clear")} prefix={<Search size={15} aria-hidden />}
    aria-label={label} placeholder={placeholder} {...props} />;
}

export function BuiSecretInput(props: Omit<InputProps, "type" | "suffix">) {
  const [shown, setShown] = useState(false);
  return <BuiInput {...props} autoComplete="new-password" spellCheck={false} type={shown ? "text" : "password"}
    suffix={<BuiIconButton size="xs" disabled={props.disabled} label={t(shown ? "keys.row.hide" : "keys.row.show")}
      icon={shown ? <EyeOff size={14} /> : <Eye size={14} />} onClick={() => setShown(!shown)} />} />;
}

export function BuiField({ label, hint, error, children }: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: (attributes: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="bui-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note ? `${id}-note` : undefined })}
      {note && <div id={`${id}-note`} className="bui-field-note" role={error ? "alert" : undefined}>{note}</div>}
    </div>
  );
}

export function BuiProgress({ label, value, max = 100, className, ...props }: Omit<ComponentProps<"progress">, "value" | "max" | "aria-label"> & {
  label: string;
  value?: number;
  max?: number;
}) {
  return <progress {...props} className={cn("bui-progress", className)} aria-label={label} max={max} value={value} />;
}

export function BuiSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="bui-skeleton">
      {Array.from({ length: rows }, (_, i) => <span aria-hidden key={i} />)}
    </div>
  );
}
