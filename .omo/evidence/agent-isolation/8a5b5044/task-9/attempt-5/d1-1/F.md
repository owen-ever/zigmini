# D1-1: the gateway judges an agent model by its connection kind (operator scope, main command_seq 102, decision 90b9a45c, answer (A))

Same worktree as D-1, HEAD e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b, uncommitted. Separate from the attempt-5 narrow fix (../F.md) and D-1 (../d1/).

## Root cause (confirmed by the verifier's reading and by the "before" run in H.md)

Every gateway check of a registered agent's model saw only `{ provider, modelId }` (the stored or submitted pair), so
`agentModelLaneError` could match api `cursor-agent` only for provider id `cursor`. A user provider declared in the engine's
models.json on api `cursor-agent` (or `cursor-cli-oauth`) under another id passed save, start and the global switch; only the engine refused
it at send. The engine registry the gateway already reads (`get_available_models`, src/hub.ts:1296) carries each model's `api`, but it was
used only for the option list.

## Change: one decision, every point calls it

- src/agent/model-lanes.ts:27 `agentModelLaneIn(model, registry)`: the one decision. Connection kind = the model's own api when it carries
  one (an engine model record), else the api the registry lists for the exact pair, else for any model of that provider; then the shared
  classification `agentModelLaneError` (D-1: Cursor CLI and Cursor API ids). An unlisted pair is judged by its ids. `assertAgentModelLane` is removed.
- src/hub.ts:1454 `Hub.agentModelLane(model)`: reads the registry again (`readModelRegistry`, :1479) and applies the decision. The registry is
  read only through a session that is already open (main first): the engine answers it per session, and an agent's open never opens main (an
  existing invariant). The last read is kept in memory and in the gateway store setting `omo.modelRegistry` (:588, :1460-1472, written only
  when it changes), so a gateway restart with no session open still judges by api. With nothing read yet, the ids decide; the engine still
  refuses at its switch and send.
- Points routed through it (no per-point check left):
  - model save: AgentApi preview, POST, PUT and defaults PUT (src/agent/api.ts:149-157, 412, 436, 493): refusal 400 `agent_model_lane_unsupported`
    with the existing plain message, before any write; stored records untouched.
  - session start: `ensureSession` reads the registry before an agent's open (src/hub.ts:4051), and `openSession` (:3965) refuses with the
    existing `agent-model` error event `<provider>/<model>: <message>` (server language, English and Korean texts) and no native open.
    This covers an agent that follows the global model: it is refused before its conversation starts, not mid-conversation.
  - global switch: `setModel` (:1321, :1327) still switches main and work; open agent sessions following global keep their model.
  - agent header switch and "follow global" (:1347, :1373).
  - web editor / header display: the server's model options carry `agentUnavailable` from the same decision (`modelChoice`, :592, on the
    engine record's own api); the web editor shows the stored pair as unavailable (web/agents.js:742-777, unchanged code).
  - engine lane switch: the engine's own `assertAgentProviderModel` already classifies by api (D-1, t09 patch); unchanged here.
- Fixture: test/fixtures/agent-session.ts gains `addModels` (a test's own engine registry entries); MODEL_FIXTURES is unchanged.

Operator-facing behaviour: with the global model on such a user provider, main and work use it; opening an agent conversation that follows
global shows a chat error line "relay-a/relay-model: This model runs its own tools outside the gateway's permission checks. Choose another model
for this agent. The saved model has not been changed." (Korean when the UI language is Korean) and nothing opens; saving such a model in the agent
editor shows the existing "agents.model.unavailableHelp" text (en/ko dictionaries, web/i18n/agents.js:44, 172).

Residual (inferred, not a defect of this change): before any session has been open in a gateway's lifetime and with no kept registry (a fresh
install), a user provider is judged by its ids at the first agent open; the engine refuses it at send (D-1, confirmed on the real engine).
