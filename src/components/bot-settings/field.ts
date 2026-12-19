import { createElement, type ReactNode } from "react";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return createElement(
    "label",
    { className: "block" },
    createElement("div", { className: "mb-1.5 text-[13px] font-medium text-bui-ink" }, label),
    children,
  );
}
