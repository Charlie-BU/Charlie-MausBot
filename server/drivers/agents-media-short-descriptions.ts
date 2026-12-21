// Shorter words for the media tools, used only when an engine's tool list is still over its list budget after every
// schema is at its smallest (fitToolListForBudget). Each keeps what matters most: a clip costs money, is priced with
// quote first and is never made again without asking.
import { IMAGE_TOOL_DEFINITIONS } from "./agents-image-tools.ts";

const SHORT: Readonly<Record<string, string>> = {
  generate_image: "Create one image from a description; the person sees it in the chat.",
  edit_image: "Change an image from an instruction; the person sees the result.",
};

/** A tool's short form, by name, with the full description it stands in for: a tool by the same name with other words
 * (another server's) is never shortened. */
export const SHORT_DESCRIPTIONS: ReadonlyMap<string, { full: string; short: string }> = new Map(
  IMAGE_TOOL_DEFINITIONS.flatMap((tool) =>
    SHORT[tool.name] ? [[tool.name, { full: tool.description, short: SHORT[tool.name]! }] as const] : []),
);
