# OpenCode reasoning choices

The optional functional test launches the real OpenMausBot server, its OpenCode
ACP driver, an explicitly supplied OpenCode binary, and an owned loopback
Responses endpoint. All homes, configs, models, conversations and credentials
are disposable. The test never discovers a CLI from the user's PATH or sends a
prompt to a real model provider.

Supply an absolute path to an independently verified OpenCode 1.18.31 binary:

```sh
OMB_OPENCODE_E2E_CLI=/absolute/path/to/opencode pnpm exec vitest run server/opencode-variants.e2e.test.ts
```

Without `OMB_OPENCODE_E2E_CLI`, Vitest reports this test as skipped. A skip does
not verify the feature. The test performs no dependency installation or binary
download. OpenCode 1.18.31 is required because this recipe exercises its ACP
`default` effort option, which removes the explicit session variant override.
Model, agent or provider configuration can still supply an inherited reasoning
value. Omission at the HTTP boundary is proved here only for this synthetic
fixture, which has no inherited effort options.

The synthetic model advertises `minimal`, `low`, `medium`, `high` and `xhigh`.
The test checks the catalog and the driver's variant capability, then opens
two conversations on one bot. Selecting `low` in the first must set the bot
and both conversations to `low`. Both requests must carry `reasoning.effort`
with that value. Choosing `default` in the second conversation must clear
the override for both, including the next turn in the first conversation.
The provider echoes the effort in its reply so an auxiliary request cannot
satisfy the main-turn assertion. After a server restart with the same
disposable data directory, the test checks the saved selection and sends
another turn in each conversation.

Evidence is written alongside the retained server log as
`*.opencode-variants.json`. It records control actions, asserted selections,
and sanitized request receipts: synthetic marker, model, endpoint and effort.
It does not retain full provider request bodies, authorization headers or MCP
tokens. The fixture closes its own children and loopback server, then removes
its disposable home. The log and evidence paths are printed by the test.

This proves API persistence and actual OMB → ACP → OpenCode → SDK transport
against a simulated provider. It does not establish acceptance by any real
provider, an upstream gateway's routing, or the OpenMausBot GUI. The fixture
rejects `none` at its simulated provider as a guard; real model capabilities
must still govern whether `none` is a valid choice. Renderer accessibility,
profile and conversation selectors, stale response isolation, and propagation
to existing conversations must also be checked with the isolated
[chat UI workflow](chat-ui.md) before claiming the GUI is verified.

## OpenCode 2 and GitHub Copilot models

OpenCode 2 rejects `models --verbose`, so a model's effort levels reach the
catalog only from its ACP session: discovery selects each model once on a
throwaway session and keeps the `effort` choices OpenCode then names. This
optional test checks that path end to end with an explicitly supplied
OpenCode 2.1.4 binary (`@opencode/cli`) and a loopback stand-in for the Copilot
API:

```sh
OMB_OPENCODE2_E2E_CLI=/absolute/path/to/opencode pnpm exec vitest run server/opencode-copilot-efforts.e2e.test.ts
```

The test imports a synthetic Copilot credential whose `apiEndpoint` is the
loopback server, so no GitHub account is involved. The stand-in's `/models`
offers a Responses model with an effort list, a Messages model with adaptive
thinking, and a chat model with neither. The checks require `/api/instances`
to offer `low`…`xhigh` and `default` for the first, `low`…`high` and `default`
for the second and nothing for the third, then send four turns in one
conversation: `high`, then `low` (a switch mid-conversation), then the Messages
model at `medium`, then the plain model. The stand-in must receive
`reasoning.effort`, then `output_config.effort`, with each value, and no effort
for the last; each answer echoes the effort it received. Evidence is written
beside the server log as `*.opencode-copilot-efforts.json`.

This proves the catalog and the turn transport against OpenCode's own Copilot
code and a simulated API. It does not prove which efforts a real Copilot
account lists for each model; OpenCode reads those from Copilot's `/models`.

## An unavailable engine returns without variant support

```sh
pnpm exec vitest run server/model-variant-return.e2e.test.ts
```

This permanent, non-opt-in regression uses the shared fake-Claude launcher.
It saves a variant through the HTTP API while the selected instance is
unavailable, stops its owned server, adds a synthetic returning instance with
no variant support, and restarts the same disposable data directory.

The direct conversation must reject the next turn with HTTP 409. A group
selecting that bot must record an actionable failed activity. Neither path
may start the fake provider prompt. The retained
`*.model-variant-return.json` contains the refusal and group activity. This
checks the actual dispatch guards, not only the shared validation helper.

## Renderer verification

Use a disposable server and a scripted ACP engine. In both the profile and
conversation controls, check `minimal`, supported `none`, clearing the
selection and session-advertised `default`. Verify the bot, an existing
sibling conversation and a new conversation after each change. Reload and
confirm that the saved `default` remains available. Check the browser console
for errors.

The screenshots below are historical references for the controls. The
before screenshots use upstream `82d277ae`. All names and model data are
synthetic.

| Control | Before | After |
| --- | --- | --- |
| Conversation | ![Conversation before](evidence/opencode-variants/conversation-before.png) | ![Conversation after](evidence/opencode-variants/conversation-after.png) |
| Profile | ![Profile before](evidence/opencode-variants/profile-before.png) | ![Profile after](evidence/opencode-variants/profile-after.png) |
