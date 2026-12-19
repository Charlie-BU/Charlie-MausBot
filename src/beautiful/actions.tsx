import type { ComponentProps } from "react";

type ActionProps = ComponentProps<"button"> & {
  kind: "row" | "option" | "tile" | "tab" | "chip" | "icon" | "link" | "inline" | "custom";
};

export function BuiAction({ kind, className = "", type = "button", ...props }: ActionProps) {
  return <button type={type} className={`bui-press bui-press-${kind} ${className}`.trim()} {...props} />;
}

export function BuiTextField({ className = "", type = "text", autoComplete, ...props }: ComponentProps<"input">) {
  return <input type={type} className={`bui-native-field ${className}`.trim()}
    autoComplete={autoComplete ?? (type === "password" ? "new-password" : undefined)} {...props} />;
}

export function BuiEditor({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`bui-native-field bui-editor ${className}`.trim()} {...props} />;
}
