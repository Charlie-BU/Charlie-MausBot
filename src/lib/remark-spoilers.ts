type MarkdownNode = {
  type?: string;
  value?: string;
  data?: { hName?: string; hProperties?: Record<string, string> };
  children?: MarkdownNode[];
};

const SKIP_CHILDREN = new Set(["link", "linkReference", "code", "inlineCode", "html"]);

/** Converts `||secret||` syntax outside links and code spans into revealable spoiler elements. */
export function remarkSpoilers() {
  return (tree: MarkdownNode) => {
    const visit = (node: MarkdownNode) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child): MarkdownNode[] => {
        if (child.type !== "text") {
          if (!SKIP_CHILDREN.has(child.type ?? "")) visit(child);
          return [child];
        }
        const value = child.value ?? "";
        if (!value.includes("||")) return [child];
        const parts = value.split(/\|\|([^|\r\n]+?)\|\|/g);
        if (parts.length === 1) return [child];
        return parts.flatMap((part, index): MarkdownNode[] => {
          if (!part) return [];
          const textNode: MarkdownNode = { type: "text", value: part };
          return index % 2 === 1
            ? [{ type: "spoiler", data: { hName: "span", hProperties: { "data-spoiler": "true" } }, children: [textNode] }]
            : [textNode];
        });
      });
    };
    visit(tree);
  };
}
