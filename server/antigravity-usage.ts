import { antigravityPlanUsage } from "./drivers/antigravity-usage-limits.ts";
import type { PlanWindows } from "./plan-usage.ts";

export class AntigravityUsageSignedOut extends Error {}

export async function readAntigravityUsage(
  instanceId: string,
  _cli?: string,
  _baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<PlanWindows | null> {
  return antigravityPlanUsage(instanceId, { fetch: globalThis.fetch });
}
