import { cloneElement, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { useBuiScope } from "@/beautiful";

type Element = ReactElement<{ children?: ReactNode }>;

function stripBreakNewlines(node: ReactNode): ReactNode {
  if (Array.isArray(node)) {
    return node.map((child, index) => {
      const previous = node[index - 1];
      // remark's break node emits both <br> and a formatting newline; drop the newline so cells render one break.
      return typeof child === "string" && isValidElement(previous) && previous.type === "br"
        ? child.replace(/^\n/, "")
        : stripBreakNewlines(child);
    });
  }
  if (!isValidElement(node)) return node;
  const element = node as Element;
  return element.props.children === undefined
    ? element
    : cloneElement(element, { children: stripBreakNewlines(element.props.children) });
}

function cellAlignStyle(align: string | undefined, style: CSSProperties | undefined): CSSProperties | undefined {
  const value = style?.textAlign ?? align;
  return value === "left" || value === "center" || value === "right" ? { textAlign: value } : undefined;
}

/** Security: keeps react-markdown's already-sanitized table children; never renders model-authored raw HTML. */
export function MarkdownTable({ children, direction }: { children?: ReactNode; direction?: "rtl" | "ltr" }) {
  const cardScope = useBuiScope("md-table-wrap w-full max-w-full overflow-hidden rounded-bui-card bg-bui-surface text-bui-ink shadow-bui-card");
  return (
    <div className="chat-table">
      <div {...cardScope}>
        <div className="bui-scroll overflow-x-auto">
          <table dir={direction} className="md-table w-full border-collapse text-start text-[13.5px] leading-[1.55] tabular-nums">
            {children}
          </table>
        </div>
      </div>
    </div>
  );
}

export function MarkdownTableHeaderCell({ children, align, style }: { children?: ReactNode; align?: string; style?: CSSProperties }) {
  return (
    <th scope="col" style={cellAlignStyle(align, style)} className="md-table-th">
      {stripBreakNewlines(children)}
    </th>
  );
}

export function MarkdownTableCell({ children, align, style }: { children?: ReactNode; align?: string; style?: CSSProperties }) {
  return (
    <td style={cellAlignStyle(align, style)} className="md-table-td">
      {stripBreakNewlines(children)}
    </td>
  );
}
