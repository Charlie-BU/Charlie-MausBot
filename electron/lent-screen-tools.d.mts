export const LENT_SCREEN_ARGUMENTS: Readonly<Record<string, Record<string, unknown>>>;
export const LENT_SCREEN_EXTRAS: Readonly<Record<string, Record<string, unknown>>>;
export const LENT_SCREEN_TOOLS: ReadonlySet<string>;
export const AGENT_CURSOR_MOTION: Readonly<{ glide_duration_ms: number }>;
export function supportsDriverFeatures045(version: unknown): boolean;
export function lentScreenArguments(name: unknown, input: unknown): { arguments: Record<string, unknown> } | { error: string };
export function lentScreenCall(name: unknown, input: unknown): { arguments: Record<string, unknown>; extras: Record<string, unknown> } | { error: string };
export function lentScreenToolListing(tools: unknown): Array<Record<string, unknown>>;
