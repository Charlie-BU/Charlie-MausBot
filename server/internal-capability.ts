import type { LocalVmTarget } from "./container-computer.ts";
import type { ExternalRuntimeGrant } from "./external-runtime.ts";

// Identity, source thread, depth and route family come from this server-side record; caller fields are assertions, never authority.
export type InternalCapability = {
  botId: string;
  threadId: string;
  generation: string;
  depth: number;
  kind: "agents" | "connectors" | "computer" | "browser" | "hooks" | "phone" | "data" | "email" | "device" | "lent";
  skillAuthoring: boolean;
  createdBots: number;
  createdRooms?: number;
  openedRoomThreads?: number;
  openedThreads: number;
  orphanExpiresAt: number;
  localVmTarget?: LocalVmTarget;
  teamComputerId?: string;
  /** Set only by the harness at attach; null: mounted, and the first call creates or wakes the Boat. */
  boxId?: string | null;
  browserSession?: string;
  roomHandoffId?: string;
  attachedFiles?: number;
  /** attach_file may also deliver files saved outside the conversation's folders. Never on a Cloud home or a hosted workspace. */
  deliversSavedFiles?: boolean;
  turnStartedAt?: number;
  roomPosts?: number;
  delegatedThisTurn?: Set<string>;
  externalRuntime?: ExternalRuntimeGrant;
  /** A Team Cloud member's own connected-apps bridge: their person key. */
  connectorsFor?: string;
  gmailDrafts?: Set<string>;
};
export const MAX_ATTACHED_FILES_PER_TURN = 10;
export const MAX_ROOM_POSTS_PER_TURN = 3;
export const MAX_CREATED_BOTS_PER_TURN = 4;
export const MAX_CREATED_BOT_INSTRUCTIONS = 4_000;
// Only an orphan backstop: normal terminal paths revoke a capability synchronously.
export const INTERNAL_CAPABILITY_ORPHAN_MS = 30 * 24 * 60 * 60_000;
export const MAX_COMMS_DEPTH = 1;
export const MAX_WORKSPACE_BOTS = 100;
export const MAX_THREADS_OPENED_PER_TURN = 5;
