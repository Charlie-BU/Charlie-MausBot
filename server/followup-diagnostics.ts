import { randomUUID } from "node:crypto";

type Stage = "accounts" | "initialize" | "transport" | "rpc" | "tool-answer" | "read" | "plan" | "discovery" | "review";
type Source = "gmail" | "github" | "calendar" | "googlecalendar" | "parcel";

export class FollowupReadError extends Error {
  readonly stage: Stage;
  readonly status?: number;

  constructor(stage: Stage, message: string, status?: number) {
    super(message);
    this.stage = stage;
    this.status = status;
  }
}

export async function followupStage<T>(stage: Stage, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof FollowupReadError) throw error;
    const status = error instanceof Error && "upstreamStatus" in error && typeof error.upstreamStatus === "number" ? error.upstreamStatus : undefined;
    throw new FollowupReadError(stage, error instanceof Error ? error.message : "Follow-up operation failed", status);
  }
}

export function logFollowupFailure(source: Source | undefined, stage: Stage, error: unknown) {
  const failure = error instanceof FollowupReadError ? error : undefined;
  const status = failure?.status;
  console.warn("[followups] check unavailable", JSON.stringify({
    attempt: randomUUID(),
    source: source === "parcel" ? "gmail" : source ?? "unknown",
    stage: failure?.stage ?? stage,
    ...(typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? { status } : {}),
  }));
}
