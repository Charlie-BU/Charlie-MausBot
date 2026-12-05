export type ProactiveStatus = "active" | "completed" | "stopped";

export interface ProactiveEvidence {
  source: string;
  id: string;
  text: string;
  at: number;
  url?: string;
  requires?: ProactiveWatch[];
}

export interface ProactiveWake {
  key: string;
  at: number;
  text: string;
  expiresAt?: number;
  requires?: ProactiveWatch[];
}

export interface ProactiveWatch {
  source: "gmail" | "github" | "calendar" | "parcel";
  account?: string;
  object?: string;
  since?: number;
  principal?: string;
  repository?: string;
  githubMode?: "commits" | "actions";
  baselineSha?: string;
  query?: string;
  ref?: string;
  workflow?: string;
  requiredTools?: string[];
}

export interface ProactiveCheck {
  watchKey: string;
  at: number;
  status: "checked" | "unavailable";
  detail: string;
  retryAt?: number;
}

export interface ProactiveTrace {
  at: number;
  kind: "created" | "updated" | "stopped" | "completed" | "resumed" | "delivered" | "expired" | "deferred" | "unavailable" | "recovered" | "withheld";
  detail: string;
  eventId: string;
}

export interface ProactiveMatter {
  id: string;
  botId: string;
  threadId: string;
  title: string;
  summary: string;
  draft?: string;
  status: ProactiveStatus;
  completeOnDelivery?: boolean;
  version: number;
  createdAt: number;
  updatedAt: number;
  evidence: ProactiveEvidence[];
  trace: ProactiveTrace[];
  wakes: ProactiveWake[];
  watches: ProactiveWatch[];
  checks?: ProactiveCheck[];
}

/** eventId identifies one mutation within the bot's thread. Omitted schedules and watches stay in place;
 * supplied arrays replace them. expectedVersion guards decisions made against an earlier snapshot. */
export interface ProactiveChange {
  eventId: string;
  reason: string;
  matterId?: string;
  expectedVersion?: number;
  title?: string;
  summary?: string;
  draft?: string;
  status?: ProactiveStatus;
  completeOnDelivery?: boolean;
  evidence?: (Omit<ProactiveEvidence, "at"> & { at?: number })[];
  wakes?: ProactiveWake[];
  watches?: ProactiveWatch[];
}
