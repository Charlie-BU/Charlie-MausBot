# Learned-skill approval lifecycle

Run the existing disposable Electron/server harness with its skill UI recipe:

```sh
pnpm exec electron scripts/smoke-approval-modes.cjs --skill-ui-only
```

The harness creates a temporary home and a conversation from a client-only
device. It restarts the same server in personal Cloud mode on loopback,
pairs an owner and stages a synthetic skill in the guest conversation.
Only changes from a guest need this decision. An owner's own changes
apply directly with an Undo receipt.

Two hidden Electron windows mount ChatV2, SidebarThreadRow, the composer
and StoreProvider against this fixture. Both restore the main conversation
and open the guest thread after the turn has ended. The pending card must
still offer Deny even though the thread is idle. The server uses fake CLIs
and the skill stays disabled throughout the run.

1. Clicking **Deny** settles a staged skill card in both windows.
2. Deny also works when the temporary staged record has already disappeared.
3. A denied skill name can be proposed again; it is not silently reserved.
4. Deleting the active thread through the thread menu and confirmation removes its pending
   card in both windows. The second window receives only server events, not
   the delete request's response.
5. The surviving thread retains its exact messages; the bot remains present.
6. The staged skill is removed, and a new message sent through the composer
   receives a fake-provider reply in both windows without reopening the app.

Screenshots and assertion results are saved in
`.omb-scratch/verify-evidence/skill-approval/`. Windows, server and temporary
data are cleaned up after the run; the evidence remains.

## Ordering regressions

```sh
pnpm exec vitest run src/state/chat-switch-page.test.ts src/state/store.test.ts src/components/ApprovalCard.test.ts server/skills.test.ts server/independent-task-store.test.ts
pnpm exec vitest run server/cloud-personal.e2e.test.ts -t "a guest's skill card"
pnpm typecheck
pnpm lint
```

The original failure is a slim bot event arriving before its full replacement
transcript. Previously this changed the thread ID but retained the deleted
thread's messages, including its pending approval. Subsequent snapshots were
ignored because the thread ID now matched, and Deny targeted the wrong thread.

The state tests assert immediate removal of the old transcript, a disabled
composer until its replacement arrives, full-snapshot-first ordering, replay
of intervening events, rejection of old buffered approval patches, and no
rollback from duplicate responses or navigation to another thread.

This proves the reported lifecycle with real server/renderer state and a
synthetic skill. It does not prove provider-specific tool behavior or recover
a bot that the user has already deleted.
