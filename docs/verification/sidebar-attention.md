# Sidebar attention and unread indicators

```sh
pnpm exec electron scripts/smoke-approval-modes.cjs --sidebar-attention-only
```

The disposable server runs one fake provider turn and leaves its reply unread.
The [preview](../../scripts/testing/sidebar-attention-preview.tsx) sets the
pinned Active Threads preference and each sidebar density before mounting
the real Sidebar in an Electron window.

- At the default 280px width the panel must show exactly one unread entry for
  the fixture bot. Its heading must fit in full. The heading, row and panel
  must stay within the sidebar. Clicking Unpin must remove the panel.
- In the 92px avatar rail the bot must keep its name as an accessible label
  and its 8px unread dot. The pinned panel stays hidden.
- Neither layout may make the window scroll horizontally.

The `--ui` group also runs this check. PNG evidence for both layouts is in
`.omb-scratch/verify-evidence/sidebar-attention/`. The optional
`--capture-only` writes screenshots without running the assertions.
