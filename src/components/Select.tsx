import { Check, ChevronDown } from "lucide-react";
import { Children, isValidElement, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { BuiSelect, useBuiScope } from "@/beautiful";
import { cn } from "@/lib/cn";
import { SettingsLook } from "./SettingsPrimitives";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";

function optionText(node: ReactNode): string {
  return Children.toArray(node).map((child) =>
    isValidElement<{ children?: ReactNode }>(child) ? optionText(child.props.children) : String(child),
  ).join("");
}

export function Select({
  className,
  variant = "field",
  size = "md",
  children,
  value,
  defaultValue,
  onChange,
  id,
  disabled,
  onFocus,
  onBlur,
  title,
  "aria-label": label,
  "aria-describedby": description,
  "aria-invalid": invalid,
  triggerContent,
  "data-widget-field": widgetField,
  ...props
}: Omit<ComponentProps<"select">, "size"> & {
  variant?: "field" | "pill" | "ghost" | "bare" | "quiet";
  size?: "lg" | "md" | "sm";
  triggerContent?: ReactNode;
  "data-widget-field"?: string;
  "data-voice-picker"?: boolean;
}) {
  const settings = useContext(SettingsLook);
  if (settings) variant = "ghost";
  const field = useRef<HTMLSelectElement>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  useEffect(() => {
    const form = field.current?.form;
    if (!form || value !== undefined) return;
    const reset = () => queueMicrotask(() => {
      if (field.current) setUncontrolled(field.current.value);
    });
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [value, props.form]);
  const readOptions = (nodes: ReactNode, group?: ComponentProps<"optgroup">) => {
    let heading = group?.label;
    return Children.toArray(nodes).flatMap((child) => {
      if (!isValidElement<ComponentProps<"option">>(child) || child.type !== "option") return [];
      const { label, value, disabled, hidden, children } = child.props;
      const text = label ?? optionText(children);
      const option = { value: String(value ?? text), text, disabled: group?.disabled || disabled, hidden: group?.hidden || hidden, heading };
      if (!option.hidden) heading = undefined;
      return [option];
    });
  };
  const options = Children.toArray(children).flatMap((child) =>
    isValidElement<ComponentProps<"optgroup">>(child) && child.type === "optgroup"
      ? readOptions(child.props.children, child.props)
      : readOptions(child));
  const selected = String(value ?? uncontrolled ?? options.find((option) => !option.disabled)?.value ?? "");
  const scope = useBuiScope(cn("bui-choice", settings ? "bui-choice-settings" : className));
  const change = (next: string) => {
    const select = field.current;
    if (!select || select.value === next) return;
    select.value = next;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const visible = options.filter(option => !option.hidden);
  const triggerProps = {
    "data-voice-picker": props["data-voice-picker"],
    "data-widget-field": widgetField,
    "aria-describedby": description,
    "aria-invalid": invalid,
    onFocus: onFocus ? () => field.current?.dispatchEvent(new FocusEvent("focusin", { bubbles: true })) : undefined,
    onBlur: onBlur ? () => field.current?.dispatchEvent(new FocusEvent("focusout", { bubbles: true })) : undefined,
  };
  return (
    <div {...scope} data-settings-select={settings ? "" : undefined} data-variant={variant} data-size={size}>
      {settings && !triggerContent ? (
        <BuiSelect id={id} aria-label={label} disabled={disabled} value={selected} style={{ width: "100%" }}
          options={visible.map(option => ({ ...option, label: option.text }))}
          triggerProps={{ ...triggerProps, title }}
          onChange={change} />
      ) : (
        <SidebarPopoverMenu align="end" triggerLook="select"
          ariaLabel={label ?? options.find((option) => option.value === selected)?.text ?? ""}
          triggerLabel={label ?? null} triggerTitle={title}
          triggerProps={{ ...triggerProps, id, disabled }}
          triggerClassName={triggerContent ? "grid w-full min-w-0 place-items-center" : "bui-select-trigger"}
          items={visible.map((option, index) => ({
            key: String(index), label: option.text, heading: option.heading, checked: option.value === selected,
            disabled: option.disabled, trailing: option.value === selected ? <Check size={14} aria-hidden /> : undefined,
            onSelect: () => change(option.value),
          }))}
          renderTrigger={() => triggerContent ?? <>
            <span className="bui-select-value">{options.find((option) => option.value === selected)?.text}</span>
            <ChevronDown size={14} aria-hidden className="bui-select-caret" />
          </>}
        />
      )}
      <select {...props} ref={field} hidden aria-hidden="true" aria-label={label} tabIndex={-1}
        onFocus={onFocus} onBlur={onBlur} disabled={disabled} value={value} defaultValue={defaultValue}
        onChange={(event) => { setUncontrolled(event.currentTarget.value); onChange?.(event); }}>
        {children}
      </select>
    </div>
  );
}
