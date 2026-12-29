export type AntigravityQuotaFamily = "gemini" | "gemini-argon" | "gemini-carbon" | "shared";

export const ANTIGRAVITY_ALLOWANCE_NAMES: Record<AntigravityQuotaFamily, string> = {
  gemini: "Gemini Models",
  "gemini-argon": "Gemini Argon models",
  "gemini-carbon": "Gemini Carbon models",
  shared: "Claude and GPT models",
};

/** Which of an Antigravity account's separately metered allowances `model` draws on. */
export function antigravityQuotaFamily(model: string): AntigravityQuotaFamily {
  if (!/^gemini-/iu.test(model)) return "shared";
  return /(?:^|-)argon(?:-|$)/iu.test(model) ? "gemini-argon" : /(?:^|-)carbon(?:-|$)/iu.test(model) ? "gemini-carbon" : "gemini";
}

/** The allowance `model` draws on, so a limit notice or meter names the model group rather than the whole account. */
export function antigravityAllowanceLabel(model: string | undefined): string | undefined {
  return model ? ANTIGRAVITY_ALLOWANCE_NAMES[antigravityQuotaFamily(model)] : undefined;
}

/** The Gemini Models weekly window that represents an Antigravity account's overall quota, or undefined when absent. */
export function antigravitySummaryWindow<T extends { window: string; meter?: string }>(windows: readonly T[]): T | undefined {
  const weekly = windows.filter((entry) => entry.window === "weekly");
  if (!weekly.length) return undefined;
  const gemini = ANTIGRAVITY_ALLOWANCE_NAMES.gemini.toLowerCase();
  const exact = weekly.find((entry) => entry.meter?.trim().toLowerCase() === gemini);
  if (exact) return exact;
  const prefixed = weekly.filter((entry) => entry.meter && /^gemini\b/iu.test(entry.meter.trim()));
  if (prefixed.length === 1) return prefixed[0];
  return weekly.length === 1 && !weekly[0]!.meter ? weekly[0] : undefined;
}
